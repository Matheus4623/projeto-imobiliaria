"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { parseCurrency } from "@/features/finance/validation";
import { todayInBrazil } from "@/features/finance/model";
import { resolveMonth } from "@/features/dashboard/period";

export type LegalGuideState = {
  error?: string;
  values?: Record<string, string>;
  attempts?: number;
};

export async function saveLegalGuide(
  mode: "create" | "refund",
  previous: LegalGuideState,
  form: FormData,
): Promise<LegalGuideState> {
  const { supabase, membership } = await requirePermission("operate");
  const values = Object.fromEntries(
    Array.from(form.entries()).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  const failure = (error: string) => ({
    error,
    values,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const key = z.uuid().safeParse(values.request_id);
  const date = z.iso.date().safeParse(values.occurred_on);
  const amount = parseCurrency(values.amount ?? "");
  if (
    !key.success ||
    !date.success ||
    date.data < "2000-01-01" ||
    date.data > todayInBrazil() ||
    !amount
  )
    return failure("Informe uma data válida e um valor maior que zero.");
  let payload: Record<string, string> = {
    occurred_on: date.data,
    amount_cents: amount,
  };
  if (mode === "create") {
    const owner = z.uuid().safeParse(values.owner_id);
    const tenant = z.uuid().safeParse(values.tenant_id);
    const refundRaw = (values.refund ?? "").trim();
    const refund =
      !refundRaw || /^0(?:,0{1,2})?$/.test(refundRaw)
        ? "0"
        : parseCurrency(refundRaw);
    const refundDate = z.iso.date().safeParse(values.refund_on || date.data);
    if (!owner.success || !tenant.success)
      return failure("Selecione o proprietário e o inquilino.");
    if (refund === null || BigInt(refund) > BigInt(amount))
      return failure("O reembolso não pode ultrapassar o valor da guia.");
    if (
      refund !== "0" &&
      (!refundDate.success ||
        refundDate.data < date.data ||
        refundDate.data > todayInBrazil())
    )
      return failure("Informe a data efetiva do reembolso.");
    payload = {
      ...payload,
      owner_id: owner.data,
      tenant_id: tenant.data,
      refund_cents: refund,
      refund_on: refund === "0" ? date.data : refundDate.data!,
    };
  } else {
    const guide = z.uuid().safeParse(values.guide_id);
    if (!guide.success) return failure("Guia indisponível.");
    payload.guide_id = guide.data;
  }
  const { error } = await supabase.rpc(
    mode === "create" ? "legal_guide_create" : "legal_guide_refund",
    { p_org: membership.organization.id, p_key: key.data, p_data: payload },
  );
  if (error)
    return failure(
      error.code === "22023"
        ? error.message
        : error.code === "GSI02"
          ? "Esta solicitação já foi utilizada. Atualize a página."
          : "Não foi possível registrar. Confira os dados e tente novamente.",
    );
  for (const path of [
    "/financeiro/guias-juridicas",
    "/financeiro/saidas",
    "/financeiro/entradas",
    "/dashboard",
    "/financeiro/contas-a-pagar",
  ])
    revalidatePath(path);
  const month =
    mode === "create" ? date.data.slice(0, 7) : resolveMonth(values.month);
  redirect("/financeiro/guias-juridicas?mes=" + month + "&salvo=" + mode);
}
