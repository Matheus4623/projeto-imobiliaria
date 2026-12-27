"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Printer, Trash2, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseCurrency } from "@/features/finance/validation";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";

import {
  money,
  moneyInput,
  brokersPath,
  brokerStatementRows,
  availableBrokerDeductions,
  brokerReportHref,
  type BrokerDetail,
} from "./model";
import { saveBroker } from "./actions";
type Mode =
  | { kind: "item"; item?: BrokerDetail["items"][number] }
  | { kind: "delete"; item: BrokerDetail["items"][number] }
  | { kind: "pay" };
export function BrokerScreen({
  data,
  month,
  today,
  canOperate,
}: {
  data: BrokerDetail;
  month: string;
  today: string;
  canOperate: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [mode, setMode] = useState<Mode>({ kind: "item" });
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"all" | "pending" | "paid">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [closing, setClosing] = useState("");
  const [percentage, setPercentage] = useState("50,00");
  const calculatedCommission = Math.round(
    (Number(parseCurrency(closing) ?? 0) *
      Number(parseCurrency(percentage) ?? 0)) /
      10000,
  );
  const rows = brokerStatementRows(data);
  const pending = rows.filter((row) => row.status === "pending");
  const allSelected =
    pending.length > 0 && pending.every((row) => selected.includes(row.id));
  const visible = rows.filter((row) => tab === "all" || row.status === tab);
  const selectedTotal = pending
    .filter((row) => selected.includes(row.id))
    .reduce((sum, row) => sum + row.remaining, 0);
  const selectedPayment = Math.max(
    0,
    selectedTotal - availableBrokerDeductions(data),
  );

  const path = brokersPath + "/" + data.id;
  function open(next: Mode) {
    setMode(next);
    setSelected([]);
    if (next.kind === "item") {
      setClosing(
        next.item?.closing_amount ? moneyInput(next.item.closing_amount) : "",
      );
      setPercentage(moneyInput(next.item?.commission_bps ?? 5000));
    }
    setRequest(crypto.randomUUID());
    setError("");
    dialog.current?.showModal();
  }
  async function submit(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveBroker(mode.kind, form);
      if (result.error) {
        setError(result.error);
        return;
      }
      dialog.current?.close();
      if (mode.kind === "pay") setTab("all");
      router.refresh();
    } catch {
      setError("Não foi possível salvar. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-5">
      <div>
        <Link
          href={brokersPath + "?mes=" + month}
          className="text-sm text-muted-foreground underline"
        >
          Corretagens
        </Link>
        <header className="page-heading finance-heading !mb-0 mt-2">
          <div>
            <h1>Corretagem · {data.name}</h1>
            <p>Comissões e pagamentos do corretor.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              className={buttonVariants({ variant: "outline" })}
              href={brokerReportHref(data.id, month)}
              target="_blank"
              rel="noopener"
            >
              <Printer aria-hidden />
              Imprimir histórico
            </a>
            {canOperate && (
              <Button
                onClick={() => open({ kind: "pay" })}
                disabled={pending.length === 0 || month > today.slice(0, 7)}
              >
                Lançar pagamento
              </Button>
            )}
          </div>
        </header>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form action={path}>
          <RentMonthPicker key={month} month={month} />
        </form>
        <div
          role="group"
          aria-label="Filtrar pagamentos"
          className="flex flex-wrap gap-2"
        >
          {(
            [
              ["all", "Todos"],
              ["pending", "Pendentes"],
              ["paid", "Pagos"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              variant={tab === key ? "default" : "outline"}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            À receber{" "}
            <strong className="ml-2 text-lg text-primary">
              {money(data.totals.balance)}
            </strong>
          </div>
          {canOperate && (
            <Button variant="outline" onClick={() => open({ kind: "item" })}>
              <Plus />
              Adicionar lançamento
            </Button>
          )}
        </div>
        <h2 className="mb-3 text-lg font-semibold">Corretagem {data.name}</h2>
        <div
          className="finance-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Lançamentos de corretagem"
        >
          <table className="finance-table">
            <thead>
              <tr>
                <th scope="col">Descrição</th>
                <th scope="col">Valor</th>
                <th scope="col">À receber</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Nenhum lançamento nesta competência.
                  </td>
                </tr>
              ) : (
                visible.map((row) => {
                  const item = data.items.find((item) => item.id === row.id);
                  const editable =
                    !!item &&
                    item.amount === 0 &&
                    canOperate &&
                    !data.allocations.some(
                      (allocation) => allocation.source_id === row.id,
                    );
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className="flex items-center justify-between gap-2">
                          <span>{row.description}</span>
                          {editable && (
                            <span className="flex items-center">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={"Editar " + row.description}
                                onClick={() => open({ kind: "item", item })}
                              >
                                <Pencil />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={"Excluir " + row.description}
                                onClick={() => open({ kind: "delete", item })}
                              >
                                <Trash2 />
                              </Button>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="tabular-nums">
                        {row.amount === null ? "—" : money(row.amount)}
                      </td>
                      <td className="tabular-nums">{money(row.receivable)}</td>
                      <td>
                        {row.status === "neutral" ? (
                          "—"
                        ) : (
                          <span
                            className={
                              "finance-status finance-status-" + row.status
                            }
                          >
                            <i aria-hidden />
                            {row.status === "paid" ? "Pago" : "Pendente"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row">Total</th>
                <td>
                  {money(
                    visible.reduce((sum, row) => sum + (row.amount ?? 0), 0),
                  )}
                </td>
                <td>
                  {money(visible.reduce((sum, row) => sum + row.receivable, 0))}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <dialog
        ref={dialog}
        className="m-auto max-h-[90vh] w-[min(94vw,30rem)] overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground backdrop:bg-black/60"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <header className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            {mode.kind === "pay"
              ? "Lançar pagamento"
              : mode.kind === "delete"
                ? "Excluir lançamento"
                : mode.item
                  ? "Editar lançamento"
                  : "Adicionar lançamento"}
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
        </header>
        <form key={request} action={submit} className="grid gap-4">
          <input type="hidden" name="request_id" value={request} />
          <input type="hidden" name="broker" value={data.id} />
          <input type="hidden" name="month" value={month + "-01"} />
          {mode.kind === "item" && (
            <>
              <input type="hidden" name="id" value={mode.item?.id ?? ""} />
              <label className="grid gap-1 text-sm">
                Descrição
                <Input
                  name="description"
                  defaultValue={mode.item?.description ?? ""}
                  maxLength={200}
                  required
                />
              </label>
              <label className="grid gap-1 text-sm">
                Valor do fechamento (R$)
                <Input
                  name="closing_amount"
                  inputMode="decimal"
                  value={closing}
                  onChange={(event) => setClosing(event.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-sm">
                Comissão (%)
                <Input
                  name="commission_bps"
                  inputMode="decimal"
                  value={percentage}
                  onChange={(event) => setPercentage(event.target.value)}
                  required
                />
              </label>
              <label className="grid gap-1 text-sm">
                À receber (R$)
                <Input
                  name="receivable_display"
                  value={moneyInput(calculatedCommission)}
                  readOnly
                />
              </label>
            </>
          )}
          {mode.kind === "delete" && (
            <>
              <input type="hidden" name="id" value={mode.item.id} />
              <p>Excluir o lançamento “{mode.item.description}”?</p>
            </>
          )}
          {mode.kind === "pay" && (
            <>
              <fieldset className="grid gap-2">
                <legend className="mb-2 text-sm font-medium">
                  Selecione os lançamentos pagos
                </legend>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="justify-self-end"
                  disabled={busy || pending.length === 0}
                  onClick={() =>
                    setSelected(allSelected ? [] : pending.map((row) => row.id))
                  }
                >
                  {allSelected ? "Desmarcar todos" : "Selecionar todos"}
                </Button>
                {pending.map((row) => (
                  <label
                    key={row.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border p-2 text-sm"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="ids"
                        value={row.id}
                        checked={selected.includes(row.id)}
                        onChange={(event) =>
                          setSelected((previous) =>
                            event.target.checked
                              ? [...previous, row.id]
                              : previous.filter((id) => id !== row.id),
                          )
                        }
                      />
                      {row.description}
                    </span>
                    <strong className="whitespace-nowrap">
                      {money(row.remaining)}
                    </strong>
                  </label>
                ))}
              </fieldset>
              <label className="grid gap-1 text-sm">
                Valor pago (R$)
                <Input
                  name="amount"
                  value={moneyInput(selectedPayment)}
                  readOnly
                />
              </label>
              <div className="grid gap-1 text-sm">
                <label htmlFor="payment-date-calendar">Data do pagamento</label>
                <Input
                  id="payment-date-calendar"
                  name="date"
                  type="date"
                  defaultValue={today}
                  min={month + "-01"}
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
            disabled={busy || (mode.kind === "pay" && selected.length === 0)}
          >
            {busy
              ? "Salvando..."
              : mode.kind === "pay"
                ? "Confirmar pagamento"
                : mode.kind === "delete"
                  ? "Excluir"
                  : "Salvar lançamento"}
          </Button>
        </form>
      </dialog>
    </div>
  );
}
