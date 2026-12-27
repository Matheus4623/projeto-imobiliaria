import Link from "next/link";
import { Printer } from "lucide-react";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import {
  brokersSchema,
  brokersPath,
  brokerStatus,
  brokerReportHref,
  money,
} from "@/features/broker-commissions/model";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { Button, buttonVariants } from "@/components/ui/button";
export const metadata = { title: "Corretagens" };
export default async function BrokersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const filter =
    query.status === "paid" || query.status === "pending"
      ? query.status
      : "all";
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("broker_commissions_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_broker: null,
  });
  if (error) throw new Error("Não foi possível consultar os corretores.");
  const rows = brokersSchema.parse(data).brokers;
  const selected =
    typeof query.corretor === "string" &&
    rows.some((row) => row.id === query.corretor)
      ? query.corretor
      : "";
  const filtered = rows.filter(
    (row) =>
      (!selected || row.id === selected) &&
      (filter === "all" || brokerStatus(row) === filter),
  );
  return (
    <div className="grid gap-5">
      <header className="page-heading finance-heading !mb-0">
        <div>
          <h1>Corretagens</h1>
          <p>Comissões e pagamentos dos corretores por competência.</p>
        </div>
        <Link className="text-sm underline" href="/cadastros/parceiros">
          Cadastrar corretor
        </Link>
      </header>
      <form className="flex flex-wrap items-end gap-3" action={brokersPath}>
        <RentMonthPicker key={month} month={month} />
        <div className="finance-field min-w-56">
          <label htmlFor="broker-filter">Corretor</label>
          <select
            id="broker-filter"
            name="corretor"
            defaultValue={selected}
            className="h-10 rounded-lg border border-input bg-card px-3"
          >
            <option value="">Todos os corretores</option>
            {rows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </div>
        <input type="hidden" name="status" value={filter} />
        <Button type="submit" variant="outline">
          Filtrar
        </Button>
      </form>
      <nav
        aria-label="Situação das corretagens"
        className="flex flex-wrap gap-2"
      >
        {[
          ["all", "Todos"],
          ["pending", "Pendentes"],
          ["paid", "Pagos"],
        ].map(([value, label]) => (
          <Link
            key={value}
            className={buttonVariants({
              variant: filter === value ? "default" : "outline",
            })}
            href={
              brokersPath +
              "?mes=" +
              month +
              "&status=" +
              value +
              (selected ? "&corretor=" + selected : "")
            }
          >
            {label}
          </Link>
        ))}
      </nav>
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-lg font-semibold">Corretores</h2>
        <div className="finance-table-wrap">
          <table className="finance-table">
            <thead>
              <tr>
                {[
                  "Corretor",
                  "Comissão do mês",
                  "Valor pago",
                  "Saldo a pagar",
                  "Situação",
                  "Histórico",
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-muted-foreground"
                  >
                    Nenhum corretor encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const status = brokerStatus(row);
                  return (
                    <tr key={row.id}>
                      <td>
                        <Link
                          className="font-medium underline"
                          href={brokersPath + "/" + row.id + "?mes=" + month}
                        >
                          {row.name}
                        </Link>
                      </td>
                      <td>{money(row.commission + row.credits)}</td>
                      <td>{money(row.paid)}</td>
                      <td className="font-semibold">{money(row.balance)}</td>
                      <td>
                        <span
                          className={
                            "finance-status " +
                            (status === "neutral"
                              ? ""
                              : "finance-status-" + status)
                          }
                        >
                          <i />
                          {status === "paid"
                            ? "Pago"
                            : status === "pending"
                              ? "Pendente"
                              : "Sem saldo"}
                        </span>
                      </td>
                      <td>
                        <a
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                          href={brokerReportHref(row.id, month)}
                          target="_blank"
                          rel="noopener"
                          aria-label={`Imprimir histórico de ${row.name}`}
                        >
                          <Printer aria-hidden />
                          Imprimir
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
