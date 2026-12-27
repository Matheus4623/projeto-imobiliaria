"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { dateLabel, monthLabel } from "@/features/dashboard/period";
import {
  agreementPath,
  money,
  moneyInput,
  type AgreementsData,
  type AgreementRow,
} from "./model";
import { saveAgreement } from "./actions";

type Modal =
  | { kind: "create" }
  | { kind: "receive"; row: AgreementRow }
  | { kind: "payout"; row: AgreementsData["payouts"][number] };
const columns = [
  "paid",
  "honorarium",
  "discount",
  "expenses",
  "subtotal",
  "administration",
  "payout",
] as const;
export function AgreementsScreen({
  data,
  month,
  search,
  today,
  canOperate,
}: {
  data: AgreementsData;
  month: string;
  search: string;
  today: string;
  canOperate: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [modal, setModal] = useState<Modal | null>(null);
  const [request, setRequest] = useState("");
  const [lease, setLease] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [values, setValues] = useState({
    amount: "",
    honorarium: "0,00",
    discount: "0,00",
    expenses: "0,00",
  });
  const totals = columns.map((column) =>
    data.rows
      .filter((row) => row.paid_on?.slice(0, 7) === month)
      .reduce((sum, row) => sum + row[column], 0),
  );
  const current = modal?.kind === "receive" ? modal.row : undefined;
  const selected = data.leases.find((item) => item.id === lease);
  function open(next: Modal) {
    setModal(next);
    setRequest(crypto.randomUUID());
    setError("");
    setLease("");
    setValues({
      amount:
        next.kind === "receive" ? moneyInput(next.row.installment_cents) : "",
      honorarium: "0,00",
      discount: "0,00",
      expenses: "0,00",
    });
    dialog.current?.showModal();
  }
  async function submit(form: FormData) {
    if (!modal || busy) return;
    setBusy(true);
    setError("");
    try {
      const outcome = await saveAgreement(modal.kind, form);
      if (outcome.error) {
        setError(outcome.error);
        return;
      }
      dialog.current?.close();
      router.refresh();
    } catch {
      setError("Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  const fromText = (value: string) =>
    Math.round(Number(value.replaceAll(".", "").replace(",", ".")) * 100) || 0;
  const previewSubtotal =
    fromText(values.amount) -
    fromText(values.honorarium) -
    fromText(values.discount) -
    fromText(values.expenses);
  const previewFee = Math.round(
    (Math.max(0, previewSubtotal) * (current?.fee_bps ?? 0)) / 10000,
  );
  return (
    <div className="grid gap-5">
      <header className="page-heading finance-heading !mb-0">
        <div>
          <h1>Acordos</h1>
          <p>
            Acompanhe as parcelas recebidas e os repasses aos proprietários.
          </p>
        </div>
        {canOperate && (
          <Button onClick={() => open({ kind: "create" })}>
            <Plus />
            Novo acordo
          </Button>
        )}
      </header>
      <form
        action={agreementPath}
        className="flex flex-wrap items-end gap-3"
        aria-label="Filtrar acordos"
      >
        <RentMonthPicker key={month} month={month} />
        <div className="finance-field min-w-56 flex-1">
          <label htmlFor="agreement-search">
            Buscar proprietário ou inquilino
          </label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              id="agreement-search"
              name="busca"
              defaultValue={search}
              placeholder="Proprietário ou inquilino"
              maxLength={120}
            />
          </div>
        </div>
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </form>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["Recebido no mês", totals[0]],
          ["Taxa ADM", totals[5]],
          [
            "A repassar",
            data.payouts.reduce((sum, row) => sum + row.amount, 0),
          ],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-card p-4"
          >
            <div className="border-l-4 border-primary pl-3">
              <p className="text-sm text-muted-foreground">{label}</p>
              <strong className="mt-1 block text-2xl">
                {money(Number(value))}
              </strong>
            </div>
          </div>
        ))}
      </div>
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-lg font-semibold">Parcelas dos acordos</h2>
        <div
          className="finance-table-wrap"
          role="region"
          aria-label="Parcelas dos acordos"
          tabIndex={0}
        >
          <table className="finance-table text-xs whitespace-nowrap">
            <thead>
              <tr>
                {[
                  "Vencimento",
                  "Proprietário",
                  "Inquilino",
                  "Parcela",
                  "Situação",
                  "Valor pago",
                  "Honorário",
                  "Serasa/Desc.",
                  "Despesas",
                  "Subtotal",
                  "Taxa ADM",
                  "Repasse",
                ].map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={12}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Nenhuma parcela nesta competência.{" "}
                    {canOperate && "Cadastre um novo acordo para começar."}
                  </td>
                </tr>
              ) : (
                data.rows.map((row) => {
                  const status = row.paid_on
                    ? "paid"
                    : row.due_on < today
                      ? "overdue"
                      : "pending";
                  return (
                    <tr key={row.id}>
                      <td>{dateLabel(row.due_on)}</td>
                      <td>{row.owner}</td>
                      <td>
                        <strong>{row.tenant}</strong>
                        <small className="block text-muted-foreground">
                          {row.property}
                        </small>
                      </td>
                      <td>
                        {row.number}/{row.installment_count}
                        <small className="block text-muted-foreground">
                          {money(row.installment_cents)}
                        </small>
                      </td>
                      <td>
                        {canOperate && !row.paid_on ? (
                          <button
                            type="button"
                            className={
                              "finance-status finance-status-" +
                              status +
                              " cursor-pointer"
                            }
                            onClick={() => open({ kind: "receive", row })}
                            title="Lançar recebimento"
                          >
                            <i />
                            {status === "overdue" ? "Vencido" : "Pendente"}
                          </button>
                        ) : (
                          <span
                            className={
                              "finance-status finance-status-" + status
                            }
                          >
                            <i />
                            {status === "paid"
                              ? "Pago"
                              : status === "overdue"
                                ? "Vencido"
                                : "Pendente"}
                          </span>
                        )}
                        {row.paid_on && (
                          <small className="block text-muted-foreground">
                            {dateLabel(row.paid_on)}
                          </small>
                        )}
                      </td>
                      {columns.map((column) => (
                        <td key={column} className="text-right tabular-nums">
                          {column === "administration" && (
                            <small className="block text-muted-foreground">
                              {row.fee_bps / 100}%
                            </small>
                          )}
                          <span
                            className={
                              column === "payout" ? "font-semibold" : ""
                            }
                          >
                            {money(row[column])}
                          </span>
                          {column === "payout" &&
                            !!row.transferred &&
                            !row.payout_id && (
                              <small className="block text-muted-foreground">
                                Saldo {money(row.payout - row.transferred)}
                              </small>
                            )}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row" colSpan={5}>
                  Total recebido no mês
                </th>
                {totals.map((value, index) => (
                  <td className="text-right tabular-nums" key={columns[index]}>
                    {money(value)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        {canOperate && (
          <p className="mt-3 text-xs text-muted-foreground">
            Clique no status de uma parcela pendente ou vencida para lançar o
            recebimento.
          </p>
        )}
      </section>
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-lg font-semibold">Repasses dos acordos</h2>
        {data.payouts.length === 0 && data.history.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhum repasse nesta competência.
          </p>
        )}
        <div className="grid gap-2">
          {data.payouts.map((row) => (
            <div
              key={row.owner_id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
            >
              <strong>
                {row.owner} · {monthLabel(month)}
              </strong>
              <strong className="ml-auto">{money(row.amount)}</strong>
              <span className="finance-status finance-status-pending">
                <i />
                Pendente
              </span>
              {canOperate && (
                <Button onClick={() => open({ kind: "payout", row })}>
                  Lançar repasse
                </Button>
              )}
            </div>
          ))}
          {data.history.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
            >
              <strong>
                {row.owner} · {monthLabel(month)}
              </strong>
              <strong className="ml-auto">{money(row.amount)}</strong>
              <span className="finance-status finance-status-paid">
                <i />
                Repassado · {dateLabel(row.paid_on)}
              </span>
            </div>
          ))}
        </div>
      </section>
      <p className="text-sm text-muted-foreground">
        Taxa de administração vinculada ao imóvel.
      </p>
      <dialog
        ref={dialog}
        className="m-auto max-h-[90vh] w-[min(94vw,34rem)] overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground backdrop:bg-black/60"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            {modal?.kind === "create"
              ? "Novo acordo"
              : modal?.kind === "receive"
                ? "Lançar recebimento"
                : "Lançar repasse"}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Fechar"
            disabled={busy}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </Button>
        </div>
        {modal && (
          <form key={request} action={submit} className="grid gap-4">
            <input type="hidden" name="request_id" value={request} />
            {modal.kind === "create" && (
              <>
                <label className="grid gap-1 text-sm">
                  Imóvel, proprietário e inquilino
                  <select
                    name="lease"
                    required
                    value={lease}
                    onChange={(event) => setLease(event.target.value)}
                    className="h-10 rounded-md border border-input bg-card px-2"
                  >
                    <option value="">Selecione o vínculo</option>
                    {data.leases.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.owner} · {item.tenant} · {item.property}
                      </option>
                    ))}
                  </select>
                </label>
                {selected && (
                  <p className="text-sm text-muted-foreground">
                    Taxa ADM do imóvel: {selected.fee_bps / 100}%
                  </p>
                )}
                <label className="grid gap-1 text-sm">
                  Quantidade de parcelas
                  <Input
                    name="count"
                    type="number"
                    min={1}
                    max={120}
                    defaultValue={1}
                    required
                  />
                </label>
                <label className="grid gap-1 text-sm">
                  Valor de cada parcela (R$)
                  <Input
                    name="amount"
                    inputMode="decimal"
                    placeholder="0,00"
                    required
                  />
                </label>
                <div className="grid gap-1 text-sm">
                  <label htmlFor="first-due-calendar">
                    Primeiro vencimento
                  </label>
                  <Input
                    id="first-due-calendar"
                    name="first_due"
                    type="date"
                    defaultValue={today}
                    required
                  />
                </div>
              </>
            )}
            {modal.kind === "receive" && (
              <>
                <p className="text-sm text-muted-foreground">
                  {modal.row.tenant} · Parcela {modal.row.number}/
                  {modal.row.installment_count}
                </p>
                <input type="hidden" name="id" value={modal.row.id} />
                {(
                  [
                    ["amount", "Valor pago"],
                    ["honorarium", "Honorário"],
                    ["discount", "Serasa/Desconto"],
                    ["expenses", "Despesas"],
                  ] as const
                ).map(([field, label]) => (
                  <label key={field} className="grid gap-1 text-sm">
                    {label} (R$)
                    <Input
                      name={field}
                      inputMode="decimal"
                      value={values[field]}
                      onChange={(event) =>
                        setValues((previous) => ({
                          ...previous,
                          [field]: event.target.value,
                        }))
                      }
                      required
                    />
                  </label>
                ))}
                <div className="grid gap-1 text-sm">
                  <label htmlFor="receipt-date-calendar">
                    Data do recebimento
                  </label>
                  <Input
                    id="receipt-date-calendar"
                    name="date"
                    type="date"
                    defaultValue={today}
                    max={today}
                    required
                  />
                </div>
                <div className="grid gap-1 rounded-lg border border-border p-3 text-sm">
                  <p>Subtotal: {money(previewSubtotal)}</p>
                  <p>
                    Taxa ADM ({modal.row.fee_bps / 100}%): {money(previewFee)}
                  </p>
                  <strong>
                    Repasse: {money(previewSubtotal - previewFee)}
                  </strong>
                </div>
              </>
            )}
            {modal.kind === "payout" && (
              <>
                <p>
                  {modal.row.owner} · {monthLabel(month)}
                </p>
                <input type="hidden" name="owner" value={modal.row.owner_id} />
                <input type="hidden" name="month" value={month + "-01"} />
                <label className="grid gap-1 text-sm">
                  Valor do repasse (R$)
                  <Input
                    name="amount"
                    value={moneyInput(modal.row.amount)}
                    readOnly
                  />
                </label>
                <div className="grid gap-1 text-sm">
                  <label htmlFor="payout-date-calendar">Data do repasse</label>
                  <Input
                    id="payout-date-calendar"
                    name="date"
                    type="date"
                    defaultValue={today}
                    min={modal.row.latest}
                    max={today}
                    required
                  />
                </div>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            <Button
              type="submit"
              disabled={busy || (modal.kind === "create" && !lease)}
            >
              {busy
                ? "Salvando..."
                : modal.kind === "create"
                  ? "Gerar parcelas"
                  : modal.kind === "receive"
                    ? "Confirmar recebimento"
                    : "Confirmar repasse"}
            </Button>
          </form>
        )}
      </dialog>
    </div>
  );
}
