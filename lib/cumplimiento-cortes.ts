import { compararRegistros } from "./comparar-cortes";
import { estadoPorRatio } from "./mrp-utils";
import type { EstadoCumplimiento, MesKey, RegistroMRP } from "./types";
export type EstadoCliente = "cumple" | "en-riesgo" | "critico" | "sin-pronostico" | "sin-real";

export interface ClienteCumplimiento {
  cuenta: string;
  propietario: string;
  pronostico: number;
  real: number;
  desvio: number;
  ratio: number | null;
  estado: EstadoCliente;
}

export interface CumplimientoMes {
  mes: MesKey;
  corteBase: MesKey;
  pronostico: number;
  real: number;
  realSinPronostico: number;
  ratio: number | null;
  estado: EstadoCumplimiento;
  clientes: ClienteCumplimiento[];
  enCurso: boolean;
}

interface CorteMinimo {
  registros: RegistroMRP[];
}

function conRealDelMes(registros: RegistroMRP[], mes: MesKey): RegistroMRP[] {
  return registros.map((r) => ({
    ...r,
    proyecciones: { [mes]: r.reales[mes] ?? r.proyecciones[mes] },
    reales: {},
  }));
}

function estadoDeCliente(ratio: number | null, pronostico: number, real: number): EstadoCliente {
  if (pronostico <= 0) return "sin-pronostico";
  if (real <= 0) return "sin-real";
  const e = estadoPorRatio(ratio ?? 0);
  return e === "verde" ? "cumple" : e === "amarillo" ? "en-riesgo" : "critico";
}

export function cumplimientoContraCorteAnterior(cortes: Record<MesKey, CorteMinimo>): CumplimientoMes[] {
  const meses = Object.keys(cortes).sort();
  const salida: CumplimientoMes[] = [];
  for (const mes of meses) {
    const corteBase = meses.filter((m) => m < mes).at(-1);
    if (!corteBase) continue;
    const cmp = compararRegistros(cortes[corteBase].registros, conRealDelMes(cortes[mes].registros, mes), [mes]);

    const clientes: ClienteCumplimiento[] = cmp.clientes.map((c) => {
      const ratio = c.totalA > 0 ? c.totalB / c.totalA : null;
      return {
        cuenta: c.cuenta,
        propietario: c.propietario,
        pronostico: c.totalA,
        real: c.totalB,
        desvio: c.totalB - c.totalA,
        ratio,
        estado: estadoDeCliente(ratio, c.totalA, c.totalB),
      };
    });
    const pronosticados = clientes.filter((c) => c.pronostico > 0);
    const pronostico = pronosticados.reduce((a, c) => a + c.pronostico, 0);
    const real = pronosticados.reduce((a, c) => a + c.real, 0);
    const ratio = pronostico > 1e-9 ? real / pronostico : null;
    salida.push({
      mes,
      corteBase,
      pronostico,
      real,
      realSinPronostico: clientes.filter((c) => c.pronostico <= 0).reduce((a, c) => a + c.real, 0),
      ratio,
      estado: ratio === null ? "sin-demanda" : estadoPorRatio(ratio),
      enCurso: mes === meses[meses.length - 1],
      clientes: clientes.sort((a, b) => Math.abs(b.desvio) - Math.abs(a.desvio)),
    });
  }
  return salida;
}
