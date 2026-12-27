"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/features/auth/workspace";
import { boletoMonthSchema, boletosPath } from "./model";
const schema = z.object({
  key: z.uuid(),
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
  generated: z.coerce.number().int().min(0).max(10000000),
  compensated: z.coerce.number().int().min(0).max(10000000),
  version: z.coerce.number().int().nonnegative(),
});
export async function saveBoletoMonth(form: FormData) {
  const { supabase, membership } = await requirePermission("operate");
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: "Informe quantidades inteiras válidas." };
  const { key, month, ...values } = parsed.data;
  const { data, error } = await supabase.rpc("boleto_month_save", {
    p_org: membership.organization.id,
    p_key: key,
    p_data: { ...values, month: month + "-01" },
  });
  if (error)
    return {
      error: ["22023", "GSI01"].includes(error.code)
        ? error.message
        : "Não foi possível salvar os boletos.",
    };
  for (const path of [boletosPath, "/financeiro/entradas", "/dashboard"])
    revalidatePath(path);
  return { error: null, data: boletoMonthSchema.parse(data) };
}
