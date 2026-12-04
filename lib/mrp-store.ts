import { CAMPOS_TEXTO, STORAGE_KEY } from "./constants";
import { crearHistorial } from "./historial";
import { enlazarDocumento, guardar } from "./persistencia";
import { REGISTROS_MOCK } from "./mock-data";
import { migrarCantidades } from "./periodos";
import { conRealSemana, depurarRealesSemana } from "./semanas";
import type { CampoTextoMRP, MesKey, RegistroMRP } from "./types";
import { generarId, normalizarTexto } from "./utils";

/**
 * Store del MRP basado en un "external store" de React.
 *
 * Se implementa fuera de los componentes para que la base de datos se lea una
 * sola vez (evitando el patrón `useEffect` + `setState` de hidratación) y para
 * que el estado sobreviva a cualquier re-montaje de la UI. Los componentes se
 * suscriben con `useSyncExternalStore` desde `hooks/use-mrp-store.ts`.
 */

/** Lista vacía estable (misma referencia en servidor y cliente, para la hidratación). */
const SIN_REGISTROS: RegistroMRP[] = [];

/** Estado en memoria. Empieza vacío: los datos de ejemplo solo se cargan con «restaurar». */
let estado: RegistroMRP[] = SIN_REGISTROS;

/** Evita enlazar con la base de datos más de una vez por sesión de navegador. */
let iniciado = false;
/** `true` cuando ya se leyó la base (o se comprobó que no hay conexión). */
let hidratado = false;

const oyentes = new Set<() => void>();

/** Avisa a todos los suscriptores que el estado cambió. */
function notificar() {
  for (const oyente of oyentes) oyente();
}

/** Pide guardar el estado actual en la base de datos (se agrupa con las ediciones siguientes). */
function persistir() {
  guardar(STORAGE_KEY, estado);
}

/**
 * Reemplaza el estado y notifica. Único punto de escritura, de modo que
 * cualquier cambio se persiste automáticamente.
 */
function establecer(siguiente: RegistroMRP[]) {
  if (siguiente !== estado) historial.registrar(estado);
  estado = siguiente;
  persistir();
  notificar();
}

/** Versiones anteriores de la lista, para «Deshacer». */
const historial = crearHistorial<RegistroMRP[]>();

/** Una probabilidad válida está en (0, 1]; cualquier otra cosa equivale a «sin ponderar». */
function probabilidadValida(valor: unknown): number | undefined {
  return typeof valor === "number" && valor > 0 && valor <= 1 ? valor : undefined;
}

export function esObjeto(valor: unknown): valor is Partial<RegistroMRP> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/** Completa los campos que pudieran faltar en datos guardados por versiones anteriores. */
export function normalizar(registro: Partial<RegistroMRP>): RegistroMRP {
  return {
    id: registro.id ?? generarId(),
    propietario: registro.propietario ?? "",
    departamento: registro.departamento ?? "",
    cuenta: registro.cuenta ?? "",
    proyecto: registro.proyecto ?? "",
    detalleProducto: registro.detalleProducto ?? "",
    grupoLinea: registro.grupoLinea ?? "",
    refineria: registro.refineria ?? "",
    unidadMedida: registro.unidadMedida ?? "",
    tipoAplicacion: registro.tipoAplicacion ?? "",
    tipoPen: registro.tipoPen ?? "",
    emulsion: registro.emulsion ?? "",
    polimero: registro.polimero ?? "",
    aditivo: registro.aditivo ?? "",
    otrosAditivos: registro.otrosAditivos ?? "",
    proyecciones: migrarCantidades(registro.proyecciones),
    reales: migrarCantidades(registro.reales),
    realesSemana: depurarRealesSemana(registro.realesSemana),
    probabilidad: probabilidadValida(registro.probabilidad),
    comentario: registro.comentario || undefined,
    mezclaDelExcel: registro.mezclaDelExcel === true || undefined,
    enExcel: registro.enExcel,
  };
}

