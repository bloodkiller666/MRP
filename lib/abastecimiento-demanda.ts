import { convertirACisternas, UNIDAD_CISTERNAS } from "./conversion";
import { fraccionEmul01, listaOtrosAditivos } from "./mezclas";
import type { MateriaPrima } from "./abastecimiento";
import { calcularTasa, tasaDelMes, type Tasas } from "./tasas";
import type { MesKey, RegistroMRP } from "./types";

export interface DemandaEnCisternas {
  mesesConPronostico: ReadonlySet<MesKey>;
  cisternas: (campo: "emulsion" | "polimero" | "aditivo" | "otrosAditivos", valor: string) => Record<MesKey, number>;
}

export function pesoDeConsumo(registro: RegistroMRP, campo: ReglaDemandaCampo, valor: string): number {
  const enOtros = () => listaOtrosAditivos(registro.otrosAditivos).includes(listaOtrosAditivos(valor)[0] ?? "");
  if (campo === "otrosAditivos") return enOtros() ? 1 : 0;
  const comoSegundo = campo === "aditivo" && enOtros();
  if (registro[campo] !== valor && !comoSegundo) return 0;
  const fraccion = fraccionEmul01(registro.detalleProducto);
  if (fraccion === null) return 1;
  if (campo === "emulsion" && valor === "EMUL-01") return fraccion;
  if (campo === "aditivo" && valor === "ACEITE EPOXIDADO") return 1 - fraccion;
  return 1;
}

type ReglaDemandaCampo = "emulsion" | "polimero" | "aditivo" | "otrosAditivos";

export function extraerDemanda(registros: RegistroMRP[]): DemandaEnCisternas {
  const meses = new Set<MesKey>();
  for (const r of registros) {
    for (const [mes, valor] of Object.entries(r.proyecciones)) if (valor !== undefined) meses.add(mes);
  }
  const enCisternas = convertirACisternas(registros).filter((r) => r.unidadMedida === UNIDAD_CISTERNAS);

  return {
    mesesConPronostico: meses,
    cisternas(campo, valor) {
      const porMes: Record<MesKey, number> = {};
      for (const mes of meses) porMes[mes] = 0;
      for (const r of enCisternas) {
        const peso = pesoDeConsumo(r, campo, valor);
        if (peso === 0) continue;
        for (const [mes, cantidad] of Object.entries(r.proyecciones)) {
          if (cantidad !== undefined) porMes[mes] = (porMes[mes] ?? 0) + cantidad * peso;
        }
      }
      return porMes;
    },
  };
}

export function consumoPronosticado(
  mp: Pick<MateriaPrima, "regla" | "tasaMp">,
  demanda: DemandaEnCisternas,
  tasas: Tasas,
): Record<MesKey, number> | null {
  const { regla, tasaMp } = mp;
  if (!regla || !tasaMp || !tasas.base.some((t) => t.mp === tasaMp)) return null;
  const resultado: Record<MesKey, number> = {};
  for (const [mes, cisternas] of Object.entries(demanda.cisternas(regla.campo, regla.valor))) {
    const { kgPorCisterna } = calcularTasa(tasaDelMes(tasas, tasaMp, mes)!);
    resultado[mes] = (cisternas * kgPorCisterna) / 1000;
  }
  return resultado;
}

export interface DemandaDeCliente {
  propietario: string;
  cuenta: string;
  cisternas: Record<MesKey, number>;
}

export function demandaPorCliente(
  registros: RegistroMRP[],
  campo: ReglaDemandaCampo,
  valor: string,
): DemandaDeCliente[] {
  const filas = new Map<string, DemandaDeCliente>();
  const enCisternas = convertirACisternas(registros).filter((r) => r.unidadMedida === UNIDAD_CISTERNAS);
  for (const r of enCisternas) {
    const peso = pesoDeConsumo(r, campo, valor);
    if (peso === 0) continue;
    const clave = `${r.propietario}\u0000${r.cuenta}`;
    const fila = filas.get(clave) ?? { propietario: r.propietario, cuenta: r.cuenta, cisternas: {} };
    for (const [mes, cantidad] of Object.entries(r.proyecciones)) {
      if (cantidad !== undefined) fila.cisternas[mes] = (fila.cisternas[mes] ?? 0) + cantidad * peso;
    }
    filas.set(clave, fila);
  }
  const total = (f: DemandaDeCliente) => Object.values(f.cisternas).reduce((a, b) => a + b, 0);
  return [...filas.values()].filter((f) => total(f) > 1e-9).sort((a, b) => total(b) - total(a));
}
