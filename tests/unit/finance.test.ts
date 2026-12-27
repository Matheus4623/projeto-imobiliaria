import { describe, expect, it } from "vitest";
import { financeCsv } from "../../src/features/finance/csv";
import {
  financeFilters,
  intervalLabel,
  todayInBrazil,
} from "../../src/features/finance/model";
import {
  financeActions,
  parseCurrency,
} from "../../src/features/finance/validation";

describe("dados financeiros", () => {
  it("exporta CSV em português e protege textos interpretados como fórmulas", () => {
    const output = financeCsv([
      {
        id: "00000000-0000-4000-8000-000000000001",
        description: "=1+1",
        category_name: 'Categoria "A"',
        counterparty: null,
        due_on: "2026-12-22",
        reference_month: "2026-12-01",
        status: "pending",
        expected: 12345n,
        settled: 0n,
      },
    ]);
    expect(output).toContain('"\'=1+1"');
    expect(output).toContain('\"Categoria \"\"A\"\"\"');
    expect(output).toContain('\"22/12/2026\"');
    expect(output).toContain('\"123,45\"');
  });
  it("converte reais em centavos sem arredondamento e recusa formatos ambíguos", () => {
    expect(parseCurrency(" 1.234,56 ")).toBe("123456");
    expect(parseCurrency("12,5")).toBe("1250");
    expect(parseCurrency("0,01")).toBe("1");
    expect(parseCurrency("0,00")).toBeNull();
    expect(parseCurrency("12.50")).toBeNull();
    expect(parseCurrency("1,001")).toBeNull();
    expect(parseCurrency("90071992547409,91")).toBe("9007199254740991");
    expect(parseCurrency("90071992547409,92")).toBeNull();
  });

  it("aplica a data civil brasileira e preserva pendências de períodos anteriores", () => {
    expect(todayInBrazil(new Date("2027-01-01T01:00:00Z"))).toBe("2026-12-31");
    expect(
      financeFilters({ mes: "2026-12", pagina: "0", status: "invalido" }, true),
    ).toMatchObject({
      page: 1,
      allPeriods: true,
      month: "2026-12",
      status: "",
    });
    expect(
      financeFilters({ periodo: "mes", mes: "2026-12" }, true).allPeriods,
    ).toBe(false);
    expect(intervalLabel(12)).toBe("Anual");
    expect(financeFilters({}, true, "outflow")).toMatchObject({
      period: "mes-e-vencidos",
      allPeriods: false,
    });
    expect(financeFilters({ periodo: "todos" }, true, "outflow")).toMatchObject(
      { period: "todos", allPeriods: true },
    );
    expect(financeFilters({ periodo: "mes" }, true, "outflow").period).toBe(
      "mes",
    );
    expect(financeFilters({}, true, "inflow").period).toBe("todos");
    expect(financeFilters({}, false, "outflow").status).toBe("not_cancelled");
    expect(
      financeFilters({ status: "cancelled" }, false, "outflow").status,
    ).toBe("cancelled");
    expect(financeFilters({}, false, "inflow").status).toBe("");
  });

  it("exige motivo nos estornos e nos cancelamentos", () => {
    expect(
      financeActions.cancel.safeParse({
        id: "00000000-0000-4000-8000-000000000001",
        reason: "",
      }).success,
    ).toBe(false);
    expect(
      financeActions.cancel.safeParse({
        id: "00000000-0000-4000-8000-000000000001",
        reason: "Duplicado",
      }).success,
    ).toBe(true);
  });
});
