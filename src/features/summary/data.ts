import { requirePermission } from "@/features/auth/workspace";
import { summarySchema } from "./model";

export async function readMonthlySummary(month: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("monthly_summary", {
    p_org: membership.organization.id,
    p_month: month + "-01",
  });
  if (error) throw new Error("Não foi possível consultar o resumo mensal.");
  return summarySchema.parse(data);
}
