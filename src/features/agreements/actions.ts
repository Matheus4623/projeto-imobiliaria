"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { parseCurrency } from "@/features/finance/validation";
import { agreementPath } from "./model";

const currency = z.string().transform((value, ctx) => {
  const cents = parseCurrency(value);
  if (cents === null || Number(cents) > 100000000000) {
    ctx.addIssue({
      code: "custom",
      message: "Informe um valor válido em reais.",
    });
    return z.NEVER;
  }
  return cents;
});
const optionalCurrency = z.union([
  z
    .string()
    .regex(/^0+(,0{1,2})?$/)
    .transform(() => "0"),
  currency,
]);
const date = z.iso
  .date()
  .refine(
    (value) => value >= "2000-01-01" && value <= "2099-12-31",
    "Informe uma data válida.",
  );
const schemas = {
  create: z.object({
    lease: z.uuid(),
    count: z.coerce.number().int().min(1).max(120),
    amount: currency,
    first_due: date,
  }),
  receive: z.object({
    id: z.uuid(),
    amount: currency,
    date,
    honorarium: optionalCurrency,
    discount: optionalCurrency,
    expenses: optionalCurrency,
  }),
  payout: z.object({ owner: z.uuid(), month: date, amount: currency, date }),
};
export async function saveAgreement(
  action: keyof typeof schemas,
  form: FormData,
) {
  const { supabase, membership } = await requirePermission("operate");
  if (!Object.hasOwn(schemas, action)) return { error: "Operação inválida." };
  const key = z.uuid().safeParse(form.get("request_id"));
  const parsed = schemas[action].safeParse(Object.fromEntries(form));
  if (!key.success || !parsed.success)
    return { error: "Confira os campos e os valores informados." };
  const { error } = await supabase.rpc("agreements_write", {
    p_org: membership.organization.id,
    p_key: key.data,
    p_action: action,
    p_data: parsed.data,
  });
  if (error)
    return {
      error: ["22023", "GSI01", "GSI02"].includes(error.code)
        ? error.message
        : "Não foi possível salvar o acordo. Confira os dados e tente novamente.",
    };
  for (const path of [
    agreementPath,
    "/financeiro/repasses",
    "/financeiro/resumo",
    "/financeiro/entradas",
    "/financeiro/saidas",
    "/dashboard",
  ])
    revalidatePath(path);
  revalidatePath("/financeiro/alugueis", "layout");
  return { error: null };
}
