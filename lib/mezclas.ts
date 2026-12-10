import { normalizarTexto } from "./utils";
import type { RegistroMRP } from "./types";

export type Clima = "frio" | "templado" | "calido";

export const ETIQUETA_CLIMA: Record<Clima, string> = {
  frio: "Frío",
  templado: "Templado",
  calido: "Cálido",
};

const CLIMA_POR_DEPARTAMENTO: Record<string, Clima> = {
  AMAZONAS: "calido",
  ANCASH: "templado",
  APURIMAC: "frio",
  AREQUIPA: "templado",
  AYACUCHO: "frio",
  CAJAMARCA: "templado",
  CALLAO: "templado",
  CUSCO: "templado",
  HUANCAVELICA: "frio",
  HUANUCO: "calido",
  ICA: "templado",
  JUNIN: "frio",
  "LA LIBERTAD": "templado",
  LAMBAYEQUE: "calido",
  LIMA: "templado",
  LORETO: "calido",
  "MADRE DE DIOS": "calido",
  MOQUEGUA: "templado",
  PASCO: "templado",
  PIURA: "calido",
  PUNO: "frio",
  "SAN MARTIN": "calido",
  TACNA: "templado",
  TUMBES: "calido",
  UCAYALI: "calido",
};

export function climaDe(departamento: string): Clima | null {
  return CLIMA_POR_DEPARTAMENTO[normalizarTexto(departamento).toUpperCase()] ?? null;
}

export const EMULSIONES = ["EMUL-01", "EMUL-02", "EMUL-05", "EMUL-06", "EMUL-08", "EMUL-09", "GENAMIN TAP"];
export const POLIMEROS = ["SBR", "SBS"];
export const ADITIVOS = ["ACEITE CRUDO DE PALMA", "ACEITE EPOXIDADO"];
export const OTROS_ADITIVOS = [
  "ITERTIX",
  "EXTRACTO AROMATICO",
  "T1000",
  "T2000",
  "SURFAX F50",
  "P25",
  "ZYCOTHERM",
  "GASOHOL/DIESEL",
];
export const TIPOS_PEN = ["PEN 60/70", "PEN 85/100", "PEN 120/150", "AC30", "AC30 50%", "MC30"];

const CLIENTE_OPOS = /\bODEBRECHT\b/;

type Mezcla = Pick<RegistroMRP, "emulsion" | "polimero" | "aditivo" | "otrosAditivos">;

export type EntradaMezcla = Pick<RegistroMRP, "detalleProducto" | "departamento" | "tipoPen"> &
  Partial<Pick<RegistroMRP, "cuenta" | "tipoAplicacion" | "grupoLinea">>;

function gradoEmultec(detalle: string): { linea: "CQS" | "CSS" | "CRS" | "CMS"; terminaEnP: boolean } | null {
  const m = /\bEMULTEC\s+(CQS|CSS|CRS|CMS)\s?\d*([A-Z]*)/.exec(detalle);
  if (!m) return null;
  return { linea: m[1] as "CQS" | "CSS" | "CRS" | "CMS", terminaEnP: m[2].endsWith("P") };
}

function lineaEmultec(detalle: string): string | null {
  return gradoEmultec(detalle)?.linea ?? null;
}

export function fraccionEmul01(detalleProducto: string): number | null {
  const detalle = normalizarTexto(detalleProducto).toUpperCase();
  const m = /\bADHESOL\s+(\d{3,5})\b/.exec(detalle);
  if (!m) return null;
  const fraccion = Number(m[1]) / 10000;
  return fraccion > 0 && fraccion <= 1 ? fraccion : null;
}

const esSlurry = (detalle: string, aplicacion: string) => /SLURRY/.test(detalle) || /SLURRY/.test(aplicacion);
const esBaseEstabilizada = (detalle: string, aplicacion: string) =>
  /BASE\s+ESTABILIZADA/.test(detalle) || /BASE\s+ESTABILIZADA/.test(aplicacion);

