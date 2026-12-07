import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";

import { construirLibroMRP, mapearMatriz } from "@/lib/excel";
import { normalizar } from "@/lib/mrp-store";

const meses = ["2026-12", "2027-01"];
const registros = [
  normalizar({ propietario: "Ana", detalleProducto: "A", unidadMedida: "GLN", tipoPen: "PEN 60/70", proyecciones: { "2027-01": 1000 } }),
  normalizar({ propietario: "Luis", detalleProducto: "B", unidadMedida: "KG", proyecciones: { "2027-01": 500 } }),
];

async function hojas() {
  const bytes = await construirLibroMRP(registros, meses);
  return XLSX.read(bytes, { type: "array" });
}

describe("Excel exportado", () => {
  it("el TOTAL se separa por unidad de medida", async () => {
    const libro = await hojas();
    const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(libro.Sheets[libro.SheetNames[0]]);
    const totales = filas.filter((f) => f["Propietario"] === "TOTAL");
    expect(totales).toHaveLength(2);
    expect(totales.map((f) => [f["UM"], f["Pronóstico Ene 2027"]])).toEqual([
      ["GLN", 1000],
      ["KG", 500],
    ]);
  });

  it("al reimportarlo conserva «Tipo de PEN» y no cuenta los totales como registros", async () => {
    const libro = await hojas();
    const matriz = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[libro.SheetNames[0]], { header: 1 });
    const r = mapearMatriz(matriz as unknown[][], "Hoja1");
    expect(r.registros).toHaveLength(2);
    expect(r.registros.find((x) => x.detalleProducto === "A")?.tipoPen).toBe("PEN 60/70");
  });
});
