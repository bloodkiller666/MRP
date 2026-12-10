import type { WorkBook, WorkSheet } from "xlsx";
import { conciliarLibro, type ControlConciliacion } from "./conciliacion";
import type { MesKey, RegistroMRP } from "./types";
import { generarId, normalizarTexto } from "./utils";
import { normalizarConOriginal } from "./normalizar-mezcla";

export interface MesHistorial {
  stockInicial?: number;
  consumo?: number;
  ingresos?: number;
  stockFinal?: number;
  demandaCist?: number;
  realCist?: number;
}

export interface SerieHistorial {
  mpId: string;
  fuente: string;
  unidadOriginal: "TN" | "KG";
  meses: Record<MesKey, MesHistorial>;
  ingresosPorProveedor: Record<string, Record<MesKey, number>>;
}

export interface LibroMensual {
  archivo: string;
  mes: MesKey;
  registros: RegistroMRP[];
  series: SerieHistorial[];
  avisos: string[];
  controles: ControlConciliacion[];
}

const MESES_TEXTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "set", "oct", "nov", "dic"];

function indiceMesTexto(texto: string): number {
  const t = normalizarTexto(texto).slice(0, 3);
  if (t === "sep") return 8;
  return MESES_TEXTO.indexOf(t);
}

export function mesDelNombreDeArchivo(nombre: string): MesKey | null {
  const m = /(ene|feb|mar|abr|may|jun|jul|ago|set|sep|oct|nov|dic)[a-z]*[\s._-]*(20\d{2})/i.exec(normalizarTexto(nombre));
  if (!m) return null;
  return `${m[2]}-${String(indiceMesTexto(m[1]) + 1).padStart(2, "0")}`;
}

type Matriz = unknown[][];

function aMatriz(XLSX: typeof import("xlsx"), hoja: WorkSheet): Matriz {
  const ref = hoja["!ref"];
  if (!ref) return [];
  const rango = XLSX.utils.decode_range(ref);
  return XLSX.utils.sheet_to_json<unknown[]>(hoja, {
    header: 1,
    defval: null,
    raw: true,
    range: { s: { r: 0, c: 0 }, e: rango.e },
  });
}

const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function claveDeFecha(v: unknown): MesKey | null {
  if (!(v instanceof Date) || Number.isNaN(v.getTime())) return null;
  return `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}`;
}

const redondear = (valor: number) => Math.round(valor * 1e6) / 1e6;
const MAX_CISTERNAS_MES = 1000;

function columnasDeMes(filas: Matriz): Record<MesKey, number> | null {
  for (const fila of filas.slice(0, 6)) {
    const columnas: Record<MesKey, number> = {};
    fila.forEach((celda, i) => {
      const mes = claveDeFecha(celda);
      if (mes && !(mes in columnas)) columnas[mes] = i;
    });
    if (Object.keys(columnas).length >= 12) return columnas;
  }
  return null;
}

function columnaDeRotulo(fila: unknown[], patron: RegExp): number {
  for (let c = 0; c < 4; c++) {
    const v = fila[c];
    if (typeof v === "string" && patron.test(v.trim())) return c;
  }
  return -1;
}

interface BloqueResumen {
  consumoEtiqueta: string;
  proveedores: string[];
  unidad: "TN" | "KG";
  stockInicial: Record<MesKey, number>;
  consumo: Record<MesKey, number>;
  stockFinal: Record<MesKey, number>;
  ingresos: Record<string, Record<MesKey, number>>;
  demandaCist: Record<MesKey, number>;
  realCist: Record<MesKey, number>;
}

