import { z } from "zod";
import { parseCurrency } from "@/features/finance/validation";

export const summaryPath = "/financeiro/resumo";
const cents = z.string().regex(/^-?\d+$/);
const record = z.object({ id: z.uuid(), name: z.string() });
export const summarySchema = z.object({
  totals: z.record(z.string(), cents),
  brokers: z.array(record),
  banks: z.array(record.extend({ value: cents })),
  previous: cents,
  version: z.number().int().nonnegative(),
});
export type Summary = z.infer<typeof summarySchema>;

export function balanceCents(input: string) {
  const value = input.trim();
  const unsigned = value.replace(/^-/, "");
  if (/^0+(,0{1,2})?$/.test(unsigned)) return 0n;
  const amount = parseCurrency(unsigned);
  if (!amount) return null;
  return BigInt(amount) * (value.startsWith("-") ? -1n : 1n);
}

export const resultLabels = [
  "Entradas brutas",
  "Saídas brutas",
  "Total com Vanilson",
  "Total só Gran Sul",
] as const;

export type Line = [string, bigint];
export const total = (rows: Line[]) =>
  rows.reduce((sum, [, value]) => sum + value, 0n);
export function summaryLines({ totals, brokers }: Summary) {
  const value = (key: string) => BigInt(totals[key] ?? "0");
  const income: Line[] = [
    ["Aluguéis recebidos", value("rent")],
    ["Acordos recebidos", value("agreement")],
    ["Primeiros aluguéis recebidos", value("first")],
    ["Entradas avulsas", value("extra")],
    ["Taxas de boletos compensados", value("boleto")],
    ["Aluguéis antecipados", value("advance")],
  ];
  const expenses: Line[] = [
    ["Despesas fixas Gran Sul", value("fixed")],
    ["Despesas avulsas", value("other")],
    ["Despesas Vanilson", value("vanilson")],
    ["IPTU sem reembolso", value("iptu")],
    ["Taxas bancárias", value("fees")],
    ["Guias jurídicas sem reembolso", value("guides")],
    ["Saídas avulsas sem reembolso", value("owner") + value("miscRefund")],
    ["Repasses a proprietários · mês atual", value("payout")],
    ...brokers.map(({ id, name }): Line => [
      "Corretagem · " + name,
      value("broker:" + id),
    ]),
    ["Repasses a proprietários · meses anteriores", value("previousPayout")],
  ];
  const received = total(income),
    paid = total(expenses);
  const net = received - paid;
  return {
    income,
    expenses,
    received,
    paid,
    net,
    agency: net + value("vanilson"),
  };
}
