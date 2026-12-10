import { parsearNumero } from "./utils";

export function interpretarCantidad(texto: string, actual: number | undefined): number | null | undefined {
  const limpio = texto.trim();
  if (limpio === "") return undefined;

  const acumula = limpio.startsWith("+");
  const partes = (acumula ? limpio.slice(1) : limpio).split("+");
  let suma = acumula ? (actual ?? 0) : 0;
  for (const parte of partes) {
    const numero = parsearNumero(parte);
    if (numero === undefined || numero < 0) return null;
    suma += numero;
  }
  return Math.round(suma * 100) / 100;
}

export function textoCantidad(valor: number | undefined): string {
  return valor === undefined ? "" : String(Math.round(valor * 100) / 100);
}
