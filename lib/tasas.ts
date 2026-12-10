import { GALONES_POR_CISTERNA } from "./conversion";
import type { MesKey } from "./types";
export type UnidadEntrada = "% CISTERNA" | "KG/TN" | "KG/CISTERNA";
export const UNIDADES_ENTRADA: UnidadEntrada[] = ["% CISTERNA", "KG/TN", "KG/CISTERNA"];

export interface TasaMP {
  mp: string;
  valor: number;
  unidad: UnidadEntrada;
}

const LITROS_POR_GALON = 3.785;
export const KG_POR_CISTERNA = GALONES_POR_CISTERNA * LITROS_POR_GALON;

export interface TasaCalculada {
  pctCisterna: number;
  kgPorTn: number;
  kgPorCisterna: number;
  tmPorCisterna: number;
  galonesPorCisterna: number;
}

export function calcularTasa({ valor, unidad }: Pick<TasaMP, "valor" | "unidad">): TasaCalculada {
  const pctCisterna =
    unidad === "% CISTERNA" ? valor : unidad === "KG/TN" ? valor / 1000 : valor / KG_POR_CISTERNA;
  const kgPorCisterna = pctCisterna * KG_POR_CISTERNA;
  return {
    pctCisterna,
    kgPorTn: pctCisterna * 1000,
    kgPorCisterna,
    tmPorCisterna: kgPorCisterna / 1000,
    galonesPorCisterna: kgPorCisterna / LITROS_POR_GALON,
  };
}

export interface CambioTasa {
  id: string;
  fecha: string;
  mp: string;
  desde: MesKey;
  anterior: number;
  nueva: number;
}

export interface Tasas {
  base: TasaMP[];
  cambios: CambioTasa[];
}

export function tasaDelMes({ base, cambios }: Tasas, mp: string, mes: MesKey): TasaMP | null {
  const partida = base.find((t) => t.mp === mp);
  if (!partida) return null;
  let vigente: CambioTasa | null = null;
  for (const cambio of cambios) {
    if (cambio.mp !== mp || cambio.desde > mes) continue;
    if (!vigente || cambio.desde >= vigente.desde) vigente = cambio;
  }
  return vigente ? { mp, valor: vigente.nueva, unidad: "% CISTERNA" } : partida;
}

export function siguienteCambio({ cambios }: Tasas, mp: string, mes: MesKey): MesKey | null {
  const posteriores = cambios.filter((c) => c.mp === mp && c.desde > mes).map((c) => c.desde);
  return posteriores.sort()[0] ?? null;
}

export function mismaTasa(a: number, b: number): boolean {
  return Math.abs(a - b) < 5e-8;
}

export const TASAS_SEMILLA: TasaMP[] = [
  { mp: "ACEITE CRUDO DE PALMA", valor: 0.025, unidad: "% CISTERNA" },
  { mp: "ACEITE EPOXIDADO", valor: 0.025, unidad: "% CISTERNA" },
  { mp: "EMUL-01", valor: 23, unidad: "KG/TN" },
  { mp: "EMUL-02", valor: 30, unidad: "KG/TN" },
  { mp: "EMUL-05", valor: 20, unidad: "KG/TN" },
  { mp: "EMUL-06", valor: 25, unidad: "KG/TN" },
  { mp: "EMUL-08", valor: 3, unidad: "KG/TN" },
  { mp: "EMUL-09", valor: 20, unidad: "KG/TN" },
  { mp: "EXTRACTO AROMATICO", valor: 0.05, unidad: "% CISTERNA" },
  { mp: "GENAMIN TAP", valor: 3, unidad: "KG/TN" },
  { mp: "ITERTIX", valor: 13, unidad: "KG/CISTERNA" },
  { mp: "MMK (PERAL)", valor: 22, unidad: "KG/TN" },
  { mp: "P25", valor: 0.5, unidad: "KG/CISTERNA" },
  { mp: "SBR", valor: 0.035, unidad: "% CISTERNA" },
  { mp: "SBS", valor: 1190, unidad: "KG/CISTERNA" },
  { mp: "SURFAX F50", valor: 0.0012, unidad: "% CISTERNA" },
  { mp: "T1000", valor: 0.0002, unidad: "% CISTERNA" },
  { mp: "T2000", valor: 0.0022, unidad: "% CISTERNA" },
];
