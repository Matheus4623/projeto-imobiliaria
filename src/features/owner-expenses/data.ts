import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { statuses } from "@/features/finance/model";
import { supabaseConfig } from "@/lib/supabase/config";

const cents = z.string().regex(/^\d+$/).transform(BigInt);
const expenseChoice = z.object({
  id: z.uuid(),
  description: z.string(),
  amount: cents,
});
const detail = z.object({
  expense: z
    .object({
      owner: z.string(),
      owner_id: z.uuid(),
      property: z.string(),
      property_id: z.uuid(),
      deducted: cents,
      remaining: cents,
    })
    .nullable(),
  available: z.array(expenseChoice),
  deductions: z.array(expenseChoice),
});
const list = z.object({
  count: z.number().int().nonnegative(),
  paid: cents,
  deducted: cents,
  remaining: cents,
  rows: z
    .array(
      z.object({
        entry_id: z.uuid(),
        property: z.string(),
        owner: z.string(),
        description: z.string(),
        category: z.string(),
        status: z.enum(statuses),
        due_on: z.iso.date(),
        expected_cents: cents,
        settled_cents: cents,
        deducted_cents: cents,
        available_cents: cents,
      }),
    )
    .max(15),
});
export type OwnerExpenseChoice = z.infer<typeof expenseChoice>;

function migrationPending(error: { code?: string; message: string }) {
  return (
    error.code === "PGRST202" ||
    (supabaseConfig()?.key === "publishable-fixture-only" &&
      error.message === "Unknown fixture path")
  );
}

export async function readOwnerExpenseContext(entryId: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_expense_context", {
    p_org: membership.organization.id,
    p_entry: entryId,
  });
  if (error) {
    if (migrationPending(error))
      return { expense: null, available: [], deductions: [] };
    throw new Error("Não foi possível consultar as despesas do proprietário.");
  }
  return detail.parse(data);
}

export async function readRentExpenseHistory(filter: {
  search: string;
  owner: string;
  month: string;
  property: string | null;
  page: number;
}) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("owner_rent_expense_list", {
    p_org: membership.organization.id,
    p_query: filter.search,
    p_owner: filter.owner,
    p_month: filter.month + "-01",
    p_property: filter.property,
    p_page: filter.page,
  });
  if (error) {
    if (migrationPending(error)) return null;
    throw new Error(
      "Não foi possível consultar as despesas dos proprietários.",
    );
  }
  return list.parse(data);
}
