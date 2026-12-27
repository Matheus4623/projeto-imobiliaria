"use client";

import { useActionState, useRef, useState } from "react";
import { CheckCircle2, Clock3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import { currencyField } from "@/features/finance/model";
import { Field } from "@/features/finance/forms";
import { availableTransfer, payoutValue } from "./payout-values";
import { registerOwnerMonthlyPayout } from "./actions";
import type { OwnerMonthlyPayoutStatus } from "./data";

export function OwnerPayoutModal({
  status,
  context,
  today,
  operate,
}: {
  status: OwnerMonthlyPayoutStatus;
  context: Parameters<typeof registerOwnerMonthlyPayout>[0];
  today: string;
  operate: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(
    registerOwnerMonthlyPayout.bind(null, context),
    {},
  );
  const rentBalance =
    status.open_payout ||
    status.legacy_conflict ||
    status.leases === 0 ||
    status.suggested < 0n
      ? 0n
      : status.suggested;
  const combined = status.agreement_balance > 0n;
  const rentDefault = currencyField(rentBalance);
  const agreementDefault = currencyField(status.agreement_balance);
  const [rentText, setRentText] = useState(rentDefault);
  const [agreementText, setAgreementText] = useState(agreementDefault);
  const rent = payoutValue(rentText);
  const agreement = payoutValue(agreementText);
  const amount = rent === null || agreement === null ? null : rent + agreement;
  const invalid =
    amount === null ||
    amount <= 0n ||
    rent === null ||
    agreement === null ||
    rent > rentBalance ||
    agreement > status.agreement_balance;
  const minimumDate = [
    rent ? status.latest_received_on : null,
    agreement ? status.agreement_latest : null,
  ]
    .filter((day): day is string => !!day)
    .sort()
    .at(-1);
  const paid = status.paid_total > 0n;
  const completed =
    paid &&
    !combined &&
    status.suggested <= 0n &&
    status.pending === 0 &&
    !status.open_payout;
  const Icon = completed ? CheckCircle2 : Clock3;
  const reason = combined
    ? null
    : status.leases === 0
      ? "Nenhuma locação nesta competência."
      : status.open_payout
        ? "Regularize o repasse em aberto."
        : status.legacy_conflict
          ? "Existem repasses individuais nesta competência."
          : status.suggested <= 0n
            ? "Não há saldo a repassar."
            : null;
  return (
    <div className="grid gap-2">
      {(status.active || paid) && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-border px-3 py-2"
          style={{
            color: completed ? "var(--positive)" : "var(--warning)",
            backgroundColor: completed
              ? "var(--positive-soft)"
              : "var(--warning-soft)",
          }}
        >
          <Icon className="size-5 shrink-0" aria-hidden="true" />
          <div className="grid gap-0.5">
            <strong className="text-sm">
              {completed
                ? "Repasse efetuado"
                : status.open_payout
                  ? "Repasse pendente"
                  : "Repasses efetuados"}{" "}
              · {monthLabel(context.month)}
            </strong>
            <span className="text-xs">
              {money(status.paid_total)}
              {status.active && status.paid_total === status.active.amount
                ? " · " + dateLabel(status.active.date)
                : ""}
            </span>
          </div>
        </div>
      )}
      {operate && (!completed || status.suggested > 0n) && (
        <div className="grid gap-1">
          <Button
            disabled={reason !== null}
            onClick={() => {
              dialog.current?.querySelector("form")?.reset();
              setRentText(rentDefault);
              setAgreementText(agreementDefault);
              dialog.current?.showModal();
            }}
          >
            {paid ? "Lançar novo repasse" : "Lançar repasse"}
          </Button>
          {reason && <small className="text-muted-foreground">{reason}</small>}
          {status.pending > 0 && (
            <small className="text-muted-foreground">
              {status.pending}{" "}
              {status.pending === 1
                ? "aluguel em aberto"
                : "aluguéis em aberto"}
            </small>
          )}
        </div>
      )}
      <dialog
        ref={dialog}
        className="fixed inset-0 m-auto w-11/12 max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-card p-6 text-foreground shadow-xl backdrop:bg-black/60"
        aria-labelledby="owner-payout-title"
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id="owner-payout-title" className="text-lg font-semibold">
            {paid ? "Lançar novo repasse" : "Lançar repasse"}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Fechar"
            disabled={pending}
            onClick={() => dialog.current?.close()}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <dl className="mb-4 grid gap-2 rounded-lg border border-border p-3 text-sm">
          <div className="flex justify-between gap-3">
            <dt>Aluguel líquido sem IPTU</dt>
            <dd>{money(status.subtotal)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>IPTU destinado ao proprietário</dt>
            <dd>{money(status.iptu)}</dd>
          </div>
          {combined && (
            <>
              <div className="flex justify-between gap-3">
                <dt>Aluguel disponível com IPTU</dt>
                <dd>{money(rentBalance)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Acordos disponíveis</dt>
                <dd>{money(status.agreement_balance)}</dd>
              </div>
            </>
          )}
          {status.paid_total > 0n && (
            <div className="flex justify-between gap-3">
              <dt>Valor já repassado</dt>
              <dd>{money(status.paid_total)}</dd>
            </div>
          )}
          {status.iptu_already_paid > 0n && (
            <div className="text-muted-foreground">
              IPTU já repassado anteriormente {money(status.iptu_already_paid)}
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
            <dt>{combined ? "Saldo disponível" : "Valor a repassar"}</dt>
            <dd>
              {money(availableTransfer(rentBalance, status.agreement_balance))}
            </dd>
          </div>
        </dl>
        <form
          action={action}
          key={status.suggested.toString() + ":" + (state.attempts ?? 0)}
          className="finance-form"
          aria-busy={pending}
        >
          {state.error && (
            <p role="alert" className="finance-feedback finance-error">
              {state.error}
            </p>
          )}
          <Field label="Data do repasse">
            <Input
              name="paid_on"
              type="date"
              required
              min={minimumDate ?? "2000-01-01"}
              max={today}
              defaultValue={state.fields?.paid_on ?? today}
            />
          </Field>
          <div className={combined ? "grid gap-3 sm:grid-cols-2" : "grid"}>
            <Field label={combined ? "Aluguel (R$)" : "Valor repassado (R$)"}>
              <Input
                name="amount"
                required
                inputMode="decimal"
                maxLength={26}
                value={rentText}
                readOnly={rentBalance === 0n}
                onChange={(event) => setRentText(event.target.value)}
              />
            </Field>
            {combined && (
              <Field label="Acordos (R$)">
                <Input
                  name="agreement"
                  required
                  inputMode="decimal"
                  maxLength={26}
                  value={agreementText}
                  onChange={(event) => setAgreementText(event.target.value)}
                />
              </Field>
            )}
          </div>
          {combined && (
            <div
              className="grid gap-1 rounded-lg bg-muted p-3"
              aria-live="polite"
            >
              <div className="flex justify-between gap-2 font-semibold text-primary">
                <span>Total da transferência</span>
                <span>{amount === null ? "—" : money(amount)}</span>
              </div>
              {invalid ? (
                <p className="text-sm text-destructive">
                  Confira os valores e os saldos disponíveis. Use zero na parte
                  que ficará pendente.
                </p>
              ) : (
                rent !== null &&
                agreement !== null && (
                  <div className="text-sm text-muted-foreground">
                    Saldo após o repasse
                    <div className="flex justify-between">
                      <span>Aluguel</span>
                      <span>{money(rentBalance - rent)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Acordos</span>
                      <span>{money(status.agreement_balance - agreement)}</span>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={() => dialog.current?.close()}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending || invalid}>
              {pending ? "Confirmando…" : "Confirmar repasse"}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
