import { ETIQUETAS_CAMPO } from "./constants";
import { CAMPOS_MEZCLA, normalizarMezcla, type CampoMezcla } from "./normalizar-mezcla";
import type { CampoTextoMRP, RegistroMRP } from "./types";

/**
 * Lo que se ve es lo que dice el Excel; lo que se calcula es el nombre que usa la app. Aquí se
 * decide cuál mostrar y se explica la diferencia.
 */
export interface Diferencia {
  /** Texto tal como figura en el Excel («» = celda sin dato). */
  excel: string;
  /** Valor que usa el cálculo. */
  calculo: string;
  motivo: string;
}

const esAditivo = (campo: CampoMezcla) => campo === "aditivo" || campo === "otrosAditivos";

function motivo(campo: CampoMezcla, excel: string, calculo: string): string {
  if (campo === "refineria") return "error de escritura corregido";
  if (!esAditivo(campo)) return "nombre unificado para sumar en su materia prima";
  const partes: string[] = [];
  if (/\bt ?1000\b/i.test(excel) && /T2000/.test(calculo)) partes.push("T1000 y T2000 se calculan con la misma demanda");
  partes.push("en el cálculo, «Aditivo» es solo aceite de palma o epoxidado; el resto cuenta en «Otros aditivos»");
  return partes.join("; ");
}

/** La diferencia entre lo que dice el Excel y lo que se calcula, o `null` si no la hay. */
export function diferenciaConExcel(registro: RegistroMRP, campo: CampoTextoMRP): Diferencia | null {
  const textos = registro.enExcel?.textos;
  if (!textos || !(CAMPOS_MEZCLA as readonly string[]).includes(campo)) return null;
  const mezcla = campo as CampoMezcla;
  const excel = textos[mezcla];
  if (excel === undefined) return null;

  // Los dos aditivos se leen juntos. Si el valor ya no sale de lo que decía el Excel, es que se editó en la app.
  const grupo: CampoMezcla[] = esAditivo(mezcla) ? ["aditivo", "otrosAditivos"] : [mezcla];
  const original = { ...registro };
  for (const c of grupo) original[c] = textos[c] ?? "";
  const rehecho = normalizarMezcla(original);
  if (grupo.some((c) => rehecho[c] !== registro[c])) return null;
  if (excel === registro[mezcla]) return null;

  const excelDelGrupo = grupo.map((c) => textos[c] ?? "").join(", ");
  const calculoDelGrupo = grupo.map((c) => registro[c]).join(", ");
  return { excel, calculo: registro[mezcla], motivo: motivo(mezcla, excelDelGrupo, calculoDelGrupo) };
}

/** Texto que se muestra y se exporta: el del Excel mientras no se haya editado. */
export function valorVisible(registro: RegistroMRP, campo: CampoTextoMRP): string {
  return diferenciaConExcel(registro, campo)?.excel ?? registro[campo];
}

export const explicarDiferencia = (d: Diferencia) =>
  `En el Excel: «${d.excel || "(vacío)"}» · Para el cálculo: «${d.calculo || "(nada)"}» — ${d.motivo}.`;

export interface FilaDiferencias extends Diferencia {
  columna: string;
  filas: number;
}

/** Diferencias de un conjunto de filas, agrupadas, para revisarlas antes de importar. */
export function resumirDiferencias(registros: RegistroMRP[]): FilaDiferencias[] {
  const grupos = new Map<string, FilaDiferencias>();
  for (const campo of CAMPOS_MEZCLA) {
    for (const registro of registros) {
      const d = diferenciaConExcel(registro, campo);
      if (!d) continue;
      const clave = [campo, d.excel, d.calculo].join("\u0000");
      const fila = grupos.get(clave) ?? { ...d, columna: ETIQUETAS_CAMPO[campo], filas: 0 };
      fila.filas += 1;
      grupos.set(clave, fila);
    }
  }
  return [...grupos.values()];
}
