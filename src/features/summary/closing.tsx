"use client";

import { useState, useTransition } from "react";
import { Landmark, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money } from "@/features/dashboard/period";
import { addBank, saveBalances } from "./actions";
import { balanceCents, type Summary } from "./model";

const format = (value: string) => money(BigInt(value)).replace(/R\$\s*/, "");
type Props = Pick<Summary, "previous" | "banks"> & {
  initialVersion: number;
  edit: boolean;
  manage: boolean;
  month: string;
  net: bigint;
};

export function Closing({
  month,
  net,
  previous,
  banks,
  edit,
  manage,
  initialVersion,
}: Props) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(initialVersion);
  const [adding, setAdding] = useState(false);
  const [bank, setBank] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fields = [
    { id: "previous", name: "Saldo do mês anterior", value: previous },
    ...banks,
  ];
  const amounts = fields.map(({ id, value }) =>
    balanceCents(values[id] ?? format(value)),
  );
  const prior = amounts[0];
  const bankTotal = amounts
    .slice(1)
    .reduce<bigint | null>(
      (s, n) => (s === null || n === null ? null : s + n),
      0n,
    );
  const final =
    prior === null || bankTotal === null ? null : net + prior + bankTotal;
  const display = (n: bigint | null) => (n === null ? "—" : money(n));

  function submit() {
    if (pending) return;
    setError("");
    setMessage("");
    start(async () => {
      try {
        if (adding) {
          const result = await addBank(bank);
          if (result.error) {
            setError(result.error);
            return;
          }
          setAdding(false);
          setBank("");
          setMessage("Banco cadastrado.");
        } else {
          const result = await saveBalances({
            key: crypto.randomUUID(),
            month,
            version,
            previous: values.previous ?? format(previous),
            banks: Object.fromEntries(
              banks.map(({ id, value }) => [id, values[id] ?? format(value)]),
            ),
          });
          if (result.error || !result.version) {
            setError(result.error ?? "Confira os saldos.");
            return;
          }
          setVersion(result.version);
          setValues({});
          setMessage("Saldos salvos.");
        }
      } catch {
        setError("Falha ao salvar. Atualize a página para conferir os dados.");
      }
    });
  }
  return (
    <>
      <section className="rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-border">
          <h2 className="flex items-center gap-2.5 font-semibold text-lg">
            <Landmark size={20} className="text-primary" />
            Saldos
          </h2>
          {manage && !adding && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setAdding(true);
                setError("");
                setMessage("");
              }}
            >
              <Plus />
              Adicionar banco
            </Button>
          )}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="grid gap-3 p-5 text-sm"
        >
          {fields.map(({ name, id, value }, i) => (
            <label key={id} className="flex items-center gap-2 justify-between">
              <span className="break-words min-w-0">{name}</span>
              {edit ? (
                <Input
                  type="text"
                  aria-label={name}
                  aria-invalid={amounts[i] === null}
                  inputMode="decimal"
                  disabled={pending || adding}
                  className="text-right h-9 w-[48%] max-w-44 font-semibold tabular-nums aria-invalid:border-negative"
                  maxLength={40}
                  value={values[id] ?? format(value)}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => {
                    setValues({ ...values, [id]: event.target.value });
                    setMessage("");
                    setError("");
                  }}
                  onBlur={() => {
                    const amount = amounts[i];
                    if (amount !== null && values[id] !== undefined)
                      setValues({ ...values, [id]: format(String(amount)) });
                  }}
                />
              ) : (
                <b>{money(BigInt(value))}</b>
              )}
            </label>
          ))}
          {adding && (
            <label className="grid gap-2 font-medium">
              Nome do banco
              <Input
                required
                maxLength={90}
                value={bank}
                onChange={(event) => setBank(event.target.value)}
                disabled={pending}
              />
            </label>
          )}
          {error && (
            <p role="alert" className="text-negative">
              {error}
            </p>
          )}
          {final === null && (
            <p className="text-negative">
              Informe os saldos em reais, por exemplo 1.250,00.
            </p>
          )}
          {edit && (
            <div className="flex items-center justify-end gap-3 flex-wrap">
              {message && (
                <span role="status" className="text-positive mr-auto">
                  {message}
                </span>
              )}
              {adding && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setAdding(false);
                    setBank("");
                    setError("");
                  }}
                >
                  Cancelar
                </Button>
              )}
              <Button
                type="submit"
                size="sm"
                disabled={
                  pending ||
                  (!adding && (final === null || !Object.keys(values).length))
                }
              >
                {pending
                  ? "Salvando…"
                  : adding
                    ? "Cadastrar banco"
                    : "Salvar saldos"}
              </Button>
            </div>
          )}
        </form>
      </section>
      <section className="rounded-xl border border-border bg-card overflow-hidden">
        <h2 className="flex items-center gap-2.5 px-5 py-4 text-lg font-semibold border-b border-border">
          <Wallet size={20} className="text-primary" />
          Fechamento do mês
        </h2>
        <dl className="px-5 divide-y divide-border text-sm">
          {(
            [
              ["Resultado com Vanilson", net],
              ["Saldo do mês anterior", prior],
              ["Soma dos saldos bancários", bankTotal],
            ] as const
          ).map(([label, n]) => (
            <div
              key={label}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">{display(n)}</dd>
            </div>
          ))}
        </dl>
        <div
          className="flex items-center justify-between gap-2 flex-wrap bg-primary/10 text-primary font-bold px-5 py-4 text-lg"
          aria-live="polite"
        >
          Saldo final
          <span className="text-2xl tabular-nums">{display(final)}</span>
        </div>
      </section>
    </>
  );
}
