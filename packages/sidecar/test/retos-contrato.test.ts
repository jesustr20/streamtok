import { describe, expect, it } from "vitest";
import { RetoConfigSchema, retoDayRows, retoRemainingText, retoTopDonors, retoStatus, retoPage } from "@streamtok/shared";

const D = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

describe("retos (contrato)", () => {
  it("rechaza fecha final anterior a la de inicio", () => {
    expect(RetoConfigSchema.safeParse({ id: "a", startAt: 10, endAt: 5 }).success).toBe(false);
    expect(RetoConfigSchema.safeParse({ id: "a", startAt: 5, endAt: 10 }).success).toBe(true);
  });

  it("la fecha final es opcional (null = sin fecha final)", () => {
    const c = RetoConfigSchema.parse({ id: "a", startAt: 5 });
    expect(c.endAt).toBeNull();
  });

  it("retoDayRows sin fecha final llega hasta hoy", () => {
    const rows = retoDayRows({ startAt: D(2026, 12, 20, 8), endAt: null }, [], D(2026, 12, 22, 12));
    expect(rows.map((r) => r.day)).toEqual(["2026-12-20", "2026-12-21", "2026-12-22"]);
  });

  it("no admite espectadores", () => {
    expect(RetoConfigSchema.safeParse({ id: "a", metric: "viewers", startAt: 1, endAt: 2 }).success).toBe(false);
  });

  it("retoDayRows rellena con 0 los días sin LIVE", () => {
    const rows = retoDayRows({ startAt: D(2026, 12, 20, 8), endAt: D(2026, 12, 23, 23, 59) }, [{ day: "2026-12-22", total: 5, donors: [] }]);
    expect(rows.map((r) => [r.day, r.total])).toEqual([["2026-12-20", 0], ["2026-12-21", 0], ["2026-12-22", 5], ["2026-12-23", 0]]);
  });

  it("retoTopDonors acumula y cuenta días", () => {
    const top = retoTopDonors([
      { day: "2026-12-20", total: 30, donors: [{ handle: "a", nombre: "A", total: 20 }, { handle: "b", nombre: "B", total: 10 }] },
      { day: "2026-12-21", total: 15, donors: [{ handle: "b", nombre: "B", total: 15 }] },
    ]);
    expect(top.map((d) => [d.handle, d.total, d.days])).toEqual([["b", 25, 2], ["a", 20, 1]]);
  });

  it("retoRemainingText", () => {
    expect(retoRemainingText(D(2026, 12, 27, 0), D(2026, 12, 20, 9, 30))).toBe("6 d 14 h");
    expect(retoRemainingText(1000 * 60 * 200, 0)).toBe("3 h 20 min");
    expect(retoRemainingText(1000 * 60 * 45, 0)).toBe("45 min");
  });

  it("retoStatus", () => {
    const config = RetoConfigSchema.parse({ id: "a", startAt: 100, endAt: 200 });
    const reto = { config, state: { id: "a", total: 0, days: [] } };
    expect(retoStatus(reto, 50)).toBe("programado");
    expect(retoStatus(reto, 150)).toBe("en-curso");
    expect(retoStatus(reto, 250)).toBe("terminado");
  });

  it("la página del overlay no lleva acentos graves ni ${ y pone el id", () => {
    const html = retoPage(7340, "mi-reto");
    const js = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
    expect(js).not.toContain("`");
    expect(js).not.toContain("${");
    expect(html).toContain('"mi-reto"');
    expect(html).toContain("retos");
    // el JavaScript debe ser válido
    expect(() => new Function(js)).not.toThrow();
  });
});
