"use client";

import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Fragment, useMemo, useRef, useState } from "react";

import { ETIQUETAS_CAMPO } from "@/lib/constants";
import { EXTENSIONES_ACEPTADAS, parsearArchivoMRP } from "@/lib/excel";
import { combinarRegistros, type OpcionesImportacion } from "@/lib/mrp-store";
import { formatearDecimal, inicioDeReferencia } from "@/lib/mrp-utils";
import { etiquetaMesAnio, ordenarMeses } from "@/lib/periodos";
import type { CampoDestino, CampoTextoMRP, MesKey, RegistroMRP, ResultadoImportacion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { resumirDiferencias } from "@/lib/valores-excel";

import { Boton } from "./ui/Boton";
import { Modal } from "./ui/Modal";

interface PropsModalImportacion {
  abierto: boolean;
  onCerrar: () => void;
  /** Combina los registros con la tabla: actualiza los que ya existen y anexa los nuevos. */
  onImportar: (registros: RegistroMRP[], origen: { archivo: string; hoja: string }, opciones: OpcionesImportacion) => void;
  /** Registros que ya tiene la tabla, para anticipar qué cambiará. */
  actuales: RegistroMRP[];
  /** Meses del periodo activo: sirven para ubicar el año de los meses escritos sin año («Oct»). */
  mesesPeriodo: MesKey[];
}

/** Nombre legible del destino de una columna (campo, pronóstico de un mes o real de un mes). */
function etiquetaDestino(campo: CampoDestino): string {
  if (campo.startsWith("real_")) return `Real ${etiquetaMesAnio(campo.slice(5))}`;
  if (campo.startsWith("pron_")) return `Pronóstico ${etiquetaMesAnio(campo.slice(5))}`;
  if (campo === "probabilidad") return "Probabilidad (PROB)";
  if (campo === "comentario") return "Comentario";
  return ETIQUETAS_CAMPO[campo as CampoTextoMRP];
}

/** Modal de importación: lee `.xlsx`/`.xls`/`.csv` y previsualiza antes de anexar. */
export function ExcelImportModal({ abierto, onCerrar, onImportar, mesesPeriodo, actuales }: PropsModalImportacion) {
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  /** Meses marcados por el usuario; `null` = la selección por defecto. */
  const [mesesElegidos, setMesesElegidos] = useState<MesKey[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [igualar, setIgualar] = useState(false);

  const reiniciar = () => {
    setResultado(null);
    setMesesElegidos(null);
    setIgualar(false);
    setNombreArchivo("");
    setError(null);
    setCargando(false);
    setArrastrando(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const cerrar = () => {
    reiniciar();
    onCerrar();
  };

  const procesar = async (archivo: File | undefined) => {
    if (!archivo) return;
    setCargando(true);
    setError(null);
    setResultado(null);
    setNombreArchivo(archivo.name);
    setMesesElegidos(null);

    try {
      setResultado(await parsearArchivoMRP(archivo, mesesPeriodo));
    } catch (excepcion) {
      setError(excepcion instanceof Error ? excepcion.message : "No se pudo leer el archivo.");
    } finally {
      setCargando(false);
    }
  };

  const confirmar = () => {
    if (!resultado) return;
    onImportar(
      registrosAImportar,
      { archivo: nombreArchivo, hoja: resultado.nombreHoja },
      { mesesPronostico, igualar: puedeIgualar && igualar },
    );
    cerrar();
  };

  /** Meses que trae el archivo (con pronóstico o con real), para la previsualización. */
  const mesesArchivo = useMemo(() => {
    const encontrados = new Set<MesKey>();
    for (const registro of resultado?.registros ?? []) {
      for (const mes of Object.keys(registro.proyecciones)) encontrados.add(mes);
      for (const mes of Object.keys(registro.reales)) encontrados.add(mes);
    }
    return ordenarMeses(encontrados);
  }, [resultado]);
  /**
   * Por defecto se importan los meses desde 12 antes del inicio del periodo activo en adelante
   * (estando en 2027, también Nov y Dic 2026, que la tabla muestra como referencia del año anterior).
   * El histórico más antiguo queda sin marcar.
   */
  const mesesPorDefecto = useMemo(
    () => mesesArchivo.filter((mes) => mes >= (mesesPeriodo[0] ? inicioDeReferencia(mesesPeriodo[0]) : "")),
    [mesesArchivo, mesesPeriodo],
  );
  const mesesActivos = mesesElegidos ?? mesesPorDefecto;

  const alternarMes = (mes: MesKey) =>
    setMesesElegidos((previos) => {
      const base = previos ?? mesesPorDefecto;
      return base.includes(mes) ? base.filter((m) => m !== mes) : [...base, mes];
    });

  /** Registros reducidos a los meses marcados; se omiten los que solo tenían datos en otros meses. */
  const registrosAImportar = (() => {
    const activos = new Set(mesesActivos);
    const reducir = (cantidades: RegistroMRP["proyecciones"]) =>
      Object.fromEntries(Object.entries(cantidades).filter(([mes]) => activos.has(mes)));
    const reducirNotas = (notas: Record<MesKey, string>) =>
      Object.fromEntries(Object.entries(notas).filter(([mes]) => activos.has(mes)));
    const lista: RegistroMRP[] = [];
    for (const registro of resultado?.registros ?? []) {
      const proyecciones = reducir(registro.proyecciones);
      const reales = reducir(registro.reales);
      const teniaDatos = Object.keys(registro.proyecciones).length + Object.keys(registro.reales).length > 0;
      const quedanDatos = Object.keys(proyecciones).length + Object.keys(reales).length > 0;
      if (teniaDatos && !quedanDatos) continue;
      const notas = registro.enExcel?.meses && reducirNotas(registro.enExcel.meses);
      lista.push({ ...registro, proyecciones, reales, ...(notas ? { enExcel: { ...registro.enExcel, meses: notas } } : {}) });
    }
    return lista;
  })();

  // Columnas de pronóstico que manda el archivo: las marcadas y las que vienen vacías.
  const inicio = mesesPeriodo[0] ? inicioDeReferencia(mesesPeriodo[0]) : "";
  const mesesPronostico = (resultado?.mapeo ?? [])
    .filter((c) => !c.duplicada && c.campo?.startsWith("pron_"))
    .map((c) => (c.campo as string).slice(5))
    .filter((mes) => (mesesArchivo.includes(mes) ? mesesActivos.includes(mes) : mes >= inicio));
  const puedeIgualar = mesesPronostico.length > 0 && actuales.length > 0;
  const previsto = puedeIgualar ? combinarRegistros(actuales, registrosAImportar, { mesesPronostico, igualar }) : null;
  const ausentes = puedeIgualar
    ? actuales.length - combinarRegistros(actuales, registrosAImportar, { mesesPronostico }).actualizados
    : 0;

  /** Suma de pronóstico por unidad y mes de lo que se va a importar, para cotejar con el Excel. */
  const unidades = [...new Set(registrosAImportar.map((r) => r.unidadMedida || "s/UM"))].sort();
  const mesesConTotal = ordenarMeses(mesesActivos);
  const total = (unidad: string, mes: MesKey) =>
    registrosAImportar.reduce((suma, r) => suma + ((r.unidadMedida || "s/UM") === unidad ? (r.proyecciones[mes] ?? 0) : 0), 0);

  const diferencias = resumirDiferencias(registrosAImportar);

  const mesesPrevia = mesesActivos.length > 0 ? ordenarMeses(mesesActivos).slice(0, 6) : mesesArchivo.slice(0, 6);
  const traeReal = registrosAImportar.some((registro) => Object.keys(registro.reales).length > 0);

  const activas = resultado?.mapeo.filter((columna) => columna.campo && !columna.duplicada) ?? [];

  return (
    <Modal
      abierto={abierto}
      onCerrar={cerrar}
      titulo="Importar Excel"
      descripcion="Si una fila ya existe (mismo vendedor, cliente, producto, proyecto y UM) se actualiza con lo del archivo; si es nueva, se anexa."
      tamano="lg"
      pie={
        <>
          <Boton onClick={cerrar} variante="fantasma">
            Cancelar
          </Boton>
          {resultado ? (
            <Boton
              variante="primario"
              onClick={confirmar}
              disabled={registrosAImportar.length === 0}
              icono={<CheckCircle2 className="size-4" />}
            >
              Importar {registrosAImportar.length} registro{registrosAImportar.length === 1 ? "" : "s"}
            </Boton>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          onDragOver={(evento) => {
            evento.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={(evento) => {
            evento.preventDefault();
            setArrastrando(false);
            void procesar(evento.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex flex-col items-center justify-center rounded-md border-2 border-dashed px-6 py-8 text-center transition-colors",
            arrastrando ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2/60",
          )}
        >
          <FileSpreadsheet className="mb-2 size-8 text-ink-3" />
          <p className="text-sm font-medium text-ink">Arrastra tu archivo aquí o selecciónalo</p>
          <p className="mt-0.5 text-xs text-ink-2">
            .xlsx, .xls o .csv · en libros con varias hojas se elige la que mejor encaja
          </p>

          <input
            ref={inputRef}
            type="file"
            accept={EXTENSIONES_ACEPTADAS}
            className="hidden"
            onChange={(evento) => void procesar(evento.target.files?.[0])}
          />
          <Boton
            className="mt-3"
            variante="primario"
            onClick={() => inputRef.current?.click()}
            icono={<Upload className="size-4" />}
          >
            Seleccionar archivo
          </Boton>

          {nombreArchivo ? (
            <p className="mt-2 text-xs text-ink-2">
              Archivo: <span className="font-medium text-ink">{nombreArchivo}</span>
            </p>
          ) : null}
        </div>

        {cargando ? (
          <p className="flex items-center gap-2 text-sm text-ink-2">
            <Loader2 className="size-4 animate-spin" /> Procesando archivo…
          </p>
        ) : null}

        {error ? (
          <div className="flex items-start gap-2 rounded-md border border-bad-line bg-bad-soft px-3 py-2 text-sm text-bad">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>{error}</p>
          </div>
        ) : null}

        {resultado ? (
          <>
            <div className="flex items-start gap-2 rounded-md border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium">{registrosAImportar.length} registros listos para importar</p>
                <p className="text-xs">
                  Hoja <span className="font-medium">{resultado.nombreHoja}</span>
                  {resultado.filasOmitidas > 0
                    ? ` · ${resultado.filasOmitidas} fila(s) vacía(s), de totales o sin producto descartada(s)`
                    : ""}
                </p>
              </div>
            </div>

            {resultado.advertencias.length > 0 ? (
              <ul className="flex flex-col gap-1 rounded-md border border-warn-line bg-warn-soft px-3 py-2 text-xs text-warn">
                {resultado.advertencias.map((advertencia) => (
                  <li key={advertencia}>• {advertencia}</li>
                ))}
              </ul>
            ) : null}

            {resultado.celdasConTexto.length > 0 ? (
              <div className="rounded-md border border-bad-line bg-bad-soft px-3 py-2 text-xs text-ink">
                <p className="font-semibold text-bad">
                  {resultado.celdasConTexto.length} celda(s) de cantidad traen texto y no se importan. Corríjalas en el Excel:
                </p>
                <ul className="mt-1 max-h-32 overflow-y-auto">
                  {resultado.celdasConTexto.map((c, i) => (
                    <li key={i}>
                      {c.cliente || "(sin cliente)"} · {c.producto || "(sin producto)"} · {c.columna}: «{c.texto}»
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {diferencias.length > 0 ? (
              <details className="rounded-md border border-line px-3 py-2 text-xs text-ink">
                <summary className="cursor-pointer font-semibold">
                  {diferencias.length} nombre(s) del Excel se calculan con otro valor
                </summary>
                <p className="mt-1 text-ink-3">
                  La tabla muestra lo que dice el Excel. «0», «#N/A», «#N/D» y «Pendiente» en estas columnas se dejan
                  vacíos: no son un dato.
                </p>
                <div className="mt-2 max-h-56 overflow-auto">
                  <table aria-label="Diferencias con el Excel" className="w-full">
                    <thead className="text-left">
                      <tr>
                        {["Columna", "En el Excel", "Se calcula como", "Filas", "Motivo"].map((titulo) => (
                          <th key={titulo} className="rotulo px-1.5 py-1 text-ink-2">{titulo}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {diferencias.map((d) => (
                        <tr key={[d.columna, d.excel, d.calculo].join("|")} className="border-t border-line align-top">
                          <td className="px-1.5 py-1">{d.columna}</td>
                          <td className="px-1.5 py-1">{d.excel || "(vacío)"}</td>
                          <td className="px-1.5 py-1 font-medium">{d.calculo || "(nada)"}</td>
                          <td className="num px-1.5 py-1 text-right">{d.filas}</td>
                          <td className="px-1.5 py-1 text-ink-3">{d.motivo}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ) : null}

            {puedeIgualar ? (
              <fieldset className="rounded-md border border-line px-3 py-2 text-sm text-ink">
                <legend className="rotulo px-1 text-ink-2">Qué hacer con lo que ya hay</legend>
                <label className="flex cursor-pointer items-start gap-2 py-1">
                  <input type="radio" name="modo-importacion" checked={!igualar} onChange={() => setIgualar(false)} className="mt-1 accent-[var(--accent)]" />
                  <span>
                    Combinar
                    <span className="block text-xs text-ink-3">
                      Actualiza y anexa.
                      {ausentes > 0 ? ` ${ausentes} fila(s) de la app no están en el archivo y se conservan: los totales no serán iguales a los del Excel.` : ""}
                    </span>
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-2 py-1">
                  <input type="radio" name="modo-importacion" checked={igualar} onChange={() => setIgualar(true)} className="mt-1 accent-[var(--accent)]" />
                  <span>
                    Dejar igual que el Excel
                    <span className="block text-xs text-ink-3">
                      Manda el archivo. Las filas que no trae se quitan, salvo las que tienen real cargado (quedan sin pronóstico).
                      {igualar && previsto
                        ? ` Se quitarán ${previsto.eliminados} y se conservarán ${previsto.conservadosPorReal} por tener real.`
                        : ""}
                    </span>
                  </span>
                </label>
              </fieldset>
            ) : null}

            {mesesArchivo.length > 0 ? (
              <div>
                <h3 className="rotulo mb-2 text-ink-2">Meses a importar</h3>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Meses a importar">
                  {mesesArchivo.map((mes) => {
                    const marcado = mesesActivos.includes(mes);
                    return (
                      <button
                        key={mes}
                        type="button"
                        aria-pressed={marcado}
                        onClick={() => alternarMes(mes)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                          marcado
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line-strong text-ink-3 hover:bg-surface-2",
                        )}
                      >
                        {etiquetaMesAnio(mes)}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-xs text-ink-3">
                  Se marcan por defecto los meses del periodo activo y los 12 anteriores (estos se ven como referencia).
                  Marca otros para cargar más histórico.
                </p>
              </div>
            ) : null}

            {mesesConTotal.length > 0 && unidades.length > 0 ? (
              <div>
                <h3 className="rotulo mb-2 text-ink-2">Totales de pronóstico a importar (cotéjelos con el Excel)</h3>
                <div className="max-h-56 overflow-auto rounded-md border border-line">
                  <table aria-label="Totales a importar" className="w-full text-xs">
                    <thead className="bg-surface-2 text-left">
                      <tr>
                        <th className="rotulo px-2.5 py-1.5 text-ink-2">Mes</th>
                        {unidades.map((u) => (
                          <th key={u} className="rotulo px-2.5 py-1.5 text-right text-ink-2">{u}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {mesesConTotal.map((mes) => (
                        <tr key={mes} className="border-t border-line">
                          <td className="px-2.5 py-1">{etiquetaMesAnio(mes)}</td>
                          {unidades.map((u) => (
                            <td key={u} className="num px-2.5 py-1 text-right">{total(u, mes).toLocaleString("es-PE", { maximumFractionDigits: 2 })}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div>
              <h3 className="rotulo mb-2 text-ink-2">Columnas reconocidas ({activas.length})</h3>
              <div className="flex flex-wrap gap-1.5">
                {activas.map((columna) => (
                  <span
                    key={`${columna.indice}-${columna.encabezadoOriginal}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface-2 px-2.5 py-1 text-xs"
                  >
                    <span className="text-ink-2">{columna.encabezadoOriginal}</span>
                    <span className="text-ink-3">→</span>
                    <span className="font-semibold text-ink">
                      {etiquetaDestino(columna.campo as CampoDestino)}
                    </span>
                  </span>
                ))}
              </div>
              {resultado.columnasNoReconocidas.length > 0 ? (
                <p className="mt-2 text-xs text-ink-3">
                  {resultado.columnasNoReconocidas.length} columna(s) no reconocida(s) se ignoran; el resto se
                  importa con normalidad.
                </p>
              ) : null}
            </div>

            <div>
              <h3 className="rotulo mb-2 text-ink-2">
                Previsualización (primeras {Math.min(5, registrosAImportar.length)} filas
                {mesesArchivo.length > mesesPrevia.length ? `, ${mesesPrevia.length} de ${mesesArchivo.length} meses` : ""}
                {traeReal ? " · cada mes: pronóstico | real" : ""})
              </h3>
              <div className="overflow-x-auto rounded-md border border-line">
                <table className="w-full min-w-max text-xs">
                  <thead className="bg-surface-2 text-left">
                    <tr>
                      <th className="rotulo px-2.5 py-1.5 text-ink-2">Propietario</th>
                      <th className="rotulo px-2.5 py-1.5 text-ink-2">Cliente</th>
                      <th className="rotulo px-2.5 py-1.5 text-ink-2">Detalle producto</th>
                      <th className="rotulo px-2.5 py-1.5 text-ink-2">UM</th>
                      {mesesPrevia.map((mes) => (
                        <th key={mes} className="rotulo px-2.5 py-1.5 text-right text-ink-2" colSpan={traeReal ? 2 : 1}>
                          {etiquetaMesAnio(mes)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {registrosAImportar.slice(0, 5).map((registro) => (
                      <tr key={registro.id} className="border-t border-line">
                        <td className="px-2.5 py-1.5">{registro.propietario || "—"}</td>
                        <td className="max-w-[14rem] truncate px-2.5 py-1.5">{registro.cuenta || "—"}</td>
                        <td className="px-2.5 py-1.5">{registro.detalleProducto || "—"}</td>
                        <td className="px-2.5 py-1.5">{registro.unidadMedida || "—"}</td>
                        {mesesPrevia.map((mes) => (
                          <Fragment key={mes}>
                            <td className="num px-2.5 py-1.5 text-right">{formatearDecimal(registro.proyecciones[mes])}</td>
                            {traeReal ? (
                              <td className="num px-2.5 py-1.5 text-right text-accent">
                                {formatearDecimal(registro.reales[mes])}
                              </td>
                            ) : null}
                          </Fragment>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
