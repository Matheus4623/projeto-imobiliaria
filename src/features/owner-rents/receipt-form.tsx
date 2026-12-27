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
  condoAmount,
}: {
  context: Parameters<typeof receiveOwnerRent>[0];
  tenant: string;
  today: string;
  amount: string;
  iptuAmount?: string;
  condoAmount?: string;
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
      <div className="grid grid-cols-1 gap-3 whitespace-normal">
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
        <Field label="Multa/Juros recebidos (R$)">
          <Input
            name="interest_cents"
            inputMode="decimal"
            maxLength={24}
            required
            defaultValue={state.fields?.interest_cents ?? "0,00"}
          />
        </Field>
        {condoAmount !== undefined && (
          <Field label="Condomínio recebido (R$)">
            <Input
              name="condo_cents"
              inputMode="decimal"
              maxLength={24}
              required
              defaultValue={state.fields?.condo_cents ?? condoAmount}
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
