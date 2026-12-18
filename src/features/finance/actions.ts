"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { readFinanceEntry, readFinanceOptions } from "./data";
import { financeEntryHref, isLinkedRentCategory } from "./model";
import { requirePermission } from "@/features/auth/workspace";
import {
  financeActions,
  type FinanceActionName,
  type FinanceFormState,
} from "./validation";

const friendlyErrors: Record<string, string> = {
  "42501": "Seu perfil não pode realizar esta operação.",
  "23505": "Já existe um registro com estes dados.",
  "23503":
    "A competência de uma previsão vinculada ao contrato deve ser preservada.",
  "23502": "Preencha os campos obrigatórios.",
  "23514": "Os valores informados não atendem às regras do lançamento.",
  "22P02": "Revise os dados informados.",
  P0002: "O registro não está disponível na sua organização.",
  GSI01: "O lançamento mudou. Recarregue a página antes de editar.",
  GSI02:
    "Esta solicitação já foi utilizada. Recarregue a página para uma nova operação.",
};

export async function saveFinance(
  action: FinanceActionName,
  previous: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  if (!Object.hasOwn(financeActions, action))
    return { error: "Operação financeira inválida." };
  const { supabase, membership } = await requirePermission(
    action.startsWith("option_") ? "manage" : "operate",
  );
  const input = Object.fromEntries(
    Array.from(form.entries()).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" &&
        (entry[0] === "request_id" ||
          Object.hasOwn(financeActions[action].shape, entry[0])),
    ),
  );
  const failure = (error: string) => ({
    error,
    fields: input,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const key = z.uuid().safeParse(input.request_id);
  if (!key.success)
    return failure("Atualize a página antes de tentar novamente.");
  const payload = financeActions[action].safeParse(input);
  if (!payload.success)
    return failure(payload.error.issues[0]?.message ?? "Revise os campos.");

  if (action === "create" && input.direction === "inflow") {
    const options = await readFinanceOptions();
    const category = options.find((option) => option.id === input.category_id);
    if (category && isLinkedRentCategory(category)) {
      return failure("Registre este recebimento em Financeiro → Aluguéis.");
    }
  }

  const { data, error } = await supabase.rpc("finance_write", {
    p_org: membership.organization.id,
    p_key: key.data,
    p_action: action,
    p_data: payload.data,
  });
  if (error)
    return failure(
      (error.code === "22023" ? error.message : friendlyErrors[error.code]) ??
        "Não foi possível salvar. Confira a conexão com o banco e tente novamente.",
    );

  const result = z
    .union([
      z.object({ id: z.uuid() }),
      z.object({ count: z.number().int().nonnegative() }),
    ])
    .safeParse(data);
  if (!result.success)
    return failure("Não foi possível verificar a operação. Atualize a página.");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/financeiro/alugueis-antecipados");
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/alugueis/[owner]", "page");
  revalidatePath("/financeiro/repasses");
  revalidatePath("/financeiro/despesas-fixas");
  revalidatePath("/configuracoes");
  revalidatePath("/dashboard");
  if (action === "recurring_generate") {
    if (!("count" in result.data))
      return failure(
        "Não foi possível verificar a geração. Atualize a página.",
      );
    redirect(
      "/financeiro/despesas-fixas?mes=" +
        encodeURIComponent(input.month) +
        "&geradas=" +
        result.data.count,
    );
  }
  if (action === "recurring_save" || action === "recurring_toggle") {
    redirect(
      "/financeiro/despesas-fixas?salvo=" +
        (action === "recurring_save" ? "modelo" : "situacao"),
    );
  }
  if (action.startsWith("option_")) {
    redirect(
      input.kind === "bank_account"
        ? "/financeiro/contas-bancarias?salvo=1"
        : "/configuracoes?salvo=1",
    );
  }
  if (!("id" in result.data))
    return failure("Não foi possível verificar a operação. Atualize a página.");
  const saved = await readFinanceEntry(result.data.id);
  if (!saved) return failure("Não foi possível consultar o lançamento salvo.");
  redirect(
    financeEntryHref(
      saved.entry.direction,
      saved.entry.reference_month,
      saved.entry.id,
      action,
    ),
  );
}
