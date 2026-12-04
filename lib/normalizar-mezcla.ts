import { normalizarTexto } from "./utils";
import type { RegistroMRP } from "./types";

/**
 * Pasa los nombres de mezcla tal como vienen en el Excel a los que usa la app, para que cada
 * producto sume en su materia prima:
 *
 * - «0», «Pendiente» → vacío.
 * - «EMUL 05» → «EMUL-05»; «GENAMIN TAP 100» → «GENAMIN TAP»; «SBS KUMHO», «SBS KRATON…» → «SBS».
 * - La columna «Aditivo» del Excel mezcla los dos aditivos principales (aceite de palma y epoxidado)
 *   con los «otros aditivos» de la app: cada uno va a su campo.
 * - Donde dice T1000 va también T2000: la hoja «RESUMEN T1000 T2000» calcula ambos con la misma demanda.
 */

type CamposMezcla = Pick<
  RegistroMRP,
  "emulsion" | "polimero" | "aditivo" | "otrosAditivos" | "refineria" | "tipoAplicacion" | "tipoPen"
>;

const ADITIVOS_PRINCIPALES = ["ACEITE CRUDO DE PALMA", "ACEITE EPOXIDADO"];

const limpiar = (texto: string) => {
  const t = texto.replace(/\s+/g, " ").trim();
  return t === "0" || /^(pendiente|por definir)$/i.test(t) ? "" : t;
};

const emulsion = (texto: string) => {
  const t = limpiar(texto).toUpperCase().replace(/^EMUL[\s-]*(\d+)$/, (_, n: string) => `EMUL-${n.padStart(2, "0")}`);
  return /^GENAMIN TAP/.test(t) ? "GENAMIN TAP" : t;
};

const polimero = (texto: string) => {
  const t = limpiar(texto).toUpperCase();
  if (/^SBS\b/.test(t)) return "SBS";
  return /^SBR\b/.test(t) ? "SBR" : t;
};

function nombreAditivo(texto: string): string {
  const t = normalizarTexto(texto).toUpperCase().replace(/\s+/g, " ").trim();
  if (/AROMATICO/.test(t)) return "EXTRACTO AROMATICO";
  if (/EVOTHERM/.test(t)) return "P25";
  if (/GASOHOL/.test(t)) return "GASOHOL/DIESEL";
  return t.replace(/^T ?(1000|2000)$/, "T$1");
}

export const CAMPOS_MEZCLA = [
  "emulsion",
  "polimero",
  "aditivo",
  "otrosAditivos",
  "refineria",
  "tipoAplicacion",
  "tipoPen",
] as const;
export type CampoMezcla = (typeof CAMPOS_MEZCLA)[number];

/** {@link normalizarMezcla} guardando aparte lo que decía el archivo donde el nombre cambia. */
export function normalizarConOriginal<T extends CamposMezcla>(registro: T): T & { enExcel?: { textos?: Partial<CamposMezcla> } } {
  const normalizado = normalizarMezcla(registro);
  const textos: Partial<CamposMezcla> = {};
  const cambia = (campo: CampoMezcla) => limpiar(registro[campo]) !== normalizado[campo];
  const cambianAditivos = cambia("aditivo") || cambia("otrosAditivos");
  for (const campo of CAMPOS_MEZCLA) {
    // Los dos aditivos se guardan juntos: uno se reparte en el otro.
    const delGrupo = campo === "aditivo" || campo === "otrosAditivos";
    if (delGrupo ? cambianAditivos : cambia(campo)) textos[campo] = limpiar(registro[campo]);
  }
  return Object.keys(textos).length > 0 ? { ...normalizado, enExcel: { textos } } : normalizado;
}

export function normalizarMezcla<T extends CamposMezcla>(registro: T): T {
  const nombres = [registro.aditivo, registro.otrosAditivos]
    .flatMap((texto) => limpiar(texto).split(/[,;+]/))
    .map(limpiar)
    .filter(Boolean)
    .map(nombreAditivo);
  if (nombres.includes("T1000")) nombres.push("T2000");
  const unicos = [...new Set(nombres)];
  const principal = unicos.find((n) => ADITIVOS_PRINCIPALES.includes(n)) ?? "";
  const refineria = limpiar(registro.refineria);

  return {
    ...registro,
    emulsion: emulsion(registro.emulsion),
    polimero: polimero(registro.polimero),
    aditivo: principal,
    otrosAditivos: unicos.filter((n) => n !== principal).join(", "),
    // Error de tipeo que trae la base.
    refineria: /^PETTROPERU$/i.test(refineria) ? "PETROPERU" : refineria,
    tipoAplicacion: limpiar(registro.tipoAplicacion),
    tipoPen: limpiar(registro.tipoPen).toUpperCase(),
  };
}
