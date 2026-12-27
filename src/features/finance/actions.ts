"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  readFinanceEntry,
  readFinanceOptions,
  readFinanceRecurring,
} from "./data";
import {
  financeEntryHref,
  isAgreementCategory,
  isFirstRentCategory,
  isLinkedRentCategory,
  isManualIncomeCategory,
  payableGroupForCategory,
} from "./model";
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

  if (action === "create") {
    return failure(
      input.direction === "inflow"
        ? "Cadastre a entrada diretamente como recebida."
        : "Cadastre a saída diretamente como paga.",
    );
  }
  if (action === "payable_create") {
    const category = (await readFinanceOptions()).find(
      (option) => option.id === input.category_id,
    );
    if (
      category?.kind === "expense_category" &&
      category.name === "Taxas bancárias"
    )
      return failure(
        "Registre a taxa diretamente em Saídas → Taxas bancárias.",
      );
  }
  if (action === "receive_now") {
    const options = await readFinanceOptions();
    const category = options.find((option) => option.id === input.category_id);
    if (category && isFirstRentCategory(category)) {
      return failure(
        "Registre este recebimento em Financeiro → Primeiro aluguel.",
      );
    }
    if (category && isAgreementCategory(category)) {
      return failure("Registre este recebimento em Financeiro → Acordos.");
    }
    if (category && isLinkedRentCategory(category)) {
      return failure("Registre este recebimento em Financeiro → Aluguéis.");
    }
    if (
      category?.kind === "income_category" &&
      category.name.toLocaleLowerCase("pt-BR") ===
        "taxas de boletos compensados"
    )
      return failure("Registre as quantidades em Financeiro → Boletos.");
    if (!category || !category.active || !isManualIncomeCategory(category)) {
      return failure("Selecione Entradas avulsas.");
    }
  }

  if (["payable_edit", "payable_cancel", "payable_reverse"].includes(action)) {
    const existing = await readFinanceEntry(input.id);
    if (!existing || existing.entry.direction !== "outflow")
      return failure("Despesa indisponível.");
  }
  if (action === "pay_now") {
    const category = (await readFinanceOptions()).find(
      (option) => option.id === input.category_id,
    );
    if (
      !category?.active ||
      category.kind !== "expense_category" ||
      category.name !== "Despesas avulsas"
    )
      return failure("Selecione Despesas avulsas.");
  }
  const { data, error } =
    action === "pay_now"
      ? await supabase.rpc("finance_pay_now", {
          p_org: membership.organization.id,
          p_key: key.data,
          p_data: payload.data,
        })
      : action === "bank_fee_now"
        ? await supabase.rpc("finance_bank_fee_now", {
            p_org: membership.organization.id,
            p_key: key.data,
            p_data: payload.data,
          })
        : action === "receive_now"
          ? await supabase.rpc("finance_receive_now", {
              p_org: membership.organization.id,
              p_key: key.data,
              p_data: payload.data,
            })
          : action === "payable_settle"
            ? await supabase.rpc("finance_payable_settle", {
                p_org: membership.organization.id,
                p_key: key.data,
                p_data: payload.data,
              })
            : action === "recurring_settle"
              ? await supabase.rpc("finance_recurring_settle", {
                  p_org: membership.organization.id,
                  p_key: key.data,
                  p_data: payload.data,
                })
              : await supabase.rpc("finance_write", {
                  p_org: membership.organization.id,
                  p_key: key.data,
                  p_action: action.startsWith("payable_")
                    ? action.slice("payable_".length)
                    : action,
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
  revalidatePath("/financeiro/contas-a-pagar");
  revalidatePath("/configuracoes");
  revalidatePath("/dashboard");
  revalidatePath("/financeiro/taxas-bancarias");
  if (action === "bank_fee_now")
    redirect(
      "/financeiro/taxas-bancarias?mes=" +
        input.occurred_on.slice(0, 7) +
        "&salvo=1",
    );
  if (action === "recurring_generate") {
    if (!("count" in result.data))
      return failure(
        "Não foi possível verificar a geração. Atualize a página.",
      );
    redirect(
      "/financeiro/contas-a-pagar?mes=" +
        encodeURIComponent(input.month) +
        "&tipo=" +
        (input.group ?? "gran-sul") +
        "&status=not_cancelled&geradas=" +
        result.data.count,
    );
  }
  if (action === "recurring_save" || action === "recurring_toggle") {
    const categoryId =
      action === "recurring_save"
        ? input.category_id
        : (await readFinanceRecurring()).find((model) => model.id === input.id)
            ?.category_id;
    const group = payableGroupForCategory(
      (await readFinanceOptions()).find((option) => option.id === categoryId)
        ?.name,
    );
    redirect(
      "/financeiro/contas-a-pagar?" +
        (input.month ? "mes=" + encodeURIComponent(input.month) + "&" : "") +
        "tipo=" +
        group +
        "&status=not_cancelled&salvo=" +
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
  if (action === "recurring_settle" || action.startsWith("payable_"))
    redirect(
      "/financeiro/contas-a-pagar?mes=" +
        saved.entry.due_on.slice(0, 7) +
        "&tipo=" +
        payableGroupForCategory(saved.entry.category_name) +
        "&status=" +
        (action === "payable_cancel" ? "cancelled" : "not_cancelled") +
        "&salvo=" +
        (action === "recurring_settle" || action === "payable_settle"
          ? "pagamento"
          : action.slice("payable_".length)),
    );
  redirect(
    financeEntryHref(
      saved.entry.direction,
      saved.entry.reference_month,
      saved.entry.id,
      action,
    ),
  );
}