/** Aplica lo que llega de la base (carga inicial o cambios de otra persona). */
function aplicarRemoto(crudo: unknown) {
  // Una lista vacía es un estado válido (el usuario vació la tabla).
  if (!Array.isArray(crudo)) return;
  estado = crudo.filter(esObjeto).map(normalizar);
  notificar();
}

/** Se enlaza con la base de datos la primera vez que un componente se suscribe. */
function hidratar() {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  void enlazarDocumento(STORAGE_KEY, aplicarRemoto).then(() => {
    hidratado = true;
    notificar();
  });
}

export interface OpcionesImportacion {
  /** Meses de pronóstico que trae el archivo: en ellos manda el archivo, también cuando la celda está vacía. */
  mesesPronostico?: MesKey[];
  /**
   * Deja la tabla como el archivo: sus textos reemplazan a los de la app y las filas que no trae
   * salen (las que tienen real cargado se quedan, sin pronóstico en esos meses).
   */
  igualar?: boolean;
}

export interface ResumenImportacion {
  anexados: number;
  actualizados: number;
  eliminados: number;
  /** Filas ausentes del archivo que se conservan por tener real cargado (solo al igualar). */
  conservadosPorReal: number;
}

const claveFila = (r: RegistroMRP, conProyecto: boolean) =>
  [r.propietario, r.cuenta, r.detalleProducto, r.unidadMedida, conProyecto ? r.proyecto : ""]
    .map((parte) => normalizarTexto(parte))
    .join("|");

/** Para elegir entre filas con la misma clave (p. ej. el mismo proyecto en dos departamentos). */
const parecido = (a: RegistroMRP, b: RegistroMRP) =>
  (["departamento", "tipoPen", "refineria", "tipoAplicacion", "grupoLinea"] as const).reduce(
    (puntos, campo, i) => puntos + (normalizarTexto(a[campo]) === normalizarTexto(b[campo]) ? (i === 0 ? 10 : 1) : 0),
    0,
  );

/** Qué fila existente corresponde a cada fila del archivo: primero las de mismo departamento. */
function emparejar(actuales: RegistroMRP[], nuevos: RegistroMRP[]): Map<RegistroMRP, RegistroMRP> {
  const pares = new Map<RegistroMRP, RegistroMRP>();
  const usados = new Set<RegistroMRP>();
  for (const mismoDepartamento of [true, false]) {
    for (const fila of nuevos) {
      if (pares.has(fila)) continue;
      const libres = actuales.filter((r) => !usados.has(r));
      let candidatos = libres.filter((r) => claveFila(r, true) === claveFila(fila, true));
      if (candidatos.length === 0 && !fila.proyecto.trim()) {
        const sinProyecto = libres.filter((r) => claveFila(r, false) === claveFila(fila, false));
        if (sinProyecto.length === 1) candidatos = sinProyecto;
      }
      if (mismoDepartamento) {
        candidatos = candidatos.filter((r) => normalizarTexto(r.departamento) === normalizarTexto(fila.departamento));
      }
      const destino = candidatos.sort((a, b) => parecido(b, fila) - parecido(a, fila))[0];
      if (destino) {
        pares.set(fila, destino);
        usados.add(destino);
      }
    }
  }
  return pares;
}

const sinMeses = <T>(cantidades: Record<MesKey, T>, meses: ReadonlySet<MesKey>): Record<MesKey, T> =>
  Object.fromEntries(Object.entries(cantidades).filter(([mes]) => !meses.has(mes)));