function bloquesDeResumen(filas: Matriz, columnas: Record<MesKey, number>): BloqueResumen[] {
  const bloques: BloqueResumen[] = [];
  const valores = (fila: unknown[]) => {
    const salida: Record<MesKey, number> = {};
    for (const [mes, c] of Object.entries(columnas)) if (esNumero(fila[c])) salida[mes] = fila[c] as number;
    return salida;
  };

  let finAnterior = 0;
  for (let i = 0; i < filas.length; i++) {
    const columnaRotulo = columnaDeRotulo(filas[i], /^stock inicial/i);
    if (columnaRotulo < 0) continue;
    let demandaCist: Record<MesKey, number> = {};
    let realCist: Record<MesKey, number> = {};
    const enCisternas = (fila: unknown[], c: number) => normalizarTexto(fila[c + 2]) === "cisternas";
    for (let k = finAnterior; k < i; k++) {
      const cd = columnaDeRotulo(filas[k], /^total demanda/i);
      const cr = columnaDeRotulo(filas[k], /^real\s*\+\s*avance/i);
      if (cd >= 0 && enCisternas(filas[k], cd)) demandaCist = valores(filas[k]);
      else if (cr >= 0 && enCisternas(filas[k], cr)) realCist = valores(filas[k]);
    }

    const unidadTexto = String(filas[i][columnaRotulo + 1] ?? "").trim().toUpperCase();
    const bloque: BloqueResumen = {
      consumoEtiqueta: "",
      proveedores: [],
      unidad: unidadTexto === "KG" ? "KG" : "TN",
      stockInicial: valores(filas[i]),
      consumo: {},
      stockFinal: {},
      ingresos: {},
      demandaCist,
      realCist,
    };

    let enIngresos = false;
    let consumoElegido = false;
    let j = i + 1;
    for (; j < filas.length && j < i + 25; j++) {
      const celda = filas[j][columnaRotulo];
      const texto = typeof celda === "string" ? celda.trim() : "";
      if (/^stock final/i.test(texto)) {
        bloque.stockFinal = valores(filas[j]);
        break;
      }
      if (/^consumo/i.test(texto)) {
        const esTotal = /^consumo (mensual|total)\s*(\(.*\))?$/i.test(texto);
        if (esTotal || !consumoElegido) {
          bloque.consumoEtiqueta = texto;
          bloque.consumo = valores(filas[j]);
          consumoElegido = true;
        }
      } else if (/^ingresos?$/i.test(texto)) {
        enIngresos = true;
      } else if (enIngresos) {
        const v = valores(filas[j]);
        const nombre = texto || "OTROS";
        if (Object.keys(v).length > 0 || texto) {
          const previo = bloque.ingresos[nombre] ?? {};
          bloque.ingresos[nombre] = { ...previo };
          for (const [mes, cifra] of Object.entries(v)) bloque.ingresos[nombre][mes] = (previo[mes] ?? 0) + cifra;
          if (!bloque.proveedores.includes(nombre)) bloque.proveedores.push(nombre);
        }
      }
    }
    if (Object.keys(bloque.stockFinal).length > 0 || Object.keys(bloque.consumo).length > 0) bloques.push(bloque);
    i = j;
    finAnterior = j;
  }
  return bloques;
}

export function materiaDeResumen(hoja: string, bloque: BloqueResumen, indice: number): string | null {
  const h = normalizarTexto(hoja).toUpperCase();
  const textoBloque = normalizarTexto([bloque.consumoEtiqueta, ...bloque.proveedores].join(" ")).toUpperCase();
  if (/\bSBS TOTAL\b/.test(h)) return "sbs";
  if (/\bSBS\b/.test(h)) return indice === 0 ? "sbs" : null;
  if (/\bSBR\b/.test(h)) return indice === 0 ? "sbr" : null;
  const emul = /\bEMUL\s?0?(\d)\b/.exec(h);
  if (emul) return indice === 0 ? `emul-0${emul[1]}` : null;
  if (/GENAMIN/.test(h)) return indice === 0 ? "genamin-tap" : null;
  if (/\bMMK\b/.test(h)) return indice === 0 ? "mmk" : null;
  if (/ITERTIX/.test(h)) return indice === 0 ? "itertix" : null;
  if (/\bP25\b/.test(h)) return /EVOTHERM/.test(textoBloque) ? "p25" : null;
  if (/\bT1000\b/.test(h)) return indice === 0 ? "t1000" : null;
  if (/\bT2000\b/.test(h)) return indice === 0 ? "t2000" : null;
  if (/SURFAX/.test(h)) return indice === 0 ? "surfax-f50" : null;
  if (/EXTRACTO AROMATICO/.test(h) && !/\bEP\b/.test(h)) return indice === 0 ? "extracto-aromatico" : null;
  if (/ACEITE EPOXIDADO/.test(h)) return indice === 0 ? "aceite-epoxidado" : null;
  if (/ACEITE CRUDO|PALMA/.test(h)) return indice === 0 ? "aceite-crudo-palma" : null;
  if (/\bOTROS\b/.test(h)) {
    if (/EPOXIDADO/.test(textoBloque)) return "aceite-epoxidado";
    if (/TANIX 1000|T1000/.test(textoBloque)) return "t1000";
    if (/TANIX 2000|T2000/.test(textoBloque)) return "t2000";
  }
  return null;
}

