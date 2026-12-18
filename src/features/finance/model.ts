import { z } from "zod";
import { resolveMonth, TIME_ZONE } from "@/features/dashboard/period";

export const directions = ["inflow", "outflow"] as const;
export const optionKinds = [
  "income_category",
  "expense_category",
  "cost_center",
  "payment_method",
  "bank_account",
] as const;
export const statuses = [
  "pending",
  "partial",
  "overdue",
  "completed",
  "cancelled",
] as const;
export type Direction = (typeof directions)[number];
export type OptionKind = (typeof optionKinds)[number];
export type FinanceStatus = (typeof statuses)[number];

export const statusLabels: Record<FinanceStatus, string> = {
  pending: "Pendente",
  partial: "Parcial",
  overdue: "Atrasado",
  completed: "Confirmado",
  cancelled: "Cancelado",
};

export const financeModules = {
  entradas: {
    title: "Entradas",
    direction: "inflow",
    openOnly: false,
    subtitle: "Acompanhe recebimentos previstos e confirmados.",
  },
  saidas: {
    title: "Saídas",
    direction: "outflow",
    openOnly: false,
    subtitle: "Acompanhe despesas previstas e pagamentos confirmados.",
  },
  "contas-a-receber": {
    title: "Contas a receber",
    direction: "inflow",
    openOnly: true,
    subtitle: "Consulte os recebimentos pendentes por vencimento.",
  },
  "contas-a-pagar": {
    title: "Contas a pagar",
    direction: "outflow",
    openOnly: true,
    subtitle: "Consulte os pagamentos pendentes por vencimento.",
  },
} as const;

export function financeModule(slug: string) {
  return Object.hasOwn(financeModules, slug)
    ? financeModules[slug as keyof typeof financeModules]
    : undefined;
}

export function directionPath(direction: Direction) {
  return direction === "inflow" ? "/financeiro/entradas" : "/financeiro/saidas";
}

export function financeEntryHref(
  direction: Direction,
  month: string,
  id: string,
  saved?: string,
) {
  const query = new URLSearchParams({ mes: month.slice(0, 7), movimento: id });
  if (saved) query.set("salvo", saved);
  return directionPath(direction) + "?" + query + "#movimento";
}

export function categoryKind(direction: Direction): OptionKind {
  return direction === "inflow" ? "income_category" : "expense_category";
}

export const optionLabels: Record<OptionKind, string> = {
  income_category: "Categorias de entrada",
  expense_category: "Categorias de saída",
  cost_center: "Centros de custo",
  payment_method: "Formas de pagamento",
  bank_account: "Contas bancárias",
};

export const todayInBrazil = (now = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

export type FinanceSearch = Record<string, string | string[] | undefined>;

export function financeFilters(query: FinanceSearch, openOnly: boolean) {
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const page =
    typeof query.pagina === "string" && /^\d{1,5}$/.test(query.pagina)
      ? Math.min(10_000, Math.max(1, Number(query.pagina)))
      : 1;
  const status = z.enum(statuses).safeParse(query.status);
  const category = z.uuid().safeParse(query.categoria);
  const recurring = z.uuid().safeParse(query.recorrencia);
  const allPeriods =
    query.periodo === "todos" || (openOnly && query.periodo !== "mes");
  return {
    q,
    page,
    status: status.data ?? "",
    category: category.data ?? "",
    recurring: recurring.data ?? "",
    month: resolveMonth(query.mes),
    allPeriods,
  };
}

export const financeOptionSchema = z.object({
  id: z.uuid(),
  kind: z.enum(optionKinds),
  name: z.string(),
  active: z.boolean(),
});
export type FinanceOption = z.infer<typeof financeOptionSchema>;

const centsSchema = z.string().regex(/^\d+$/).transform(BigInt);
const rowSchema = z.object({
  id: z.uuid(),
  description: z.string(),
  category_name: z.string(),
  counterparty: z.string().nullable(),
  due_on: z.iso.date(),
  reference_month: z.iso.date(),
  status: z.enum(statuses),
  expected: centsSchema,
  settled: centsSchema,
});

export const financeListSchema = z.object({
  page: z.number().int().min(1),
  totals: z.object({
    count: z.number().int().nonnegative(),
    expected: centsSchema,
    settled: centsSchema,
    pending: centsSchema,
  }),
  rows: z.array(rowSchema).max(15),
});

export const financeDetailSchema = z.object({
  entry: rowSchema.extend({
    direction: z.enum(directions),
    category_id: z.uuid(),
    cost_center_id: z.uuid().nullable(),
    cost_center_name: z.string().nullable(),
    notes: z.string().nullable(),
    cancellation_reason: z.string().nullable(),
    recurring_id: z.uuid().nullable(),
    default_bank_id: z.uuid().nullable(),
    default_method_id: z.uuid().nullable(),
    version: z.number().int().positive(),
  }),
  movements: z.array(
    z.object({
      id: z.uuid(),
      amount: centsSchema,
      occurred_on: z.iso.date(),
      direction: z.enum(directions),
      bank_account: z.string(),
      payment_method: z.string(),
      reverses_id: z.uuid().nullable(),
      reason: z.string().nullable(),
    }),
  ),
});
export type FinanceEntry = z.infer<typeof financeDetailSchema>["entry"];

export const financeRecurringSchema = z.object({
  id: z.uuid(),
  description: z.string(),
  expected: centsSchema,
  active: z.boolean(),
  version: z.number().int().positive(),
  category_id: z.uuid(),
  category_name: z.string(),
  cost_center_id: z.uuid().nullable(),
  bank_account_id: z.uuid().nullable(),
  payment_method_id: z.uuid().nullable(),
  counterparty: z.string().nullable(),
  notes: z.string().nullable(),
  due_day: z.number().int().min(1).max(31),
  interval_months: z.number().int().min(1).max(24),
  start_month: z.iso.date(),
  end_month: z.iso.date().nullable(),
});

export type FinanceRecurring = z.infer<typeof financeRecurringSchema>;

export function intervalLabel(interval: number) {
  if (interval === 1) return "Mensal";
  if (interval === 12) return "Anual";
  return "A cada " + interval + " meses";
}

export function currencyField(cents: bigint) {
  return (
    (cents / 100n).toString() + "," + (cents % 100n).toString().padStart(2, "0")
  );
}

export function isLinkedRentCategory(option: FinanceOption) {
  return (
    option.kind === "income_category" &&
    ["aluguéis", "aluguéis antecipados", "iptu recebido"].includes(
      option.name.toLocaleLowerCase("pt-BR"),
    )
  );
}
