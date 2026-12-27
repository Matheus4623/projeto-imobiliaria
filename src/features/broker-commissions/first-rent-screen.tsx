"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { dateLabel } from "@/features/dashboard/period";
import { parseCurrency } from "@/features/finance/validation";
import {
  money,
  moneyInput,
  firstRentsPath,
  type FirstRent,
  type FirstRents,
} from "./model";
import { saveFirstRent } from "./actions";
const columns = [
  "amount",
  "expenses",
  "agency_commission",
  "broker_commission",
] as const;
export function FirstRentScreen({
  data,
  month,
  search,
  today,
  canOperate,
}: {
  data: FirstRents;
  month: string;
  search: string;
  today: string;
  canOperate: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [editing, setEditing] = useState<FirstRent | null>(null);
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lease, setLease] = useState("");
  const [broker, setBroker] = useState("");
  const [amount, setAmount] = useState("");
  const [expenses, setExpenses] = useState("0,00");
  const totals = columns.map((column) =>
    data.rows.reduce((sum, row) => sum + row[column], 0),
  );
  const net = Math.max(
    0,
    Number(parseCurrency(amount) ?? 0) - Number(parseCurrency(expenses) ?? 0),
  );
  const brokerAmount = broker ? Math.round(net / 2) : 0;
  function open(row?: FirstRent) {
    setEditing(row ?? null);
    setRequest(crypto.randomUUID());
    setError("");
    setLease(row?.lease_id ?? "");
    setBroker(row?.broker_id ?? "");
    setAmount(row ? moneyInput(row.amount) : "");
    setExpenses(row ? moneyInput(row.expenses) : "0,00");
    dialog.current?.showModal();
  }
  async function submit(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveFirstRent(form);
      if (result.error) {
        setError(result.error);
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
  return (
    <div className="grid gap-5">
      <header className="page-heading finance-heading !mb-0">
        <div>
          <h1>Primeiro aluguel</h1>
          <p>
            Registre os primeiros aluguéis recebidos e acompanhe as comissões.
          </p>
        </div>
        {canOperate && (
          <Button onClick={() => open()}>
            <Plus />
            Novo primeiro aluguel
          </Button>
        )}
      </header>
      <form
        action={firstRentsPath}
        className="flex flex-wrap items-end gap-3"
        aria-label="Filtrar primeiros aluguéis"
      >
        <RentMonthPicker key={month} month={month} />
        <div className="finance-field flex-1 min-w-56">
          <label htmlFor="first-rent-search">Buscar imóvel</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="first-rent-search"
              name="busca"
              defaultValue={search}
              placeholder="Buscar imóvel"
              className="pl-9"
              maxLength={120}
            />
          </div>
        </div>
        <Button variant="outline" type="submit">
          Filtrar
        </Button>
      </form>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          "Recebido no mês",
          "Despesas",
          "Comissão Gran Sul",
          "Comissão dos corretores",
        ].map((label, index) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-card p-4"
          >
            <div className="border-l-4 border-primary pl-3">
              <p className="text-sm text-muted-foreground">{label}</p>
              <strong className="mt-1 block text-2xl">
                {money(totals[index])}
              </strong>
            </div>
          </div>
        ))}
      </div>
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-lg font-semibold">
          Primeiros aluguéis recebidos
        </h2>
        <div
          className="finance-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Primeiros aluguéis recebidos"
        >
          <table className="finance-table">
            <thead>
              <tr>
                {[
                  "Data",
                  "Endereço",
                  "Forma de pagamento",
                  "Valor recebido",
                  "Despesas",
                  "Comissão Gran Sul",
                  "Comissão do corretor",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
                {canOperate && <th scope="col" aria-label="Ações" />}
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canOperate ? 8 : 7}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Nenhum primeiro aluguel recebido nesta competência.
                  </td>
                </tr>
              ) : (
                data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{dateLabel(row.received_on)}</td>
                    <td>
                      <strong>{row.address}</strong>
                      <small className="block text-muted-foreground">
                        {row.broker ? `Gran Sul / ${row.broker}` : "Gran Sul"}
                      </small>
                    </td>
                    <td>{row.method}</td>
                    {columns.map((column) => (
                      <td className="text-right tabular-nums" key={column}>
                        {money(row[column])}
                      </td>
                    ))}
                    {canOperate && (
                      <td>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={"Editar primeiro aluguel " + row.address}
                          disabled={!row.editable}
                          onClick={() => open(row)}
                          title={
                            row.editable
                              ? "Editar"
                              : "Corretagem já teve pagamento no mês"
                          }
                        >
                          <Pencil />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row" colSpan={3}>
                  Total
                </th>
                {totals.map((total, index) => (
                  <td className="text-right" key={columns[index]}>
                    {money(total)}
                  </td>
                ))}
                {canOperate && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="mt-4 border-l-2 border-primary pl-3 text-sm text-muted-foreground">
          <p>
            <strong>Gran Sul</strong> recebe 100% do valor líquido.
          </p>
          <p>
            <strong>Gran Sul / corretor</strong> recebem 50% cada.
          </p>
        </div>
      </section>
      <dialog
        ref={dialog}
        className="m-auto max-h-[90vh] w-[min(94vw,34rem)] overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground backdrop:bg-black/60"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            {editing ? "Editar primeiro aluguel" : "Novo primeiro aluguel"}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label="Fechar"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </Button>
        </div>
        <form action={submit} key={request} className="grid gap-4">
          <input type="hidden" name="request_id" value={request} />
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <label className="grid gap-1 text-sm">
            Imóvel e inquilino
            <select
              name="lease"
              required
              value={lease}
              onChange={(event) => setLease(event.target.value)}
              className="h-10 rounded-md border border-input bg-card px-2"
              disabled={!!editing}
            >
              <option value="">Selecione o imóvel</option>
              {data.leases
                .filter((item) => !item.used || item.id === editing?.lease_id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.address} · {item.tenant}
                  </option>
                ))}
            </select>
            {editing && <input type="hidden" name="lease" value={lease} />}
          </label>
          <div className="grid gap-1 text-sm">
            <label htmlFor="receipt-date-calendar">Data do recebimento</label>
            <Input
              id="receipt-date-calendar"
              name="date"
              type="date"
              defaultValue={editing?.received_on ?? today}
              max={today}
              required
            />
          </div>
          <label className="grid gap-1 text-sm">
            Forma de pagamento
            <select
              name="method"
              defaultValue={editing?.payment_method_id ?? ""}
              required
              className="h-10 rounded-md border border-input bg-card px-2"
            >
              <option value="">Selecione</option>
              {data.methods.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Valor recebido (R$)
            <Input
              name="amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              required
            />
          </label>
          <label className="grid gap-1 text-sm">
            Despesas (R$)
            <Input
              name="expenses"
              inputMode="decimal"
              value={expenses}
              onChange={(event) => setExpenses(event.target.value)}
              required
            />
          </label>
          <label className="grid gap-1 text-sm">
            Comissão
            <select
              name="broker"
              value={broker}
              onChange={(event) => setBroker(event.target.value)}
              className="h-10 rounded-md border border-input bg-card px-2"
            >
              <option value="">Gran Sul (100%)</option>
              {data.brokers
                .filter((item) => item.active || item.id === editing?.broker_id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    Gran Sul / {item.name} (50% cada)
                  </option>
                ))}
            </select>
          </label>
          <div className="grid gap-1 rounded-lg border border-border p-3 text-sm">
            <span>Comissão Gran Sul: {money(net - brokerAmount)}</span>
            <span>Comissão do corretor: {money(brokerAmount)}</span>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          <Button disabled={busy || !lease} type="submit">
            {busy ? "Salvando..." : "Salvar recebimento"}
          </Button>
        </form>
      </dialog>
    </div>
  );
}
