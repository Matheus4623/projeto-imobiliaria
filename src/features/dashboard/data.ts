import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";

const cents = z.string().regex(/^\d+$/).transform(BigInt);

const summarySchema = z.object({
  series: z
    .array(z.object({ month: z.iso.date(), inflow: cents, outflow: cents }))
    .length(6),
  recent: z
    .array(
      z.object({
        id: z.uuid(),
        occurred_on: z.iso.date(),
        direction: z.enum(["inflow", "outflow"]),
        description: z.string(),
        amount: cents,
      }),
    )
    .max(5),
});

export type CashSummary = z.infer<typeof summarySchema>;

export async function readCashSummary(month: string): Promise<CashSummary> {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("dashboard_cash_summary", {
    p_organization_id: membership.organization.id,
    p_month: month + "-01",
  });
  if (error) throw new Error("Falha ao consultar o resumo de caixa.");
  return summarySchema.parse(data);
}
