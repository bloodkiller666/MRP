import { describe, expect, it } from "vitest";

import { extraerDemanda } from "@/lib/abastecimiento-demanda";
import { mapearMatriz } from "@/lib/excel";
import { valorVisible } from "@/lib/valores-excel";
import { conMezcla } from "@/lib/mezclas";
import { combinarRegistros, normalizar } from "@/lib/mrp-store";
import { normalizarMezcla } from "@/lib/normalizar-mezcla";

const mezcla = (x: Partial<ReturnType<typeof normalizar>>) => normalizarMezcla(normalizar(x));

describe("nombres de mezcla del Excel", () => {
  it("lleva cada variante al nombre de la app", () => {
    expect(mezcla({ emulsion: "GENAMIN TAP 100", polimero: "SBS KRATON D1101 AT o DYNASOL - SOLPRENE" })).toMatchObject({
      emulsion: "GENAMIN TAP",
      polimero: "SBS",
    });
    expect(mezcla({ emulsion: "EMUL 02", polimero: "0", aditivo: "0", refineria: "PETTROPERU", tipoAplicacion: "0" })).toMatchObject({
      emulsion: "EMUL-02",
      polimero: "",
      aditivo: "",
      refineria: "PETROPERU",
      tipoAplicacion: "",
    });
  });

  it("reparte la columna Aditivo y acompaña T1000 con T2000", () => {
    expect(mezcla({ aditivo: "EXTRACTO AROMATICO", otrosAditivos: "t1000" })).toMatchObject({
      aditivo: "",
      otrosAditivos: "EXTRACTO AROMATICO, T1000, T2000",
    });
    expect(mezcla({ aditivo: "ACEITE CRUDO DE PALMA", otrosAditivos: "ITERTIX" })).toMatchObject({
      aditivo: "ACEITE CRUDO DE PALMA",
      otrosAditivos: "ITERTIX",
    });
  });

  it("suma el aceite de palma cuando es el segundo aditivo", () => {
    const r = mezcla({ unidadMedida: "GLN", aditivo: "ACEITE EPOXIDADO", otrosAditivos: "ACEITE CRUDO DE PALMA", proyecciones: { "2026-11": 8000 } });
    expect(extraerDemanda([r]).cisternas("aditivo", "ACEITE CRUDO DE PALMA")["2026-11"]).toBe(1);
  });
});

describe("importación que cuadra con el Excel", () => {
  it("muestra lo que dice el Excel y calcula con el nombre unificado", () => {
    const [fila] = mapearMatriz([
      ["Cuenta", "Detalle Producto", "EMUL", "Polimero", "Aditivo", "Otros aditivos", "UM", "Nov-26", "Dec-26"],
      ["A", "X", "EMUL 02", "SBS KUMHO", "EXTRACTO AROMATICO", "t1000", "KG", 263625.25, "2 CISTERNAS"],
    ]).registros;
    expect(valorVisible(fila, "emulsion")).toBe("EMUL 02");
    expect(valorVisible(fila, "polimero")).toBe("SBS KUMHO");
    expect(valorVisible(fila, "aditivo")).toBe("EXTRACTO AROMATICO");
    expect(valorVisible(fila, "otrosAditivos")).toBe("t1000");
    expect(fila).toMatchObject({ polimero: "SBS", aditivo: "", otrosAditivos: "EXTRACTO AROMATICO, T1000, T2000" });
    expect(fila.enExcel?.meses).toEqual({ "2026-12": "2 CISTERNAS" });
    // Se conserva al guardar y al volver a importar, y deja de mostrarse si se edita en la app.
    const guardada = combinarRegistros([normalizar(fila)], [fila], { mesesPronostico: ["2026-11", "2026-12"] }).registros[0];
    expect(valorVisible(guardada, "polimero")).toBe("SBS KUMHO");
    expect(guardada.enExcel?.meses).toEqual({ "2026-12": "2 CISTERNAS" });
    expect(valorVisible({ ...guardada, polimero: "SBR" }, "polimero")).toBe("SBR");
    expect(valorVisible({ ...guardada, aditivo: "ACEITE EPOXIDADO" }, "otrosAditivos")).toBe(guardada.otrosAditivos);
  });

  it("lo que viene del Excel no se rellena con las reglas", () => {
    const [fila] = mapearMatriz([
      ["Cuenta", "Detalle Producto", "Tipo PEN", "EMUL", "Polimero", "Aditivo", "UM", "Nov-26"],
      ["A", "PRIMETEC", "AC30", "EMUL 08", "0", "GASOHOL/DIESEL", "GLN", 10],
    ]).registros;
    expect(conMezcla(fila)).toMatchObject({ aditivo: "", otrosAditivos: "GASOHOL/DIESEL", polimero: "" });
    // Una fila creada en la app sí usa las reglas.
    expect(conMezcla(normalizar({ detalleProducto: "PRIMETEC", tipoPen: "AC30" })).aditivo).toBe("ACEITE CRUDO DE PALMA");
  });

  it("no convierte en número una celda con texto y la informa", () => {
    const r = mapearMatriz([
      ["Cuenta", "Detalle Producto", "UM", "Nov-26", "Dec-26"],
      ["A", "PRIMETEC", "GLN", "1,100", "2 CISTERNAS"],
    ]);
    expect(r.registros[0].proyecciones).toEqual({ "2026-11": 1100 });
    expect(r.celdasConTexto).toEqual([{ cliente: "A", producto: "PRIMETEC", columna: "Dec-26", texto: "2 CISTERNAS" }]);
  });

  const fila = (id: string, departamento: string, proyecciones: Record<string, number>, extra = {}) =>
    normalizar({ id, cuenta: "UNNA", detalleProducto: "PEN", unidadMedida: "GLN", departamento, proyecciones, ...extra });

  it("una celda vaciada deja de contar y cada departamento conserva su fila", () => {
    const actuales = [fila("ica", "ICA", { "2026-11": 100 }), fila("piura", "PIURA", { "2026-11": 50 })];
    const archivo = [fila("n1", "PIURA", { "2026-12": 50 }), fila("n2", "ICA", { "2026-11": 100 })];
    const r = combinarRegistros(actuales, archivo, { mesesPronostico: ["2026-11", "2026-12"] });
    expect(r.registros.map((x) => [x.id, x.proyecciones])).toEqual([
      ["ica", { "2026-11": 100 }],
      ["piura", { "2026-12": 50 }],
    ]);
  });

  it("al igualar quita lo que no está, salvo lo que tiene real", () => {
    const actuales = [
      fila("a", "ICA", { "2026-11": 1 }, { refineria: "VIEJA" }),
      fila("b", "LIMA", { "2026-11": 2 }, { cuenta: "SIN REAL" }),
      fila("c", "LIMA", { "2026-11": 3 }, { cuenta: "CON REAL", reales: { "2026-11": 3 } }),
    ];
    const r = combinarRegistros(actuales, [fila("n", "ICA", { "2026-11": 9 }, { refineria: "REPSOL" })], {
      mesesPronostico: ["2026-11"],
      igualar: true,
    });
    expect(r).toMatchObject({ actualizados: 1, anexados: 0, eliminados: 1, conservadosPorReal: 1 });
    expect(r.registros.map((x) => [x.id, x.refineria, x.proyecciones["2026-11"], x.reales["2026-11"]])).toEqual([
      ["a", "REPSOL", 9, undefined],
      ["c", "", undefined, 3],
    ]);
  });
});
