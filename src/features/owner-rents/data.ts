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
      rent: cents,
      paid: cents,
      subtotal: cents,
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
  const { data, error } = await supabase.rpc("owner_rent_list", {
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
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_monthly_payout_list", {
    p_org: membership.organization.id,
    p_month: month ? month + "-01" : null,
    p_query: search,
    p_page: page,
  });
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error("Não foi possível consultar os repasses mensais.");
  }
  return data === null ? null : monthlyPayoutList.parse(data);
}
