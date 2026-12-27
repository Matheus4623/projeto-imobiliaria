"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Field, FinanceSelect, Submit } from "@/features/finance/forms";
import { currencyField } from "@/features/finance/model";
import { saveLegalGuide } from "./actions";

type Option = { id: string; name: string };
export function LegalGuideForm({
  requestId,
  month,
  today,
  owners,
  tenants,
  guide,
}: {
  requestId: string;
  month: string;
  today: string;
  owners?: Option[];
  tenants?: Option[];
  guide?: { id: string; paidOn: string; pending: bigint };
}) {
  const mode = guide ? "refund" : "create";
  const [state, action, pending] = useActionState(
    saveLegalGuide.bind(null, mode),
    {},
  );
  const values = state.values ?? {};
  const date = month < today.slice(0, 7) ? month + "-01" : today;
  return (
    <form
      action={action}
      className="finance-form"
      key={state.attempts ?? 0}
      aria-busy={pending}
    >
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="month" value={month} />
      {guide && <input type="hidden" name="guide_id" value={guide.id} />}
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      <div className={guide ? "grid gap-3" : "finance-grid"}>
        <Field label={guide ? "Data do reembolso" : "Data"}>
          <Input
            type="date"
            name="occurred_on"
            required
            min={guide?.paidOn ?? "2000-01-01"}
            max={today}
            defaultValue={values.occurred_on ?? (guide ? today : date)}
          />
        </Field>
        {!guide && (
          <>
            <Field label="Proprietário">
              <FinanceSelect
                name="owner_id"
                required
                defaultValue={values.owner_id ?? ""}
              >
                <option value="">Selecione o proprietário</option>
                {owners?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </FinanceSelect>
            </Field>
            <Field label="Inquilino">
              <FinanceSelect
                name="tenant_id"
                required
                defaultValue={values.tenant_id ?? ""}
              >
                <option value="">Selecione o inquilino</option>
                {tenants?.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </FinanceSelect>
            </Field>
          </>
        )}
        <Field label={guide ? "Valor do reembolso (R$)" : "Valor (R$)"}>
          <Input
            name="amount"
            required
            inputMode="decimal"
            defaultValue={
              values.amount ?? (guide ? currencyField(guide.pending) : "")
            }
            placeholder="0,00"
            maxLength={24}
          />
        </Field>
        {!guide && (
          <>
            <Field label="Reembolso recebido (R$)">
              <Input
                name="refund"
                inputMode="decimal"
                defaultValue={values.refund ?? "0,00"}
                maxLength={24}
              />
            </Field>
            <Field label="Data do reembolso (se diferente)">
              <Input
                name="refund_on"
                type="date"
                max={today}
                min="2000-01-01"
                defaultValue={values.refund_on ?? ""}
              />
            </Field>
          </>
        )}
      </div>
      <div className="finance-form-actions">
        <Submit pending={pending}>
          {guide ? "Registrar reembolso" : "Registrar guia"}
        </Submit>
      </div>
    </form>
  );
}
