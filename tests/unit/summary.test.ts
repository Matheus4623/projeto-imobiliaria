import { expect, it } from "vitest";
import { balanceCents, summaryLines } from "../../src/features/summary/model";
it("soma todas as fixas, separa as corretagens e acrescenta somente Vanilson ao segundo resultado", () => {
  const { received, paid, net, agency, expenses } = summaryLines({
    banks: [],
    brokers: [
      { id: "a", name: "Ana" },
      { id: "b", name: "Bia" },
    ],
    previous: "0",
    version: 0,
    totals: {
      rent: "6000000",
      agreement: "210000",
      first: "490000",
      extra: "120000",
      boleto: "55000",
      advance: "325000",
      fixed: "540000",
      other: "85000",
      vanilson: "240000",
      iptu: "32000",
      fees: "18000",
      guides: "45000",
      owner: "25000",
      payout: "4140000",
      "broker:a": "120000",
      "broker:b": "85000",
      previousPayout: "320000",
    },
  });
  expect(expenses).toContainEqual(["Corretagem · Ana", 120000n]);
  expect([received, paid, net, agency]).toEqual([
    7200000n,
    5650000n,
    1550000n,
    1790000n,
  ]);
});
it("aceita saldo negativo e zero e rejeita formatos inválidos", () => {
  expect(balanceCents("-1.230,40")).toBe(-123040n);
  expect(balanceCents("0,00")).toBe(0n);
  expect(balanceCents("1.00")).toBeNull();
  expect(balanceCents("")).toBeNull();
});
