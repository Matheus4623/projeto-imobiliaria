import { z } from "zod";
const number = z.coerce.number().int();
const amount = number.nonnegative();
const id = z.uuid();
const firstRentRow = z.object({
  id,
  lease_id: id,
  broker_id: id.nullable(),
  broker: z.string().nullable(),
  received_on: z.string(),
  payment_method_id: id,
  method: z.string(),
  amount,
  expenses: amount,
  agency_commission: amount,
  broker_commission: amount,
  address: z.string(),
  tenant: z.string(),
  editable: z.boolean(),
});
export const firstRentsSchema = z.object({
  leases: z.array(
    z.object({
      id,
      property: z.string(),
      address: z.string(),
      tenant: z.string(),
      used: z.boolean(),
    }),
  ),
  brokers: z.array(z.object({ id, name: z.string(), active: z.boolean() })),
  methods: z.array(z.object({ id, name: z.string() })),
  rows: z.array(firstRentRow),
});
export const brokerTotalsSchema = z.object({
  commission: amount,
  debits: amount,
  credits: amount,
  paid: amount,
  balance: number,
});
export const brokersSchema = z.object({
  brokers: z.array(brokerTotalsSchema.extend({ id, name: z.string() })),
});
export const brokerDetailSchema = z.object({
  id,
  name: z.string(),
  totals: brokerTotalsSchema,
  items: z.array(
    z.object({
      id,
      description: z.string(),
      amount,
      receivable: amount,
      closing_amount: amount.nullable().default(null),
      commission_bps: amount.nullable().default(null),
    }),
  ),
  payments: z.array(z.object({ id, paid_on: z.string(), amount })),
  allocations: z
    .array(
      z.object({
        source_id: id,
        kind: z.enum(["commission", "item"]),
        cash: amount,
        deduction: amount,
      }),
    )
    .default([]),
  commissions: z.array(
    z.object({
      id,
      date: z.string(),
      address: z.string(),
      amount,
      gross: amount,
      net: amount,
    }),
  ),
});
export type FirstRents = z.infer<typeof firstRentsSchema>;
export type FirstRent = z.infer<typeof firstRentRow>;
export type BrokerTotals = z.infer<typeof brokerTotalsSchema>;
export type BrokerDetail = z.infer<typeof brokerDetailSchema>;
export type Brokers = z.infer<typeof brokersSchema>;
export const firstRentsPath = "/financeiro/primeiro-aluguel";
export const brokersPath = "/financeiro/corretagens";
export const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    cents / 100,
  );
export const moneyInput = (cents: number) =>
  (cents / 100).toFixed(2).replace(".", ",");
export function brokerStatus(totals: BrokerTotals) {
  return totals.balance > 0 ? "pending" : totals.paid > 0 ? "paid" : "neutral";
}

export function brokerReportHref(broker: string, month: string) {
  return `${brokersPath}/${broker}/relatorio?mes=${encodeURIComponent(month)}`;
}

export type BrokerStatementRow = {
  id: string;
  kind: "commission" | "item";
  description: string;
  amount: number | null;
  receivable: number;
  remaining: number;
  status: "paid" | "pending" | "neutral";
};
export function brokerStatementRows(data: BrokerDetail): BrokerStatementRow[] {
  const allocated = new Map<string, number>();
  for (const row of data.allocations)
    allocated.set(
      row.source_id,
      (allocated.get(row.source_id) ?? 0) + row.cash + row.deduction,
    );
  const source = (
    id: string,
    kind: "commission" | "item",
    description: string,
    amount: number | null,
    receivable: number,
  ): BrokerStatementRow => {
    const remaining = Math.max(0, receivable - (allocated.get(id) ?? 0));
    return {
      id,
      kind,
      description,
      amount,
      receivable,
      remaining,
      status: receivable === 0 ? "neutral" : remaining > 0 ? "pending" : "paid",
    };
  };
  return [
    ...data.commissions.map((row) =>
      source(
        row.id,
        "commission",
        `Primeiro aluguel · ${row.address}`,
        row.gross,
        row.amount,
      ),
    ),
    ...data.items.map((row) =>
      source(
        row.id,
        "item",
        row.description,
        row.closing_amount,
        row.receivable,
      ),
    ),
  ];
}
export function availableBrokerDeductions(data: BrokerDetail) {
  return Math.max(
    0,
    data.totals.debits -
      data.allocations.reduce((total, row) => total + row.deduction, 0),
  );
}
