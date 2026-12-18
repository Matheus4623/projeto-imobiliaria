"use client";

import { useActionState } from "react";
import { Field, FinanceSelect, Submit } from "@/features/finance/forms";
import { allocateRentExpense } from "./actions";

export function ExpenseAllocationForm({
  context,
  choices,
  current,
}: {
  context: Parameters<typeof allocateRentExpense>[0];
  choices: { lease_id: string; tenant: string; lease: string }[];
  current: string | null;
}) {
  const [state, action, pending] = useActionState(
    allocateRentExpense.bind(null, context),
    {},
  );
  return (
    <form
      action={action}
      key={state.attempts ?? 0}
      className="finance-form"
      aria-busy={pending}
    >
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      <Field label="Inquilino da despesa">
        <FinanceSelect
          name="lease"
          required
          defaultValue={state.fields?.lease ?? current ?? ""}
        >
          <option value="">Selecione o inquilino</option>
          {choices.map((choice) => (
            <option key={choice.lease_id} value={choice.lease_id}>
              {choice.tenant} · {choice.lease}
            </option>
          ))}
        </FinanceSelect>
      </Field>
      <Submit pending={pending} variant="outline">
        Salvar atribuição
      </Submit>
    </form>
  );
}
