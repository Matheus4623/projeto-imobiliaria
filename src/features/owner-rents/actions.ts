"use server";

import { payoutValue } from "./payout-values";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import {
  financeActions,
  parseCurrency,
  type FinanceFormState,
} from "@/features/finance/validation";

const receiptFields = financeActions.settle.omit({
  id: true,
  bank_account_id: true,
  payment_method_id: true,
});
const partAmount = z.union([
  z
    .string()
    .trim()
    .regex(/^0+(,0{1,2})?$/)
    .transform(() => "0"),
  receiptFields.shape.amount_cents,
]);
const boletoFields = receiptFields
  .extend({
    amount_cents: partAmount,
    iptu_cents: partAmount,
    interest_cents: partAmount,
    condo_cents: partAmount,
  })
  .refine(
    (value) =>
      [
        value.amount_cents,
        value.iptu_cents,
        value.interest_cents,
        value.condo_cents,
      ].some((amount) => amount !== "0"),
    "Informe um valor recebido maior que zero.",
  );

export async function receiveOwnerRent(
  context: {
    owner: string;
    lease: string;
    month: string;
    page: number;
    version: number;
    request: string;
    iptu?: { version: number; expected: string };
  },
  previous: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  const { supabase, membership } = await requirePermission("operate");
  const schema = boletoFields;
  const fields = Object.fromEntries(
    Object.keys(schema.shape).map((key) => [
      key,
      String(form.get(key) ?? (key.endsWith("_cents") ? "0" : "")).slice(0, 80),
    ]),
  );
  const failure = (error: string) => ({
    error,
    fields,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const parsed = schema.safeParse(fields);
  if (!parsed.success) return failure(parsed.error.issues[0].message);

  const { data, error } = await supabase.rpc("owner_rent_receive_statement", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_lease: context.lease,
    p_month: context.month + "-01",
    p_key: context.request,
    p_data: {
      ...parsed.data,
      version: context.version,
      ...(context.iptu
        ? {
            iptu_version: context.iptu.version,
            iptu_expected: context.iptu.expected,
          }
        : {}),
    },
  });
  const result = z.uuid();
  if (error || !result.safeParse(data).success) {
    return failure(
      error && ["22023", "GSI01", "GSI02", "P0002"].includes(error.code)
        ? error.message
        : "Não foi possível confirmar o recebimento. Tente novamente.",
    );
  }

  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/financeiro/alugueis-antecipados");
  revalidatePath("/dashboard");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        recebido: "1",
      }),
  );
}

export async function allocateRentExpense(
  context: {
    owner: string;
    month: string;
    page: number;
    expensePage: number;
    expense: string;
  },
  previous: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  const { supabase, membership } = await requirePermission("operate");
  const fields = { lease: String(form.get("lease") ?? "").slice(0, 40) };
  const failure = (error: string) => ({
    error,
    fields,
    attempts: (previous.attempts ?? 0) + 1,
  });
  if (!z.uuid().safeParse(fields.lease).success)
    return failure("Selecione um inquilino.");
  const { error } = await supabase.rpc("owner_rent_allocate_expense", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_month: context.month + "-01",
    p_expense: context.expense,
    p_lease: fields.lease,
  });
  if (error)
    return failure(
      ["22023", "P0002"].includes(error.code)
        ? error.message
        : "Não foi possível atribuir a despesa. Tente novamente.",
    );
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        despesas: String(context.expensePage),
        atribuida: "1",
      }),
  );
}

const expenseItem = z.object({
  request_id: z.uuid(),
  description: z.string().trim().min(1).max(200),
  amount: z.string().max(26),
});
const expenseItems = z.array(expenseItem).min(1).max(20);