export function combinarRegistros(
  actuales: RegistroMRP[],
  nuevos: RegistroMRP[],
  { mesesPronostico = [], igualar = false }: OpcionesImportacion = {},
): ResumenImportacion & { registros: RegistroMRP[] } {
  const delArchivo = new Set(mesesPronostico);
  const pares = emparejar(actuales, nuevos);
  const actualizadas = new Map<RegistroMRP, RegistroMRP>();
  const anexar: RegistroMRP[] = [];

  for (const fila of nuevos) {
    const previo = pares.get(fila);
    if (!previo) {
      anexar.push(fila);
      continue;
    }
    const destino: RegistroMRP = {
      ...previo,
      proyecciones: { ...sinMeses(previo.proyecciones, delArchivo), ...fila.proyecciones },
      reales: { ...previo.reales, ...fila.reales },
    };
    for (const campo of CAMPOS_TEXTO) {
      if (igualar || (!destino[campo].trim() && fila[campo].trim())) destino[campo] = fila[campo];
    }
    // Si el archivo trae las columnas de mezcla, en ellas manda aunque vengan vacías.
    if (fila.mezclaDelExcel) {
      destino.mezclaDelExcel = true;
      for (const campo of ["emulsion", "polimero", "aditivo", "otrosAditivos"] as const) destino[campo] = fila[campo];
    }
    // Las notas de los meses que trae el archivo se reemplazan por las suyas.
    const notas = { ...sinMeses(previo.enExcel?.meses ?? {}, delArchivo), ...fila.enExcel?.meses } as Record<MesKey, string>;
    const textos = fila.mezclaDelExcel ? fila.enExcel?.textos : previo.enExcel?.textos;
    destino.enExcel =
      textos || Object.keys(notas).length > 0
        ? { ...(textos ? { textos } : {}), ...(Object.keys(notas).length > 0 ? { meses: notas } : {}) }
        : undefined;
    // La probabilidad y el comentario del archivo reemplazan a los guardados solo si vienen con valor.
    // Las cantidades del archivo ya vienen ponderadas (así lo calcula el Excel): no se reponderan.
    if (fila.probabilidad !== undefined) destino.probabilidad = fila.probabilidad;
    if (fila.comentario) destino.comentario = fila.comentario;
    actualizadas.set(previo, destino);
  }

  let eliminados = 0;
  let conservadosPorReal = 0;
  const previos = actuales.flatMap((registro) => {
    const actualizado = actualizadas.get(registro);
    if (actualizado) return [actualizado];
    if (!igualar) return [registro];
    if (!Object.values(registro.reales).some((v) => v !== undefined)) {
      eliminados += 1;
      return [];
    }
    conservadosPorReal += 1;
    return [{ ...registro, proyecciones: sinMeses(registro.proyecciones, delArchivo) }];
  });

  return {
    registros: [...previos, ...anexar],
    anexados: anexar.length,
    actualizados: actualizadas.size,
    eliminados,
    conservadosPorReal,
  };
}

