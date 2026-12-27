"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/features/auth/workspace";
import { parseCurrency } from "@/features/finance/validation";
import { firstRentsPath, brokersPath } from "./model";
const currency = z.string().transform((value, ctx) => {
  const cents = parseCurrency(value);
  if (!cents || Number(cents) > 100000000000) {
    ctx.addIssue({ code: "custom", message: "Informe um valor válido." });
    return z.NEVER;
  }
  return cents;
});
const zero = z.union([
  z
    .string()
    .regex(/^0+(,0{1,2})?$/)
    .transform(() => "0"),
  currency,
]);
const id = z.uuid();
const optionalId = z.union([id, z.literal("")]);
const date = z.iso.date();
const firstSchema = z.object({
  id: optionalId,
  lease: id,
  broker: optionalId,
  method: id,
  date,
  amount: currency,
  expenses: zero,
});
const brokerBase = z.object({ broker: id, month: date });
const schemas = {
  item: brokerBase.extend({
    id: optionalId,
    description: z.string().trim().min(1).max(200),
    closing_amount: currency,
    commission_bps: currency.refine(
      (value) => Number(value) <= 10000,
      "Informe uma porcentagem entre 0,01 e 100.",
    ),
  }),
  delete: brokerBase.extend({ id }),
  pay: brokerBase.extend({ amount: zero, date, ids: z.array(id).min(1) }),
};
export async function saveFirstRent(form: FormData) {
  const { supabase, membership } = await requirePermission("operate");
  const key = id.safeParse(form.get("request_id"));
  const data = firstSchema.safeParse(Object.fromEntries(form));
  if (!key.success || !data.success)
    return { error: "Confira os campos informados." };
  const { error } = await supabase.rpc("first_rent_write", {
    p_org: membership.organization.id,
    p_key: key.data,
    p_data: data.data,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message
          : "Não foi possível salvar o primeiro aluguel.",
    };
  refresh();
  return { error: null };
}
export async function saveBroker(action: keyof typeof schemas, form: FormData) {
  const { supabase, membership } = await requirePermission("operate");
  if (!Object.hasOwn(schemas, action)) return { error: "Operação inválida." };
  const key = id.safeParse(form.get("request_id"));
  const fields = Object.fromEntries(form);
  const data = schemas[action].safeParse(
    action === "pay" ? { ...fields, ids: form.getAll("ids") } : fields,
  );
  if (!key.success || !data.success)
    return { error: "Confira os campos informados." };
  const { error } = await supabase.rpc("broker_commission_write", {
    p_org: membership.organization.id,
    p_key: key.data,
    p_action: action,
    p_data:
      action === "item"
        ? { ...data.data, amount: "0", receivable: "0" }
        : data.data,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message
          : "Não foi possível salvar o lançamento.",
    };
  refresh();
  return { error: null };
}
function refresh() {
  for (const path of [
    firstRentsPath,
    brokersPath,
    "/financeiro/entradas",
    "/financeiro/saidas",
    "/dashboard",
  ])
    revalidatePath(path);
  revalidatePath(brokersPath + "/[broker]", "page");
}
