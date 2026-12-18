"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { parseCurrency } from "@/features/finance/validation";

export type PayoutResult = {
  error?: string;
  values?: { due: string; amount: string; category: string };
  attempts?: number;
};

const stringValue = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value.slice(0, 80) : "";

export async function createPayout(
  sourceId: string,
  requestId: string,
  previous: PayoutResult,
  form: FormData,
): Promise<PayoutResult> {
  const { supabase, membership } = await requirePermission("operate");
  const values = {
    due: stringValue(form.get("due")),
    amount: stringValue(form.get("amount")),
    category: stringValue(form.get("category")),
  };
  const fail = (error: string) => ({
    error,
    values,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const cents = parseCurrency(values.amount);
  const deductions: Record<string, string> = {};
  let discountTotal = 0n;
  for (const [key, rawValue] of form.entries()) {
    if (!key.startsWith("expense-")) continue;
    const keyId = z.uuid().safeParse(key.slice("expense-".length));
    const raw = stringValue(rawValue).trim();
    if (!raw || /^0+(,0{1,2})?$/.test(raw)) continue;
    const value = parseCurrency(raw);
    if (
      !keyId.success ||
      !value ||
      Object.hasOwn(deductions, keyId.data) ||
      Object.keys(deductions).length >= 50
    )
      return fail("Confira os valores selecionados para desconto.");
    deductions[keyId.data] = value;
    discountTotal += BigInt(value);
  }
  if (
    ![sourceId, requestId, values.category].every(
      (id) => z.uuid().safeParse(id).success,
    ) ||
    !cents ||
    !z.iso.date().safeParse(values.due).success ||
    values.due < "2000-01-01" ||
    values.due > "2099-12-31"
  ) {
    return fail("Confira o valor, o vencimento e a categoria do repasse.");
  }
  if (discountTotal > BigInt(cents))
    return fail("A soma dos descontos ultrapassa o valor bruto do repasse.");
  const { data, error } = await supabase.rpc("lease_payout_create", {
    p_org: membership.organization.id,
    p_source: sourceId,
    p_key: requestId,
    p_data: {
      expected_cents: cents,
      due_on: values.due,
      category_id: values.category,
      deductions,
    },
  });
  if (error?.code === "23505")
    return fail("Este recebimento já tem um repasse ativo.");
  if (error?.code === "22023") return fail(error.message);
  const saved = z.uuid().safeParse(data);
  if (error || !saved.success)
    return fail("Não foi possível registrar o repasse.");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/financeiro/repasses");
  revalidatePath("/financeiro/alugueis/[owner]", "page");
  redirect("/financeiro/repasses?salvo=repasse");
}
