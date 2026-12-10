import { CAMPOS_TEXTO, CATALOGO_SEMILLA, CATALOGO_STORAGE_KEY } from "./constants";
import { enlazarDocumento, guardar } from "./persistencia";
import type { CampoTextoMRP, CatalogoMRP } from "./types";
import { normalizarTexto } from "./utils";

let estado: CatalogoMRP = clonar(CATALOGO_SEMILLA);
let iniciado = false;
const oyentes = new Set<() => void>();

function clonar(catalogo: CatalogoMRP): CatalogoMRP {
  const copia = {} as CatalogoMRP;
  for (const campo of CAMPOS_TEXTO) copia[campo] = [...(catalogo[campo] ?? [])];
  return copia;
}

function limpiar(valor: unknown): string {
  if (typeof valor !== "string") return "";
  return valor.replace(/\s+/g, " ").trim();
}

function notificar() {
  for (const oyente of oyentes) oyente();
}

function persistir() {
  guardar(CATALOGO_STORAGE_KEY, estado);
}

function establecer(siguiente: CatalogoMRP) {
  estado = siguiente;
  persistir();
  notificar();
}

function aplicarRemoto(parseado: unknown) {
  try {
    if (!parseado || typeof parseado !== "object" || Array.isArray(parseado)) return;

    const combinado = clonar(CATALOGO_SEMILLA);
    for (const campo of CAMPOS_TEXTO) {
      const guardados = (parseado as Record<string, unknown>)[campo];
      if (!Array.isArray(guardados)) continue;

      for (const bruto of guardados) {
        const valor = limpiar(bruto);
        if (!valor) continue;
        if (combinado[campo].some((actual) => normalizarTexto(actual) === normalizarTexto(valor))) {
          continue;
        }
        combinado[campo].push(valor);
      }
    }

    estado = combinado;
    notificar();
  } catch {
  }
}

function hidratar() {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  void enlazarDocumento(CATALOGO_STORAGE_KEY, aplicarRemoto);
}

export const catalogoStore = {
  suscribir(oyente: () => void): () => void {
    hidratar();
    oyentes.add(oyente);
    return () => {
      oyentes.delete(oyente);
    };
  },

  obtenerInstantanea(): CatalogoMRP {
    return estado;
  },

  obtenerInstantaneaServidor(): CatalogoMRP {
    return CATALOGO_SEMILLA;
  },

  registrar(campo: CampoTextoMRP, valor: string): boolean {
    const limpio = limpiar(valor);
    if (!limpio) return false;

    const actuales = estado[campo] ?? [];
    if (actuales.some((actual) => normalizarTexto(actual) === normalizarTexto(limpio))) return false;

    establecer({ ...estado, [campo]: [...actuales, limpio] });
    return true;
  },

  registrarVarios(valores: Partial<Record<CampoTextoMRP, string>>): void {
    const siguiente = clonar(estado);
    let cambiado = false;

    for (const campo of CAMPOS_TEXTO) {
      const limpio = limpiar(valores[campo]);
      if (!limpio) continue;

      const actuales = siguiente[campo];
      if (actuales.some((actual) => normalizarTexto(actual) === normalizarTexto(limpio))) continue;

      actuales.push(limpio);
      cambiado = true;
    }

    if (cambiado) establecer(siguiente);
  },

  restaurar(): void {
    establecer(clonar(CATALOGO_SEMILLA));
  },
};