export async function addRentExpenses(
  context: {
    owner: string;
    lease: string;
    month: string;
    page: number;
    expensePage: number;
  },
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const { supabase, membership } = await requirePermission("operate");
  const descriptions = form.getAll("description");
  const amounts = form.getAll("amount");
  const input = form
    .getAll("request_id")
    .slice(0, 21)
    .map((request, index) => ({
      request_id: request,
      description: descriptions[index],
      amount: amounts[index],
    }));
  const parsed = expenseItems.safeParse(input);
  if (!parsed.success) {
    const index = parsed.error.issues[0].path[0];
    return {
      error:
        typeof index === "number"
          ? "Confira a descrição e o valor da despesa " + (index + 1) + "."
          : "Informe de 1 a 20 despesas por envio.",
    };
  }
  const items = parsed.data.map(({ amount, ...item }) => ({
    ...item,
    expected_cents: parseCurrency(amount),
  }));
  const invalid = items.findIndex((item) => item.expected_cents === null);
  if (invalid !== -1)
    return {
      error:
        "Informe um valor maior que zero na despesa " + (invalid + 1) + ".",
    };

  const { data, error } = await supabase.rpc("owner_rent_add_expenses", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_lease: context.lease,
    p_month: context.month + "-01",
    p_data: items,
  });
  if (
    error ||
    !z.array(z.uuid()).length(items.length).safeParse(data).success
  ) {
    return {
      error:
        error && ["22023", "GSI02", "P0002"].includes(error.code)
          ? error.message
          : "Não foi possível salvar as despesas. Tente novamente.",
    };
  }
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/dashboard");
  revalidatePath("/financeiro/[area]", "page");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        despesas: String(context.expensePage),
        cadastradas: String(items.length),
      }),
  );
}

export type RentExpenseContext = {
  owner: string;
  month: string;
  page: number;
  expensePage: number;
  expense: string;
  history?: { page: number; property: string | null; search: string };
};

export async function removeRentExpense(
  context: RentExpenseContext,
): Promise<{ error?: string }> {
  const { supabase, membership } = await requirePermission("operate");
  const { data, error } = await supabase.rpc("owner_rent_remove_expense", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_month: context.month + "-01",
    p_expense: context.expense,
  });
  if (error || !z.uuid().safeParse(data).success) {
    return {
      error:
        error && ["22023", "P0002"].includes(error.code)
          ? error.message
          : "Não foi possível excluir a despesa. Tente novamente.",
    };
  }
  refreshExpensePage(context, "excluida");
}

function refreshExpensePage(
  context: RentExpenseContext,
  outcome: "excluida" | "editada",
): never {
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/dashboard");
  revalidatePath("/financeiro/repasses");
  const params = new URLSearchParams({
    mes: context.month,
    pagina: String(context.page),
    despesas: String(context.expensePage),
    [outcome]: "1",
  });
  if (context.history) {
    params.set("historico", "1");
    params.set("paginaHistorico", String(context.history.page));
    params.set("buscaDespesa", context.history.search);
    if (context.history.property)
      params.set("imovel", context.history.property);
  }
  redirect(
    path + "?" + params + (context.history ? "#despesas-da-competencia" : ""),
  );
}

export async function editRentExpense(
  context: RentExpenseContext & {
    previousDescription: string;
    previousExpected: string;
    previousPaid: string;
  },
  _previous: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const { supabase, membership } = await requirePermission("operate");
  const description = String(form.get("description") ?? "").trim();
  const amount = parseCurrency(String(form.get("amount") ?? "").slice(0, 26));
  if (!description || description.length > 200 || !amount) {
    return { error: "Informe uma descrição e um valor maior que zero." };
  }
  const { data, error } = await supabase.rpc("owner_rent_edit_expense", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_month: context.month + "-01",
    p_expense: context.expense,
    p_data: {
      description,
      expected_cents: amount,
      previous_description: context.previousDescription,
      previous_expected: context.previousExpected,
      previous_paid: context.previousPaid,
    },
  });
  if (error || !z.uuid().safeParse(data).success) {
    return {
      error:
        error && ["22023", "P0002", "GSI01"].includes(error.code)
          ? error.message
          : "Não foi possível editar a despesa. Tente novamente.",
    };
  }
  refreshExpensePage(context, "editada");
}

