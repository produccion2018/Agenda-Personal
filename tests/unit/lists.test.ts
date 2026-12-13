import { describe, expect, it } from "vitest";
import { progress, splitDictation, templateItems, tripItems, TRIP_SECTIONS } from "@/lib/lists";

describe("plantilla de viaje", () => {
  it("incluye todas las categorías pedidas", () => {
    const sections = new Set(tripItems({ special: ["Cámara"] }).map((i) => i.section));
    for (const s of TRIP_SECTIONS) expect(sections.has(s)).toBe(true);
  });

  it("usa cantidad y tipo de maletas, equipaje de mano, ropa y zapatos", () => {
    const items = tripItems({
      bags: 2,
      bagType: "valija_grande",
      carryOn: true,
      clothes: 7,
      shoes: 3,
    }).map((i) => i.title);
    expect(items).toContain("Valija grande x2 (revisar ruedas y cierres)");
    expect(items).toContain("Equipaje de mano");
    expect(items).toContain("Remeras / camisas x7");
    expect(items).toContain("3 pares de zapatos en total");
  });

  it("sin equipaje de mano no lo sugiere; clima frío agrega abrigo y no malla", () => {
    const items = tripItems({ carryOn: false, climate: "frio" }).map((i) => i.title);
    expect(items).not.toContain("Equipaje de mano");
    expect(items).toContain("Abrigo / campera");
    expect(items).not.toContain("Malla / traje de baño");
  });

  it("los objetos específicos van a Otros", () => {
    const otros = tripItems({ special: ["Caña de pescar", "  ", "Regalos"] }).filter(
      (i) => i.section === "Otros",
    );
    expect(otros.map((i) => i.title)).toEqual(["Caña de pescar", "Regalos"]);
  });

  it("otras plantillas", () => {
    expect(templateItems("compras").length).toBeGreaterThan(10);
    expect(templateItems("mudanza").some((i) => i.title === "Cajas")).toBe(true);
  });
});

describe("progreso y dictado", () => {
  it("calcula el porcentaje", () => {
    expect(progress(0, 0)).toBe(0);
    expect(progress(4, 1)).toBe(25);
    expect(progress(3, 3)).toBe(100);
  });

  it("separa varios elementos dictados", () => {
    expect(splitDictation("pasta de dientes, cargador; protector solar.")).toEqual([
      "Pasta de dientes",
      "Cargador",
      "Protector solar",
    ]);
    expect(splitDictation("anteojos coma llaves de casa")).toEqual(["Anteojos", "Llaves de casa"]);
    expect(splitDictation("   ")).toEqual([]);
  });
});