function seriesDeResumenes(XLSX: typeof import("xlsx"), libro: WorkBook, mesCorte: MesKey, avisos: string[]): SerieHistorial[] {
  const series = new Map<string, SerieHistorial>();
  const hojas = libro.SheetNames.filter((n) => /^resumen\s/i.test(n.trim()) && !/despachos/i.test(n));
  hojas.sort((a, b) => Number(/TOTAL/i.test(a)) - Number(/TOTAL/i.test(b)));

  for (const nombre of hojas) {
    const filas = aMatriz(XLSX, libro.Sheets[nombre]);
    const columnas = columnasDeMes(filas);
    if (!columnas) {
      avisos.push(`«${nombre}»: no se encontraron los meses.`);
      continue;
    }

    bloquesDeResumen(filas, columnas).forEach((bloque, indice) => {
      const mpId = materiaDeResumen(nombre, bloque, indice);
      if (!mpId) {
        if (indice === 0 || /EVOTHERM|ZYCOTHERM|TANIX|EPOXIDADO/i.test(bloque.consumoEtiqueta + bloque.proveedores.join(" "))) {
          avisos.push(`«${nombre}»${indice > 0 ? ` (bloque ${indice + 1})` : ""}: sin materia prima asociada en Abastecimiento, no se importó.`);
        }
        return;
      }
      const factor = bloque.unidad === "KG" ? 1 / 1000 : 1;
      const serie: SerieHistorial = series.get(mpId) ?? {
        mpId,
        fuente: nombre,
        unidadOriginal: bloque.unidad,
        meses: {},
        ingresosPorProveedor: {},
      };
      const ponerMes = (mes: MesKey, campo: keyof MesHistorial, valor: number) => {
        if (mes > mesCorte) return;
        serie.meses[mes] = { ...serie.meses[mes], [campo]: redondear(valor * factor) };
      };
      for (const [mes, v] of Object.entries(bloque.stockInicial)) ponerMes(mes, "stockInicial", v);
      for (const [mes, v] of Object.entries(bloque.consumo)) ponerMes(mes, "consumo", v);
      for (const [mes, v] of Object.entries(bloque.stockFinal)) ponerMes(mes, "stockFinal", v);
      for (const [campo, datos] of [["demandaCist", bloque.demandaCist], ["realCist", bloque.realCist]] as const) {
        let descartados = 0;
        for (const [mes, v] of Object.entries(datos)) {
          if (mes > mesCorte) continue;
          if (v < 0 || v > MAX_CISTERNAS_MES) {
            descartados += 1;
            continue;
          }
          serie.meses[mes] = { ...serie.meses[mes], [campo]: redondear(v) };
        }
        if (descartados > 0) {
          avisos.push(`«${nombre}»: ${descartados} valor(es) de «${campo === "realCist" ? "Real + Avance" : "TOTAL DEMANDA"}» fuera de rango (negativos o de más de ${MAX_CISTERNAS_MES} cisternas) se ignoraron.`);
        }
      }

      const totales: Record<MesKey, number> = {};
      for (const [proveedor, porMes] of Object.entries(bloque.ingresos)) {
        for (const [mes, v] of Object.entries(porMes)) {
          if (mes > mesCorte) continue;
          serie.ingresosPorProveedor[proveedor] ??= {};
          serie.ingresosPorProveedor[proveedor][mes] = redondear(v * factor);
          totales[mes] = (totales[mes] ?? 0) + v;
        }
      }
      for (const [mes, v] of Object.entries(totales)) ponerMes(mes, "ingresos", v);
      series.set(mpId, serie);
    });
  }
  return [...series.values()];
}

const encabezado = (v: unknown) => normalizarTexto(v);

function bloquePronostico(fila: unknown[], datos: unknown[][]): number | null {
  const inicios: number[] = [];
  for (let c = 0; c + 11 < fila.length; c++) {
    const ok = Array.from({ length: 12 }, (_, k) => indiceMesTexto(String(fila[c + k] ?? "")) === k).every(Boolean);
    if (ok) {
      inicios.push(c);
      c += 11;
    }
  }
  const conCifras = inicios.filter((c) => datos.some((f) => Array.from({ length: 12 }, (_, k) => f[c + k]).some((v) => esNumero(v) && v > 0)));
  return conCifras.at(-1) ?? inicios.at(-1) ?? null;
}

