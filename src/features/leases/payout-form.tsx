"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FinanceSelect } from "@/features/finance/forms";
import { money } from "@/features/dashboard/period";
import { parseCurrency } from "@/features/finance/validation";
import type { OwnerExpenseChoice } from "@/features/owner-expenses/data";
import { createPayout } from "./payout-action";

export function PayoutForm({
  sourceId,
  requestId,
  receivedOn,
  categories,
  expenses,
}: {
  sourceId: string;
  requestId: string;
  receivedOn: string;
  categories: { id: string; name: string }[];
  expenses: OwnerExpenseChoice[];
}) {
  const [state, action, pending] = useActionState(
    createPayout.bind(null, sourceId, requestId),
    {},
  );
  const defaultCategory =
    categories.find((item) => item.name === "Repasses aos proprietários")?.id ??
    "";
  const [grossValue, setGrossValue] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const gross = parseCurrency(grossValue);
  const deducted = Object.values(amounts).reduce(
    (sum, amount) => sum + BigInt(parseCurrency(amount) ?? "0"),
    0n,
  );
  const net = gross === null ? null : BigInt(gross) - deducted;
  return (
    <form className="finance-form" key={state.attempts ?? 0} action={action}>
      {state.error && <p role="alert">{state.error}</p>}
      <div className="finance-grid">
        <Field
          label={
            expenses.length
              ? "Valor do repasse antes dos descontos (R$)"
              : "Valor a repassar (R$)"
          }
        >
          <Input
            name="amount"
            required
            inputMode="decimal"
            maxLength={26}
            value={grossValue}
            onChange={(event) => setGrossValue(event.target.value)}
          />
        </Field>
        <Field label="Vencimento do repasse">
          <Input
            name="due"
            required
            type="date"
            min={receivedOn}
            max="2099-12-31"
            defaultValue={state.values?.due}
          />
        </Field>
        <Field label="Categoria da saída">
          <FinanceSelect
            name="category"
            required
            defaultValue={state.values?.category ?? defaultCategory}
          >
            <option value="">Selecione</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </FinanceSelect>
        </Field>
      </div>
      {expenses.length > 0 && (
        <fieldset className="finance-grid">
          <legend className="mb-2 text-sm font-semibold">
            Despesas do proprietário a descontar
          </legend>
          {expenses.map((expense) => (
            <Field
              key={expense.id}
              label={
                expense.description + " · disponível " + money(expense.amount)
              }
            >
              <Input
                name={"expense-" + expense.id}
                inputMode="decimal"
                maxLength={26}
                placeholder="0,00"
                value={amounts[expense.id] ?? ""}
                onChange={(event) =>
                  setAmounts({ ...amounts, [expense.id]: event.target.value })
                }
              />
            </Field>
          ))}
        </fieldset>
      )}
      {expenses.length > 0 && net !== null && (
        <p className="text-sm" aria-live="polite">
          {net < 0n ? (
            "Os descontos ultrapassam o repasse."
          ) : (
            <>
              Descontos {money(deducted)} ·{" "}
              <strong>Repasse líquido {money(net)}</strong>
            </>
          )}
        </p>
      )}
      <div className="finance-form-actions">
        <Button type="submit" disabled={pending || (net !== null && net < 0n)}>
          {pending ? "Registrando…" : "Criar previsão de repasse"}
        </Button>
      </div>
    </form>
  );
}
