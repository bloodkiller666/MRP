export type MesKey = string;

export interface Periodo {
  desde: MesKey;
  cantidad: number;
}

export type CantidadesMes = Record<MesKey, number | undefined>;
export interface ValoresExcel {
  textos?: Partial<Record<CampoTextoMRP, string>>;
  meses?: Record<MesKey, string>;
}

/** Registro individual: un cliente + producto asignado a un vendedor. */
export interface RegistroMRP {
  id: string;
  /** Vendedor responsable de la cuenta. */
  propietario: string;
  departamento: string;
  /** Cliente (en el Excel de origen se llama «Cuenta»). */
  cuenta: string;
  proyecto: string;
  detalleProducto: string;
  grupoLinea: string;
  refineria: string;
  unidadMedida: string;
  tipoAplicacion: string;
  tipoPen: string;
  emulsion: string;
  polimero: string;
  aditivo: string;
  otrosAditivos: string;
  mezclaDelExcel?: boolean;
  enExcel?: ValoresExcel;
  /** Pronóstico de demanda por mes. */
  proyecciones: CantidadesMes;
  /** Despacho real (meses cerrados) + avance (mes en curso). */
  reales: CantidadesMes;
  realesSemana?: Record<MesKey, (number | null)[]>;
  probabilidad?: number;
  /** Nota comercial libre (columna COMENTARIO del Excel). */
  comentario?: string;
}

/** Campos de texto editables de un registro. */
export type CampoTextoMRP = Exclude<keyof RegistroMRP, "id" | "proyecciones" | "reales" | "realesSemana" | "mezclaDelExcel" | "enExcel" | "probabilidad" | "comentario">;
export type ColumnaTabla = CampoTextoMRP;
export type ClaveCantidad = `pron_${MesKey}` | `real_${MesKey}`;

/** Cualquier columna "destino" al mapear un archivo Excel. */
export type CampoDestino = CampoTextoMRP | ClaveCantidad | "probabilidad" | "comentario";

/** Filtros por columna. La cadena vacía significa "sin filtro". */
export type FiltrosMRP = Record<CampoTextoMRP, string>;

/** Catálogo global de valores disponibles por campo. */
export type CatalogoMRP = Record<CampoTextoMRP, string[]>;

/** Tema visual activo de la aplicación. */
export type Tema = "claro" | "oscuro";

/**
 * Estado del semáforo de cumplimiento.
 * `sin-real` = todavía no hay despacho cargado; `sin-demanda` = sin pronóstico en el periodo.
 */
export type EstadoCumplimiento = "verde" | "amarillo" | "rojo" | "sin-real" | "sin-demanda";

/** Resultado de comparar la demanda pronosticada con lo despachado. */
export interface Cumplimiento {
  demanda: number;
  real: number;
  /** Demanda solo de los meses que ya tienen real: es el divisor del cumplimiento. */
  demandaBase: number;
  /** Real ÷ demanda de los meses con real (1 = 100 %). `null` si no se puede calcular. */
  ratio: number | null;
  estado: EstadoCumplimiento;
}

/** Mapeo detectado entre un encabezado del archivo y un campo del sistema. */
export interface MapeoColumna {
  /** Texto del encabezado tal como venía en el archivo. */
  encabezadoOriginal: string;
  /** Índice de la columna dentro de la hoja. */
  indice: number;
  /** Campo del sistema asociado (`null` si no se reconoció). */
  campo: CampoDestino | null;
  /** `true` si otra columna con el mismo destino se impuso (se usa la última). */
  duplicada?: boolean;
}

/** Resultado del parseo de un archivo Excel/CSV. */
export interface ResultadoImportacion {
  /** Registros listos para anexar al estado (ya con `id` único). */
  registros: RegistroMRP[];
  /** Detalle del mapeo de columnas detectado. */
  mapeo: MapeoColumna[];
  /** Encabezados que no se pudieron reconocer. */
  columnasNoReconocidas: string[];
  /** Filas leídas pero descartadas por estar vacías o ser totales. */
  filasOmitidas: number;
  /** Mensajes no bloqueantes para mostrar al usuario. */
  advertencias: string[];
  /** Nombre de la hoja utilizada. */
  nombreHoja: string;
  /** Celdas de cantidad que traen texto: no se importan y se muestran para corregirlas. */
  celdasConTexto: { cliente: string; producto: string; columna: string; texto: string }[];
}