function registrosDeBaseDeDatos(XLSX: typeof import("xlsx"), libro: WorkBook, mes: MesKey, avisos: string[]): RegistroMRP[] {
  const nombre = libro.SheetNames.find((n) => normalizarTexto(n) === "base de datos");
  if (!nombre) {
    avisos.push("No se encontró la hoja «Base de datos»: no hay datos para Seguimiento.");
    return [];
  }
  const filas = aMatriz(XLSX, libro.Sheets[nombre]);
  const cab = filas[0] ?? [];
  const idx = (...nombres: string[]) => cab.findIndex((v) => nombres.includes(encabezado(v)));
  const c = {
    propietario: idx("propietario"),
    departamento: idx("departamento"),
    cuenta: idx("cuenta"),
    proyecto: idx("proyecto"),
    detalle: idx("detalle producto"),
    grupo: idx("grupo linea"),
    refineria: idx("refineria"),
    tipoPen: idx("tipo pen"),
    emulsion: idx("emul"),
    polimero: idx("polimero"),
    aditivo: idx("aditivo"),
    otrosAditivos: idx("otros aditivos"),
    aplicacion: idx("tipo aplicacion de emulsion", "tipo de aplicacion", "tipo aplicacion"),
    um: idx("um"),
  };
  if (c.cuenta < 0 || c.detalle < 0 || c.um < 0) {
    avisos.push("«Base de datos»: faltan las columnas Cuenta, Detalle Producto o UM.");
    return [];
  }
  const datos = filas.slice(1);
  const inicio = bloquePronostico(cab, datos);
  if (inicio === null) {
    avisos.push("«Base de datos»: no se encontró el bloque de meses (Ene…Dic) con el pronóstico.");
    return [];
  }
  const anio = mes.slice(0, 4);
  const texto = (f: unknown[], i: number) => {
    const t = i < 0 ? "" : String(f[i] ?? "").replace(/\s+/g, " ").trim();
    return t.startsWith("#") ? "" : t;
  };

  const registros: RegistroMRP[] = [];
  let omitidas = 0;
  for (const f of datos) {
    const cuenta = texto(f, c.cuenta);
    const detalle = texto(f, c.detalle);
    if (!cuenta && !detalle) {
      if (f.some((v) => v !== null && v !== "")) omitidas += 1;
      continue;
    }
    const proyecciones: Record<MesKey, number | undefined> = {};
    for (let k = 0; k < 12; k++) {
      const v = f[inicio + k];
      if (esNumero(v) && v > 0) proyecciones[`${anio}-${String(k + 1).padStart(2, "0")}`] = Math.round(v * 100) / 100;
    }
    registros.push(normalizarConOriginal({
      id: generarId(),
      propietario: texto(f, c.propietario),
      departamento: texto(f, c.departamento),
      cuenta,
      proyecto: texto(f, c.proyecto),
      detalleProducto: detalle,
      grupoLinea: texto(f, c.grupo),
      refineria: texto(f, c.refineria),
      unidadMedida: texto(f, c.um).toUpperCase(),
      tipoAplicacion: texto(f, c.aplicacion),
      tipoPen: texto(f, c.tipoPen),
      emulsion: texto(f, c.emulsion),
      polimero: texto(f, c.polimero),
      aditivo: texto(f, c.aditivo),
      otrosAditivos: texto(f, c.otrosAditivos),
      proyecciones,
      reales: {},
      mezclaDelExcel: true,
    }));
  }
  if (omitidas > 0) avisos.push(`«Base de datos»: ${omitidas} fila(s) sin cliente ni producto se omitieron.`);
  return registros;
}

export function interpretarLibroMensual(XLSX: typeof import("xlsx"), libro: WorkBook, archivo: string, mes: MesKey): LibroMensual {
  const avisos: string[] = [];
  const registros = registrosDeBaseDeDatos(XLSX, libro, mes, avisos);
  const series = seriesDeResumenes(XLSX, libro, mes, avisos);
  return {
    archivo,
    mes,
    registros,
    series,
    avisos,
    controles: conciliarLibro(XLSX, libro, mes, registros, series),
  };
}

export async function leerLibroMensual(archivo: File, mes?: MesKey): Promise<LibroMensual> {
  const XLSX = await import("xlsx");
  const corte = mes ?? mesDelNombreDeArchivo(archivo.name);
  if (!corte) throw new Error("No se pudo saber a qué mes corresponde el archivo: elíjalo en la lista.");
  let libro: WorkBook;
  try {
    libro = XLSX.read(new Uint8Array(await archivo.arrayBuffer()), { type: "array", cellDates: true });
  } catch {
    throw new Error("No se pudo leer el archivo: ¿es un Excel (.xlsx)?");
  }
  const resultado = interpretarLibroMensual(XLSX, libro, archivo.name, corte);
  if (resultado.registros.length === 0 && resultado.series.length === 0) {
    throw new Error("El archivo no trae la hoja «Base de datos» ni hojas «RESUMEN …»: no parece el libro de Consumo MP.");
  }
  return resultado;
}