export const mrpStore = {
  /** Suscribe un componente a los cambios (contrato de `useSyncExternalStore`). */
  suscribir(oyente: () => void): () => void {
    hidratar();
    oyentes.add(oyente);
    return () => {
      oyentes.delete(oyente);
    };
  },

  /** Instantánea del estado en el cliente. */
  obtenerInstantanea(): RegistroMRP[] {
    return estado;
  },

  /** Instantánea usada en el servidor y durante la hidratación. */
  obtenerInstantaneaServidor(): RegistroMRP[] {
    return SIN_REGISTROS;
  },

  /** `true` cuando ya se intentó leer la base de datos. */
  estaHidratado(): boolean {
    return hidratado;
  },

  /** En el servidor todavía no se leyó nada. */
  estaHidratadoServidor(): boolean {
    return false;
  },

  /**
   * Anexa registros al final de la lista (**append**).
   * Usado por la importación de Excel: nunca reemplaza datos existentes.
   */
  importar(nuevos: RegistroMRP[]): number {
    establecer([...estado, ...nuevos]);
    return nuevos.length;
  },

  /**
   * Importación que **combina**: si una fila ya existe (mismo vendedor, cliente, producto,
   * proyecto y UM) se actualiza; si no existe, se anexa. Así importar «Real Oct» no duplica la cartera.
   * Ver {@link combinarRegistros}.
   */
  importarCombinando(nuevos: RegistroMRP[], opciones?: OpcionesImportacion): ResumenImportacion {
    const { registros, ...resumen } = combinarRegistros(estado, nuevos, opciones);
    establecer(registros);
    return resumen;
  },

  /** Crea un registro a partir de los datos del formulario. */
  agregar(datos: Omit<RegistroMRP, "id">): RegistroMRP {
    const nuevo: RegistroMRP = { ...datos, id: generarId() };
    establecer([...estado, nuevo]);
    return nuevo;
  },

  /** Reemplaza un registro completo (edición desde el formulario). */
  actualizar(registro: RegistroMRP): void {
    establecer(estado.map((actual) => (actual.id === registro.id ? registro : actual)));
  },

  /** Edición en celda de un campo de texto. */
  actualizarCampo(id: string, campo: CampoTextoMRP, valor: string): void {
    establecer(estado.map((registro) => (registro.id === id ? { ...registro, [campo]: valor } : registro)));
  },

  /** Edición en celda del pronóstico de un mes. `undefined` limpia la celda. */
  actualizarProyeccion(id: string, mes: MesKey, valor?: number): void {
    establecer(
      estado.map((registro) => {
        if (registro.id !== id) return registro;
        return { ...registro, proyecciones: { ...registro.proyecciones, [mes]: valor } };
      }),
    );
  },

  /** Edición en celda del despacho real (o avance) de un mes. `undefined` lo limpia. */
  actualizarReal(id: string, mes: MesKey, valor?: number): void {
    establecer(
      estado.map((registro) => {
        if (registro.id !== id) return registro;
        return { ...registro, reales: { ...registro.reales, [mes]: valor } };
      }),
    );
  },

  /** Edición del real de una semana: el total del mes pasa a ser la suma de sus semanas. */
  actualizarRealSemana(id: string, mes: MesKey, semana: number, valor?: number): void {
    establecer(estado.map((registro) => (registro.id === id ? conRealSemana(registro, mes, semana, valor) : registro)));
  },

  /**
   * Recalcula el pronóstico con una nueva probabilidad de cierre, igual que el Excel
   * (`volumen × PROB`): cada mes se reescala por nueva ÷ anterior. `undefined` = 100 %.
   */
  actualizarProbabilidad(id: string, probabilidad?: number): void {
    const nueva = probabilidadValida(probabilidad);
    establecer(
      estado.map((registro) => {
        if (registro.id !== id) return registro;
        const factor = (nueva ?? 1) / (registro.probabilidad ?? 1);
        const proyecciones = Object.fromEntries(
          Object.entries(registro.proyecciones).map(([mes, valor]) => [
            mes,
            valor === undefined ? valor : Math.round(valor * factor * 100) / 100,
          ]),
        );
        return { ...registro, proyecciones, probabilidad: nueva };
      }),
    );
  },

  /** Edita la nota comercial de un registro. */
  actualizarComentario(id: string, comentario: string): void {
    establecer(
      estado.map((registro) =>
        registro.id === id ? { ...registro, comentario: comentario.trim() || undefined } : registro,
      ),
    );
  },

  /** Elimina un registro por `id`. */
  eliminar(id: string): void {
    establecer(estado.filter((registro) => registro.id !== id));
  },

  /** Restaura los datos de ejemplo (descarta los cambios locales). */
  restaurar(): void {
    establecer(REGISTROS_MOCK);
  },

  /** Vacía por completo la lista de registros. */
  vaciar(): void {
    establecer([]);
  },

  /** Vuelve a la versión anterior de la lista. Devuelve `false` si no hay nada que deshacer. */
  deshacer(): boolean {
    const anterior = historial.deshacer();
    if (!anterior) return false;
    estado = anterior;
    persistir();
    notificar();
    return true;
  },

  /** `true` si hay algún cambio que se pueda deshacer. */
  puedeDeshacer(): boolean {
    return historial.cantidad() > 0;
  },

  puedeDeshacerServidor(): boolean {
    return false;
  },
};
