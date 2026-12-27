import { expect, it } from "vitest";
import type { AgreementRow } from "../../src/features/agreements/model";
import { ownerAgreementStatement } from "../../src/features/owner-rents/agreement-statement";

const installment: AgreementRow = {
  id: "row",
  owner_id: "a",
  owner: "Ana",
  tenant: "Marcos",
  property: "Casa 2",
  number: 1,
  installment_count: 3,
  installment_cents: 150000,
  due_on: "2026-11-10",
  paid_on: "2026-12-02",
  paid: 150000,
  honorarium: 20000,
  discount: 5000,
  expenses: 10000,
  subtotal: 115000,
  fee_bps: 800,
  administration: 9200,
  payout: 105800,
  payout_id: "payout",
};
const statement = (rows: AgreementRow[], month = "2026-12") =>
  ownerAgreementStatement(rows, "a", month, "2026-12-12");
it("isola o proprietário e inclui o recebimento tardio uma única vez", () => {
  const rows = [
    installment,
    { ...installment, owner_id: "b", tenant: "Outro inquilino" },
  ];
  const original = statement(rows, "2026-11");
  expect(original.rows).toHaveLength(1);
  expect(original.rows[0].cells).toContain("Pago em 02/12/2026");
  expect(original.totals[5]).toMatch(/\b0,00$/);
  const current = statement(rows);
  expect(current.rows).toHaveLength(1);
  expect(current.rows[0].cells).toContain("Repassado");
  expect(current.totals.slice(5, 9)).toEqual(
    [/1\.500,00/, /350,00/, /92,00/, /1\.058,00/].map((pattern) =>
      expect.stringMatching(pattern),
    ),
  );
  expect(statement(rows, "2027-01").rows).toHaveLength(0);
  expect(
    statement(rows.map((row) => ({ ...row, owner_id: "b" }))).rows,
  ).toHaveLength(0);
});
it("exibe parcelas vencidas e pendentes sem somar valores a receber", () => {
  const open = {
    ...installment,
    paid_on: null,
    paid: 0,
    payout: 0,
    payout_id: null,
  };
  const data = statement([
    { ...open, due_on: "2026-12-10" },
    { ...open, id: "other", due_on: "2026-12-12" },
  ]);
  expect(data.rows.map((r) => r.cells[4])).toEqual(["Vencido", "Pendente"]);
  expect(data.totals.slice(5, 9)).toEqual(
    Array(4).fill(expect.stringMatching(/\b0,00$/)),
  );
  expect(
    statement([{ ...installment, payout_id: null }]).rows[0].cells,
  ).toContain("A repassar");
});
