import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import {
  financeDetailSchema,
  financeListSchema,
  payablesListSchema,
  payableAlertSchema,
  type PayableFilters,
  financeOptionSchema,
  financeRecurringSchema,
  financeRecurringMonthSchema,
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
  const args = {
    p_org: membership.organization.id,
    p_direction: direction,
    p_open_only: openOnly,
    p_month: filters.allPeriods ? null : filters.month + "-01",
    p_search: filters.q || null,
    p_status: filters.status || null,
    p_category: filters.category || null,
    p_page: filters.page,
    p_recurring: filters.recurring || null,
    p_include_overdue: filters.period === "mes-e-vencidos",
  };
  const { data, error } =
    filters.broker || filters.payoutOrigin
      ? await supabase.rpc("finance_list_period_filtered", {
          ...args,
          p_broker: filters.broker || null,
          p_payout_origin: filters.payoutOrigin || null,
        })
      : await supabase.rpc("finance_list_period", args);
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

export async function readFinanceRecurringMonth(month: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_recurring_month", {
    p_org: membership.organization.id,
    p_month: month + "-01",
  });
  if (error)
    throw new Error("Não foi possível consultar as despesas fixas do mês.");
  return z.array(financeRecurringMonthSchema).parse(data);
}

export async function readPayables(filters: PayableFilters) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_payables_list", {
    p_org: membership.organization.id,
    p_month: filters.allPeriods ? null : filters.month + "-01",
    p_search: filters.q || null,
    p_status: filters.status,
    p_category: filters.category || null,
    p_page: filters.page,
    p_recurring: filters.recurring || null,
    p_include_overdue: filters.period === "mes-e-vencidos",
    p_kind: filters.kind || null,
  });
  if (error) throw new Error("Não foi possível consultar as contas a pagar.");
  return payablesListSchema.parse(data);
}

export async function readPayableAlerts() {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("finance_payable_alerts", {
    p_org: membership.organization.id,
  });
  if (error)
    throw new Error(
      "Não foi possível consultar os vencimentos das contas a pagar.",
    );
  return z.array(payableAlertSchema).parse(data);
}

export async function readFinanceBrokers(month: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("broker_commissions_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_broker: null,
  });
  if (error) throw new Error("Não foi possível consultar os corretores.");
  return z
    .object({ brokers: z.array(z.object({ id: z.uuid(), name: z.string() })) })
    .parse(data).brokers;
}
