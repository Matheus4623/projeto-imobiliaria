"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { money, monthLabel } from "@/features/dashboard/period";
import { saveBoletoMonth } from "./actions";
import { boletoFeeCents, boletosPath, type BoletoMonth } from "./model";
const fee = (quantity: string) =>
  BigInt(/^\d{1,8}$/.test(quantity) ? Number(quantity) : 0) *
  BigInt(boletoFeeCents);
export function BoletoScreen({
  data,
  month,
  canOperate,
}: {
  data: BoletoMonth;
  month: string;
  canOperate: boolean;
}) {
  const [generated, setGenerated] = useState(String(data.generated));
  const [compensated, setCompensated] = useState(String(data.compensated));
  const [version, setVersion] = useState(data.version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const generatedFee = fee(generated),
    compensatedFee = fee(compensated);
  async function submit(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    form.set("key", crypto.randomUUID());
    form.set("month", month);
    form.set("version", String(version));
    try {
      const result = await saveBoletoMonth(form);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.data) {
        setVersion(result.data.version);
        setSaved(true);
      }
    } catch {
      setError("Não foi possível salvar os boletos. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-5">
      <header className="page-heading finance-heading !mb-0">
        <div>
          <h1>Boletos</h1>
          <p>Controle de boletos gerados e compensados por competência.</p>
        </div>
      </header>
      <form action={boletosPath} className="flex flex-wrap items-end gap-3">
        <RentMonthPicker key={month} month={month} />
      </form>
      <section className="rounded-xl border border-border bg-card p-4">
        <div className="mb-3">
          <h2 className="text-lg font-semibold">Boletos</h2>
          <p className="text-sm text-muted-foreground capitalize">
            {monthLabel(month)}
          </p>
        </div>
        <form action={submit} className="grid gap-4">
          <div
            className="finance-table-wrap"
            role="region"
            aria-label="Controle de boletos"
            tabIndex={0}
          >
            <table className="finance-table">
              <thead>
                <tr>
                  <th scope="col">Boletos</th>
                  <th scope="col">Quantidade</th>
                  <th scope="col">
                    Taxa do boleto · {money(BigInt(boletoFeeCents))}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="font-medium">
                    Gerados
                  </th>
                  <td>
                    <Input
                      name="generated"
                      aria-label="Quantidade de boletos gerados"
                      type="number"
                      min={0}
                      max={10000000}
                      step={1}
                      required
                      disabled={!canOperate || busy}
                      value={generated}
                      onChange={(event) => {
                        setGenerated(event.target.value);
                        setSaved(false);
                      }}
                      className="max-w-40 h-10"
                    />
                  </td>
                  <td className="font-medium">{money(generatedFee)}</td>
                </tr>
                <tr>
                  <th scope="row" className="font-medium">
                    Compensados
                  </th>
                  <td>
                    <Input
                      name="compensated"
                      aria-label="Quantidade de boletos compensados"
                      type="number"
                      min={0}
                      max={10000000}
                      step={1}
                      required
                      disabled={!canOperate || busy}
                      value={compensated}
                      onChange={(event) => {
                        setCompensated(event.target.value);
                        setSaved(false);
                      }}
                      className="max-w-40 h-10"
                    />
                  </td>
                  <td className="font-medium">{money(compensatedFee)}</td>
                </tr>
              </tbody>
              <tfoot className="finance-table-totals">
                <tr>
                  <th scope="row" colSpan={2}>
                    Diferença
                  </th>
                  <td>{money(generatedFee - compensatedFee)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          {saved && (
            <p role="status" className="text-sm text-green-500">
              Boletos salvos com sucesso.
            </p>
          )}
          {canOperate && (
            <div className="flex justify-end">
              <Button type="submit" disabled={busy}>
                {busy ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
