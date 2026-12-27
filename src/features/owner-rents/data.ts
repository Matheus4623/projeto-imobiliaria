import { agreementsSchema } from "@/features/agreements/model";
import { todayInBrazil } from "@/features/finance/model";
import { ownerAgreementStatement } from "./agreement-statement";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { supabaseConfig } from "@/lib/supabase/config";

const cents = z
  .string()
  .regex(/^-?\d+$/)
  .transform(BigInt);
const count = z.number().int().nonnegative();
const list = z.object({
  count,
  rows: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      tenancies: count,
      overdue_count: count.default(0),
      overdue_month: z.iso.date().nullable().default(null),
      payment_pending: count,
      payout_paid: z.boolean(),
      payout_pending: z.boolean(),
      payout_legacy: z.boolean(),
      payout_date: z.iso.date().nullable(),
      report_status: z.enum([
        "not_sent",
        "sent",
        "outdated",
        "failed",
        "unconfirmed",
      ]),
      report_date: z.iso.date().nullable(),
    }),
  ),
});

const detail = z.object({
  owner: z.string(),
  count,
  rent: cents,
  paid: cents,
  subtotal: cents,
  administration: cents,
  expenses: cents,
  unallocated: cents,
  expense_count: count,
  expense_items_enabled: z.boolean().default(false),
  iptu_enabled: z.boolean().default(false),
  iptu_received: cents.default(0n),
  iptu_payout: cents.default(0n),
  iptu_total: cents.optional(),
  other_expenses: cents.optional(),
  overdue_months: z
    .array(
      z.object({
        reference_month: z.iso.date(),
        count,
        balance: cents,
        tenants: z
          .array(
            z.object({
              lease_id: z.uuid(),
              tenant: z.string(),
              balance: cents,
            }),
          )
          .default([]),
      }),
    )
    .default([]),
  late_receipts: z
    .array(
      z.object({
        lease_id: z.uuid(),
        reference_month: z.iso.date(),
        tenant: z.string(),
        address: z.string(),
        received_on: z.iso.date(),
        rent: cents,
        interest: cents,
        iptu: cents,
        condo: cents,
        fee: cents,
        expenses: cents,
        transfer: cents,
      }),
    )
    .default([]),
  late_discounts: z
    .array(
      z.object({
        id: z.uuid(),
        reference_month: z.iso.date(),
        description: z.string(),
        amount: cents,
      }),
    )
    .default([]),
  later_payout_months: z
    .array(z.object({ month: z.iso.date(), amount: cents }))
    .default([]),
  received_totals: z.object({
    rent: cents,
    interest: cents,
    subtotal: cents,
    iptu: cents,
    condo: cents,
    collected: cents,
    fee: cents,
    expenses: cents,
    transfer: cents,
  }),
  discounts: z.array(
    z.object({
      id: z.uuid(),
      description: z.string(),
      amount: cents,
      version: count,
      locked: z.boolean().default(false),
    }),
  ),
  expense_rows: z.array(
    z.object({
      expense_id: z.uuid(),
      description: z.string(),
      property: z.string(),
      amount: cents,
      lease_id: z.uuid().nullable(),
      choices: z.array(
        z.object({ lease_id: z.uuid(), tenant: z.string(), lease: z.string() }),
      ),
    }),
  ),
  rows: z.array(
    z.object({
      lease_id: z.uuid(),
      property_id: z.uuid(),
      tenant: z.string(),
      property: z.string(),
      address: z.string(),
      due_on: z.iso.date().nullable().default(null),
      rent: cents,
      paid: cents,
      administration_bps: count,
      administration: cents,
      expenses: cents,
      iptu: cents.default(0n),
      iptu_paid: cents.default(0n),
      iptu_received: cents.default(0n),
      interest: cents,
      condo_received: cents,
      condo_expected: cents,
      condo_destination: z.enum(["owner", "agency"]).nullable(),
      received_subtotal: cents,
      collected: cents,
      received_fee: cents,
      transfer: cents,
      iptu_entry: z.uuid().nullable().default(null),
      iptu_version: count.default(0),
      iptu_cancelled: z.boolean().default(false),
      iptu_other_lease: z.boolean().default(false),
      iptu_destination: z.enum(["owner", "agency"]).nullable().default(null),
      item_count: count.default(0),
      expense_items: z
        .array(
          z.object({
            expense_id: z.uuid(),
            description: z.string(),
            category: z.string(),
            expected: cents,
            amount: cents,
          }),
        )
        .default([]),
      subtotal: cents,
      entry_id: z.uuid().nullable(),
      version: count,
      cancelled: z.boolean(),
    }),
  ),
});

export type RentExpenseItem = z.infer<
  typeof detail
>["rows"][number]["expense_items"][number];

function migrationPending(error: { code?: string; message: string }) {
  return (
    error.code === "PGRST202" ||
    (supabaseConfig()?.key === "publishable-fixture-only" &&
      error.message === "Unknown fixture path")
  );
}