function emulsionPorRegla(detalle: string, departamento: string, aplicacion: string): string {
  if (detalle.includes("ADHESOL")) return "EMUL-01";
  if (detalle.includes("PRIMETEC")) return "EMUL-08";
  if (esBaseEstabilizada(detalle, aplicacion)) return "EMUL-06";

  const linea = lineaEmultec(detalle);
  if (linea === "CRS") return "GENAMIN TAP";
  if (linea === "CSS") return esSlurry(detalle, aplicacion) ? "EMUL-09" : "EMUL-02";
  if (linea !== "CQS") return "";

  const clima = climaDe(departamento);
  if (clima === "frio" || clima === "templado") return "EMUL-01";
  if (clima === "calido") return "EMUL-05";
  return "";
}

function polimeroPorRegla(detalle: string, grupoLinea: string): string {
  const grado = gradoEmultec(detalle);
  if (grado && (grado.linea === "CQS" || grado.terminaEnP)) return "SBR";
  if (esAsfaltoModificado(detalle, grupoLinea)) return "SBS";
  return "";
}

function esAsfaltoModificado(detalle: string, grupoLinea: string): boolean {
  return /BETUTEC|SELLATEC/.test(detalle) || /MODIFICAD/.test(grupoLinea);
}

const esAc30 = (tipoPen: string) => /\bAC\s?30\b/.test(normalizarTexto(tipoPen).toUpperCase());

function aditivoPorRegla(detalle: string, tipoPen: string): string {
  const fraccion = fraccionEmul01(detalle);
  if (fraccion !== null && fraccion < 1) return "ACEITE EPOXIDADO";
  return esAc30(tipoPen) ? "ACEITE CRUDO DE PALMA" : "";
}

function otrosAditivosPorRegla(detalle: string, cliente: string, grupoLinea: string, tipoPen: string): string {
  const lista: string[] = [];
  const grado = gradoEmultec(detalle);
  if (grado?.linea === "CRS" || (grado?.linea === "CQS" && CLIENTE_OPOS.test(cliente))) lista.push("ITERTIX");
  if (esAsfaltoModificado(detalle, grupoLinea)) lista.push("EXTRACTO AROMATICO", "T1000", "T2000");
  if (detalle.includes("ASFALTEC")) lista.push("SURFAX F50");
  if (detalle.includes("PRIMETEC")) lista.push("GASOHOL/DIESEL");
  if (aditivoPorRegla(detalle, tipoPen) === "ACEITE EPOXIDADO" && esAc30(tipoPen)) lista.push("ACEITE CRUDO DE PALMA");
  return lista.join(", ");
}

export function mezclaPorRegla(registro: EntradaMezcla): Mezcla {
  const detalle = normalizarTexto(registro.detalleProducto).toUpperCase();
  const cliente = normalizarTexto(registro.cuenta).toUpperCase();
  const aplicacion = normalizarTexto(registro.tipoAplicacion).toUpperCase();
  const grupo = normalizarTexto(registro.grupoLinea).toUpperCase();
  return {
    emulsion: emulsionPorRegla(detalle, registro.departamento, aplicacion),
    polimero: polimeroPorRegla(detalle, grupo),
    aditivo: aditivoPorRegla(detalle, registro.tipoPen),
    otrosAditivos: otrosAditivosPorRegla(detalle, cliente, grupo, registro.tipoPen),
  };
}

export function listaOtrosAditivos(texto: string): string[] {
  return texto
    .split(/[,;+]/)
    .map((parte) => normalizarTexto(parte).toUpperCase().replace(/\s+/g, " "))
    .filter(Boolean);
}

export function conMezcla(registro: RegistroMRP): RegistroMRP {
  if (registro.mezclaDelExcel) return registro;
  const regla = mezclaPorRegla(registro);
  const emulsion = registro.emulsion || regla.emulsion;
  const polimero = registro.polimero || regla.polimero;
  const aditivo = registro.aditivo || regla.aditivo;
  const otrosAditivos = registro.otrosAditivos || regla.otrosAditivos;
  if (
    emulsion === registro.emulsion &&
    polimero === registro.polimero &&
    aditivo === registro.aditivo &&
    otrosAditivos === registro.otrosAditivos
  ) {
    return registro;
  }
  return { ...registro, emulsion, polimero, aditivo, otrosAditivos };
}