export async function resetOwnerRentReceipt(context: {
  owner: string;
  lease: string;
  month: string;
  page: number;
  version: number;
  iptuVersion: number;
}): Promise<{ error?: string }> {
  const { supabase, membership } = await requirePermission("operate");
  const { data, error } = await supabase.rpc("owner_rent_reset_receipt", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_lease: context.lease,
    p_month: context.month + "-01",
    p_version: context.version,
    p_iptu_version: context.iptuVersion,
  });
  if (error || !z.uuid().safeParse(data).success) {
    return {
      error:
        error && ["22023", "P0002", "GSI01"].includes(error.code)
          ? error.message
          : "Não foi possível retornar o aluguel a pendente. Tente novamente.",
    };
  }
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/financeiro/alugueis-antecipados");
  revalidatePath("/financeiro/repasses");
  revalidatePath("/dashboard");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        pendente: "1",
      }),
  );
}

export async function registerOwnerMonthlyPayout(
  context: {
    owner: string;
    month: string;
    page: number;
    expensePage: number;
    request: string;
    subtotal: string;
    agreementBalance: string;
    iptu: string;
  },
  previous: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  const { supabase, membership } = await requirePermission("operate");
  const fields = {
    agreement: String(form.get("agreement") ?? "0").slice(0, 40),
    paid_on: String(form.get("paid_on") ?? "").slice(0, 10),
    amount: String(form.get("amount") ?? "").slice(0, 40),
  };
  const fail = (error: string) => ({
    error,
    fields,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const amount = payoutValue(fields.amount);
  const agreement = payoutValue(fields.agreement);
  if (agreement !== null && agreement > BigInt(context.agreementBalance))
    return fail("O valor dos acordos excede o saldo disponível.");
  if (
    amount === null ||
    agreement === null ||
    amount + agreement <= 0n ||
    !z.iso.date().safeParse(fields.paid_on).success
  )
    return fail("Informe a data e o valor efetivamente repassado.");
  const { data, error } = await supabase.rpc("owner_monthly_payout_register", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_month: context.month + "-01",
    p_key: context.request,
    p_data: {
      paid_on: fields.paid_on,
      amount_cents: amount.toString(),
      agreement_cents: agreement.toString(),
      agreement_balance: context.agreementBalance,
      subtotal: context.subtotal,
      iptu: context.iptu,
    },
  });
  if (error || !z.uuid().safeParse(data).success) {
    return fail(
      error && ["22023", "GSI01", "GSI02", "P0002"].includes(error.code)
        ? error.message
        : "Não foi possível registrar o repasse. Tente novamente.",
    );
  }
  revalidatePath("/financeiro/acordos");
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/repasses");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/dashboard");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        despesas: String(context.expensePage),
        repasse: "1",
      }),
  );
}

export async function writeOwnerDiscount(
  context: {
    owner: string;
    month: string;
    page: number;
    expensePage: number;
    request: string;
    id?: string;
    version?: number;
    remove?: boolean;
  },
  previous: FinanceFormState,
  form: FormData,
): Promise<FinanceFormState> {
  const { supabase, membership } = await requirePermission("operate");
  const fields = {
    description: String(form.get("description") ?? "")
      .trim()
      .slice(0, 201),
    amount: String(form.get("amount") ?? "").slice(0, 26),
  };
  const amount = parseCurrency(fields.amount);
  const fail = (error: string) => ({
    error,
    fields,
    attempts: (previous.attempts ?? 0) + 1,
  });
  if (
    !context.remove &&
    (!fields.description || fields.description.length > 200 || !amount)
  )
    return fail("Informe a descrição e o valor do adiantamento.");
  const { error } = await supabase.rpc("owner_monthly_discount_write", {
    p_org: membership.organization.id,
    p_owner: context.owner,
    p_month: context.month + "-01",
    p_key: context.request,
    p_data: {
      id: context.id,
      version: context.version ?? 0,
      remove: context.remove ?? false,
      description: fields.description,
      amount_cents: amount ?? null,
    },
  });
  if (error)
    return fail(
      ["22023", "P0002", "GSI01", "GSI02"].includes(error.code ?? "")
        ? error.message.replace(/\bdesconto\b/gi, "adiantamento")
        : "Não foi possível salvar o adiantamento.",
    );
  const path = "/financeiro/alugueis/" + context.owner;
  revalidatePath(path);
  revalidatePath("/financeiro/repasses");
  redirect(
    path +
      "?" +
      new URLSearchParams({
        mes: context.month,
        pagina: String(context.page),
        despesas: String(context.expensePage),
      }),
  );
}
