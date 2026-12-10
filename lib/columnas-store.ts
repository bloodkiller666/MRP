import { COLUMNAS_OCULTABLES, COLUMNAS_OCULTAS_INICIALES, COLUMNAS_STORAGE_KEY } from "./constants";
import { enlazarDocumento, guardar } from "./persistencia";
import type { ColumnaTabla } from "./types";

const CLAVES_VALIDAS = new Set<string>(COLUMNAS_OCULTABLES);
const COLUMNAS_OCULTAS_POR_DEFECTO: ColumnaTabla[] = [...COLUMNAS_OCULTAS_INICIALES];
let estado: ColumnaTabla[] = COLUMNAS_OCULTAS_POR_DEFECTO;
let iniciado = false;
const oyentes = new Set<() => void>();

function depurar(valores: unknown): ColumnaTabla[] {
  if (!Array.isArray(valores)) return [];

  const limpias: ColumnaTabla[] = [];
  for (const valor of valores) {
    if (typeof valor === "string" && CLAVES_VALIDAS.has(valor) && !limpias.includes(valor as ColumnaTabla)) {
      limpias.push(valor as ColumnaTabla);
    }
  }
  return limpias;
}

function notificar() {
  for (const oyente of oyentes) oyente();
}

function persistir() {
  guardar(COLUMNAS_STORAGE_KEY, estado);
}

function establecer(siguiente: ColumnaTabla[]) {
  estado = siguiente;
  persistir();
  notificar();
}

function hidratar() {
  if (iniciado || typeof window === "undefined") return;
  iniciado = true;
  void enlazarDocumento(COLUMNAS_STORAGE_KEY, (crudo) => {
    estado = depurar(crudo);
    notificar();
  });
}

export const columnasStore = {
  suscribir(oyente: () => void): () => void {
    hidratar();
    oyentes.add(oyente);
    return () => {
      oyentes.delete(oyente);
    };
  },

  obtenerInstantanea(): ColumnaTabla[] {
    return estado;
  },

  obtenerInstantaneaServidor(): ColumnaTabla[] {
    return COLUMNAS_OCULTAS_POR_DEFECTO;
  },

  alternar(columna: ColumnaTabla): void {
    if (!CLAVES_VALIDAS.has(columna)) return;

    establecer(
      estado.includes(columna)
        ? estado.filter((actual) => actual !== columna)
        : [...estado, columna],
    );
  },

  establecerOcultas(columnas: unknown): void {
    establecer(depurar(columnas));
  },

  mostrarTodas(): void {
    establecer([]);
  },
};
