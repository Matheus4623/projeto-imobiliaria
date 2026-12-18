import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import {
  financeDetailSchema,
  financeListSchema,
  financeOptionSchema,
  financeRecurringSchema,
  type Direction,
  type financeFilters,
} from "./model";

export async function readFinanceOptions() {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_options_list", {
    p_org: membership.organization.id,
  });
  if (error)
    throw new Error("Não foi possível consultar os cadastros financeiros.");
  return z.array(financeOptionSchema).parse(data);
}

export async function readFinanceRecurring() {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_recurring_list", {
    p_org: membership.organization.id,
  });
  if (error)
    throw new Error("Não foi possível consultar as despesas recorrentes.");
  return z.array(financeRecurringSchema).parse(data);
}

export async function readFinanceList(
  direction: Direction,
  openOnly: boolean,
  filters: ReturnType<typeof financeFilters>,
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_list", {
    p_org: membership.organization.id,
    p_direction: direction,
    p_open_only: openOnly,
    p_month: filters.allPeriods ? null : filters.month + "-01",
    p_search: filters.q || null,
    p_status: filters.status || null,
    p_category: filters.category || null,
    p_page: filters.page,
    p_recurring: filters.recurring || null,
  });
  if (error) throw new Error("Não foi possível consultar os lançamentos.");
  return financeListSchema.parse(data);
}

export async function readFinanceEntry(id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_detail", {
    p_org: membership.organization.id,
    p_id: id,
  });
  if (error) throw new Error("Não foi possível consultar o lançamento.");
  return data === null ? null : financeDetailSchema.parse(data);
}
