"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Field, Submit } from "@/features/finance/forms";
import { receiveOwnerRent } from "./actions";

export function RentReceiptForm({
  context,
  tenant,
  today,
  amount,
  iptuAmount,
}: {
  context: Parameters<typeof receiveOwnerRent>[0];
  tenant: string;
  today: string;
  amount: string;
  iptuAmount?: string;
}) {
  const [state, action, pending] = useActionState(
    receiveOwnerRent.bind(null, context),
    {},
  );
  return (
    <form
      action={action}
      key={state.attempts ?? 0}
      aria-label={"Recebimento de " + tenant}
      className="finance-form"
      aria-busy={pending}
    >
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      <div className="finance-grid">
        <Field
          label={
            iptuAmount === undefined
              ? "Valor recebido (R$)"
              : "Aluguel recebido (R$)"
          }
        >
          <Input
            name="amount_cents"
            inputMode="decimal"
            required
            maxLength={24}
            defaultValue={state.fields?.amount_cents ?? amount}
          />
        </Field>
        {iptuAmount !== undefined && (
          <Field label="IPTU recebido (R$)">
            <Input
              name="iptu_cents"
              required
              inputMode="decimal"
              maxLength={24}
              defaultValue={state.fields?.iptu_cents ?? iptuAmount}
            />
          </Field>
        )}
        <Field label="Data da movimentação">
          <Input
            type="date"
            name="occurred_on"
            required
            min="2000-01-01"
            max={today}
            defaultValue={state.fields?.occurred_on ?? today}
          />
        </Field>
      </div>
      <Submit pending={pending}>Confirmar recebimento</Submit>
    </form>
  );
}
