"use client";

import { useActionState, useRef } from "react";
import { CheckCircle2, Clock3, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import { currencyField } from "@/features/finance/model";
import { Field, Submit } from "@/features/finance/forms";
import { registerOwnerMonthlyPayout } from "./actions";
import type { OwnerMonthlyPayoutStatus } from "./data";

export function OwnerPayoutModal({
  status,
  context,
  today,
}: {
  status: OwnerMonthlyPayoutStatus;
  context: Parameters<typeof registerOwnerMonthlyPayout>[0];
  today: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(
    registerOwnerMonthlyPayout.bind(null, context),
    {},
  );
  if (status.active) {
    const paid =
      status.active.status === "completed" &&
      status.active.settled === status.active.amount;
    const Icon = paid ? CheckCircle2 : Clock3;
    return (
      <div
        role="status"
        className="flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2"
        style={{
          color: paid ? "var(--positive)" : "var(--warning)",
          backgroundColor: paid
            ? "var(--positive-soft)"
            : "var(--warning-soft)",
        }}
      >
        <Icon className="size-5 shrink-0" aria-hidden="true" />
        <div className="grid gap-0.5">
          <strong className="text-sm leading-tight">
            {paid ? "Repasse efetuado" : "Repasse pendente"} ·{" "}
            {monthLabel(context.month)}
          </strong>
          <span className="text-xs leading-tight">
            {paid
              ? money(status.active.settled) +
                " · " +
                dateLabel(status.active.date)
              : money(status.active.settled) +
                " de " +
                money(status.active.amount) +
                " repassados"}
          </span>
        </div>
      </div>
    );
  }
  const reason =
    status.leases === 0
      ? "Nenhuma locação nesta competência."
      : status.pending > 0
        ? "Aguardando " +
          status.pending +
          (status.pending === 1 ? " aluguel." : " aluguéis.")
        : status.legacy_conflict
          ? "Existem repasses individuais nesta competência."
          : null;
  return (
    <div className="grid gap-1">
      <Button
        disabled={reason !== null}
        onClick={() => {
          dialog.current?.querySelector("form")?.reset();
          dialog.current?.showModal();
        }}
      >
        Lançar repasse
      </Button>
      {reason && <small className="text-muted-foreground">{reason}</small>}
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
            Lançar repasse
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
            <dt>Subtotal dos aluguéis</dt>
            <dd>{money(status.subtotal)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>IPTU destinado ao proprietário</dt>
            <dd>{money(status.iptu)}</dd>
          </div>
          {status.iptu_already_paid > 0n && (
            <div className="text-muted-foreground">
              IPTU já repassado anteriormente {money(status.iptu_already_paid)}
            </div>
          )}
          <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
            <dt>Total sugerido</dt>
            <dd>{money(status.suggested)}</dd>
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
              min={status.latest_received_on ?? "2000-01-01"}
              max={today}
              defaultValue={state.fields?.paid_on ?? today}
            />
          </Field>
          <Field label="Valor repassado (R$)">
            <Input
              name="amount"
              required
              inputMode="decimal"
              maxLength={26}
              defaultValue={
                state.fields?.amount ??
                currencyField(status.suggested > 0n ? status.suggested : 0n)
              }
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              type="button"
              disabled={pending}
              onClick={() => dialog.current?.close()}
            >
              Cancelar
            </Button>
            <Submit pending={pending}>Confirmar repasse</Submit>
          </div>
        </form>
      </dialog>
    </div>
  );
}
