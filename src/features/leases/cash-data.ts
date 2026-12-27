import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { statuses } from "@/features/finance/model";
import { supabaseConfig } from "@/lib/supabase/config";

const cents = z.string().regex(/^\d+$/).transform(BigInt);
const payout = z.object({
  entry_id: z.uuid(),
  source_id: z.uuid(),
  status: z.enum(statuses),
  expected: cents,
  settled: cents,
});
const context = z.object({
  receipt_entry: z.uuid().nullable(),
  payouts: z.array(payout),
});

const listing = z.object({
  count: z.number().int().nonnegative(),
  total: cents,
  expected: cents,
  settled: cents,
  rows: z
    .array(
      z.object({
        source_id: z.uuid(),
        receipt_entry: z.uuid(),
        payout_entry: z.uuid().nullable(),
        lease_id: z.uuid(),
        lease_name: z.string(),
        owner_name: z.string(),
        tenant_name: z.string(),
        property_name: z.string(),
        payment_method: z.string().default("Não informada"),
        reference_month: z.iso.date(),
        occurred_on: z.iso.date(),
        due_on: z.iso.date(),
        reversed_on: z.iso.date().nullable(),
        received: cents,
        expected: cents.nullable(),
        settled: cents.nullable(),
        status: z.enum([...statuses, "confirmed", "reversed"]),
      }),
    )
    .max(15),
});

function migrationPending(error: { code?: string; message: string }) {
  return (
    error.code === "PGRST202" ||
    (supabaseConfig()?.key === "publishable-fixture-only" &&
      error.message === "Unknown fixture path")
  );
}

export async function readLeasePayoutContext(entryId: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("lease_payout_context", {
    p_org: membership.organization.id,
    p_entry: entryId,
  });
  if (error) {
    if (migrationPending(error))
      return { available: false, receipt_entry: null, payouts: [] };
    throw new Error("Não foi possível consultar os vínculos de repasse.");
  }
  return { available: true, ...context.parse(data) };
}

export async function readLeaseCashList(
  mode: "advance" | "payout",
  filter: {
    month: string | null;
    basis: "cash" | "competence";
    status: string;
    search: string;
    page: number;
  },
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("lease_cash_list", {
    p_org: membership.organization.id,
    p_mode: mode,
    p_month: filter.month,
    p_basis: filter.basis,
    p_status: filter.status || null,
    p_query: filter.search,
    p_page: filter.page,
  });
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error("Não foi possível consultar as operações de aluguel.");
  }
  return listing.parse(data);
}
