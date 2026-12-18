import { describe, expect, it } from "vitest";
import { can } from "../../src/features/auth/permissions";
import { loginSchema, resetSchema } from "../../src/features/auth/validation";
import {
  dateLabel,
  money,
  resolveMonth,
  shiftMonth,
} from "../../src/features/dashboard/period";

describe("períodos e valores", () => {
  it("usa o mês civil de São Paulo nas viradas em UTC", () => {
    const now = new Date("2027-01-01T01:30:00Z");
    expect(resolveMonth(undefined, now)).toBe("2026-12");
    expect(resolveMonth("2026-13", now)).toBe("2026-12");
    expect(resolveMonth(["2025-01"], now)).toBe("2026-12");
    expect(resolveMonth("2026-01", now)).toBe("2026-01");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(dateLabel("2026-12-01")).toBe("01/12/2026");
  });

  it("formata centavos exatamente, inclusive negativos e inteiros grandes", () => {
    expect(money(123456n)).toMatch(/^R\$\s1\.234,56$/);
    expect(money(-1n)).toMatch(/^-R\$\s0,01$/);
    expect(money(900719925474099151n)).toMatch(
      /9\.007\.199\.254\.740\.991,51$/,
    );
  });
});

describe("autenticação e perfis", () => {
  it("valida os dados de autenticação e confirmação da senha", () => {
    expect(
      loginSchema.safeParse({ email: "invalido", password: "" }).success,
    ).toBe(false);
    const token = "token-ficticio-de-teste";
    expect(
      resetSchema.safeParse({
        token,
        password: "Senha-teste-123",
        confirmation: "Senha-teste-123",
      }).success,
    ).toBe(true);
    expect(
      resetSchema.safeParse({
        token,
        password: "Senha-teste-123",
        confirmation: "Teste-diferente",
      }).success,
    ).toBe(false);
  });

  it("restringe edição a operadores e administração ao administrador", () => {
    expect(can("viewer", "consult")).toBe(true);
    expect(can("viewer", "operate")).toBe(false);
    expect(can("finance", "operate")).toBe(true);
    expect(can("finance", "manage")).toBe(false);
    expect(can("admin", "manage")).toBe(true);
  });
});
