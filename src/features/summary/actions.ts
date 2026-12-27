"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/features/auth/workspace";
import { financeActions } from "@/features/finance/validation";
import { balanceCents, summaryPath } from "./model";

const amount = z
  .string()
  .max(40)
  .transform(balanceCents)
  .refine((v) => v !== null)
  .transform(String);
const balances = z.object({
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
  version: z.number().int().nonnegative(),
  previous: amount,
  banks: z.record(z.uuid(), amount),
  key: z.uuid(),
});

export async function saveBalances(input: unknown) {
  const { supabase, membership } = await requirePermission("operate");
  const parsed = balances.safeParse(input);
  if (!parsed.success)
    return { error: "Preencha todos os saldos em reais. Exemplo: 1.250,00." };
  const { month, key, ...values } = parsed.data;
  const { data, error } = await supabase.rpc("summary_balances_save", {
    p_org: membership.organization.id,
    p_key: key,
    p_data: { ...values, month: month + "-01" },
  });
  if (error)
    return {
      error:
        error.code === "GSI01"
          ? error.message
          : "Não foi possível salvar os saldos. Confira os valores e tente novamente.",
    };
  revalidatePath(summaryPath);
  return { version: z.number().int().positive().parse(data) };
}

export async function addBank(name: string) {
  const { supabase, membership } = await requirePermission("manage");
  const input = financeActions.option_save.safeParse({
    kind: "bank_account",
    name,
  });
  if (!input.success || /^não informada \(/i.test(input.data.name))
    return { error: "Informe um nome de banco válido com até 90 caracteres." };
  const { error } = await supabase.rpc("finance_write", {
    p_org: membership.organization.id,
    p_key: crypto.randomUUID(),
    p_action: "option_save",
    p_data: input.data,
  });
  if (error)
    return {
      error:
        error.code === "23505"
          ? "Esse banco já está cadastrado."
          : "Não foi possível cadastrar o banco.",
    };
  revalidatePath(summaryPath);
  return { error: null };
}
