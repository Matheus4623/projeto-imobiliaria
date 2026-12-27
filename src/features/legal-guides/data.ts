import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";

const cents = z.string().regex(/^\d+$/).transform(BigInt);
const resultSchema = z.object({
  totals: z.object({
    count: z.number().int().nonnegative(),
    amount: cents,
    refund: cents,
    net: cents,
  }),
  rows: z.array(
    z.object({
      entry_id: z.uuid(),
      paid_on: z.iso.date(),
      owner: z.string(),
      tenant: z.string(),
      amount: cents,
      refund: cents,
    }),
  ),
});
export async function readLegalGuides(
  month: string,
  search: string,
  page: number,
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("legal_guides_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_search: search,
    p_page: page,
  });
  if (error) throw new Error("Não foi possível consultar as guias jurídicas.");
  return resultSchema.parse(data);
}
