export interface Historial<T> {
  registrar: (anterior: T) => void;
  deshacer: () => T | undefined;
  cantidad: () => number;
  vaciar: () => void;
}

export function crearHistorial<T>(maximo = 50): Historial<T> {
  let pila: T[] = [];
  return {
    registrar(anterior) {
      pila.push(anterior);
      if (pila.length > maximo) pila = pila.slice(pila.length - maximo);
    },
    deshacer: () => pila.pop(),
    cantidad: () => pila.length,
    vaciar() {
      pila = [];
    },
  };
}

export function esAtajoDeshacer(evento: KeyboardEvent): boolean {
  if (!(evento.ctrlKey || evento.metaKey) || evento.shiftKey || evento.altKey) return false;
  if (evento.key.toLowerCase() !== "z") return false;
  const destino = evento.target as HTMLElement | null;
  if (destino) {
    const etiqueta = destino.tagName;
    if (etiqueta === "INPUT" || etiqueta === "TEXTAREA" || etiqueta === "SELECT" || destino.isContentEditable) return false;
  }
  return !document.querySelector('[role="dialog"]');
}