export async function readOwnerRentList(
  month: string,
  search: string,
  page: number,
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_rent_overview", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_query: search,
    p_page: page,
  });
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error("Não foi possível consultar os aluguéis por proprietário.");
  }
  return list.parse(data);
}

export async function readOwnerRentDetail(
  owner: string,
  month: string,
  page: number,
  expensePage: number,
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_rent_detail", {
    p_org: membership.organization.id,
    p_owner: owner,
    p_month: month + "-01",
    p_page: page,
    p_expense_page: expensePage,
  });
  if (error) {
    if (migrationPending(error)) return undefined;
    throw new Error(
      "Não foi possível consultar os aluguéis deste proprietário.",
    );
  }
  return data === null ? null : detail.parse(data);
}

const monthlyPayout = z.object({
  entry_id: z.uuid(),
  date: z.iso.date(),
  amount: cents,
  settled: cents,
  subtotal: cents,
  iptu: cents,
  status: z.string(),
});
const monthlyPayoutStatus = z.object({
  leases: count,
  pending: count,
  subtotal: cents,
  iptu: cents,
  iptu_already_paid: cents,
  suggested: cents,
  agreement_balance: cents.default(0n),
  agreement_paid: cents.default(0n),
  agreement_latest: z.iso.date().nullable().default(null),
  paid_total: cents.default(0n),
  payout_count: count.default(0),
  open_payout: z.boolean().default(false),
  legacy_conflict: z.boolean(),
  active: monthlyPayout.nullable(),
  latest_received_on: z.iso.date().nullable(),
});
export type OwnerMonthlyPayoutStatus = z.infer<typeof monthlyPayoutStatus>;

export async function readOwnerMonthlyPayoutStatus(
  owner: string,
  month: string,
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_monthly_payout_status", {
    p_org: membership.organization.id,
    p_owner: owner,
    p_month: month + "-01",
  });
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error("Não foi possível consultar o repasse mensal.");
  }
  return data === null ? null : monthlyPayoutStatus.parse(data);
}

const monthlyPayoutList = z.object({
  count,
  paid: cents,
  rows: z
    .array(
      z.object({
        entry_id: z.uuid(),
        owner_id: z.uuid(),
        owner: z.string(),
        reference_month: z.iso.date(),
        paid_on: z.iso.date(),
        origin_months: z.array(z.iso.date()),
        agreement: cents.default(0n),
        subtotal: cents,
        iptu: cents,
        expected: cents,
        settled: cents,
        status: z.enum([
          "pending",
          "partial",
          "overdue",
          "completed",
          "cancelled",
        ]),
      }),
    )
    .max(15),
});

export async function readOwnerMonthlyPayoutList(
  month: string | null,
  search: string,
  page: number,
  origin: "todas" | "anterior" | "anteriores",
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc(
    "owner_monthly_payout_list_filtered",
    {
      p_org: membership.organization.id,
      p_month: month ? month + "-01" : null,
      p_query: search,
      p_page: page,
      p_origin: origin,
    },
  );
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error("Não foi possível consultar os repasses mensais.");
  }
  return data === null ? null : monthlyPayoutList.parse(data);
}

export async function readOwnerAgreements(owner: string, month: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("agreements_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_query: "",
  });
  if (error)
    throw new Error("Não foi possível consultar as parcelas dos acordos.");
  const { rows } = agreementsSchema.pick({ rows: true }).parse(data);
  return ownerAgreementStatement(rows, owner, month, todayInBrazil());
}

const report = z.object({
  detail,
  payout: monthlyPayoutStatus,
  expenses: z.array(
    z.object({
      id: z.uuid(),
      reference_month: z.iso.date(),
      property: z.string(),
      tenant: z.string().nullable(),
      description: z.string(),
      category: z.string(),
      status: z.enum([
        "pending",
        "partial",
        "overdue",
        "completed",
        "cancelled",
      ]),
      expected: cents,
      paid: cents,
      deducted: cents,
      available: cents,
    }),
  ),
  previous_expenses: z.array(
    z.object({
      id: z.uuid(),
      reference_month: z.iso.date(),
      property: z.string(),
      tenant: z.string(),
      description: z.string(),
      amount: cents,
    }),
  ),
  payouts: z.array(
    z.object({
      date: z.iso.date(),
      amount: cents,
      agreement: cents.default(0n),
      settled: cents,
      status: z.enum([
        "pending",
        "partial",
        "overdue",
        "completed",
        "cancelled",
      ]),
    }),
  ),
});
export type OwnerRentReport = z.infer<typeof report> & {
  agreements: ReturnType<typeof ownerAgreementStatement>;
};

export async function readOwnerRentReport(owner: string, month: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_rent_report", {
    p_org: membership.organization.id,
    p_owner: owner,
    p_month: month + "-01",
  });
  if (error) throw new Error("Não foi possível gerar o relatório de aluguéis.");
  if (data === null) return null;
  return {
    ...report.parse(data),
    agreements: await readOwnerAgreements(owner, month),
  };
}
