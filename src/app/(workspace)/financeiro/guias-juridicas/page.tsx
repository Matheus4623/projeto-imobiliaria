import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { dateLabel, money, resolveMonth } from "@/features/dashboard/period";
import { Section, Success } from "@/features/finance/components";
import { Field } from "@/features/finance/forms";
import { todayInBrazil, type FinanceSearch } from "@/features/finance/model";
import { readLegalGuides } from "@/features/legal-guides/data";
import { LegalGuideForm } from "@/features/legal-guides/form";
import { pageNumber, RentPagination } from "@/features/owner-rents/navigation";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { readRegistryOptions } from "@/features/registry/data";

export const metadata = { title: "Guias jurídicas" };
const path = "/financeiro/guias-juridicas";

export default async function LegalGuidesPage({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const page = pageNumber(query.pagina);
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const [{ membership }, data] = await Promise.all([
    requirePermission("consult"),
    readLegalGuides(month, search, page),
  ]);
  const writable = can(membership.role, "operate");
  const creating = writable && query.novo === "1";
  const options = creating ? await readRegistryOptions() : [];
  const today = todayInBrazil();
  const monthHref =
    path + "?" + new URLSearchParams({ mes: month, busca: search });
  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Guias jurídicas</h1>
          <p>Controle das guias pagas e dos reembolsos.</p>
        </div>
        {writable && (
          <Link
            href={monthHref + "&novo=1#formulario"}
            className={buttonVariants()}
          >
            <Plus aria-hidden="true" /> Nova guia jurídica
          </Link>
        )}
      </div>
      {query.salvo === "create" && <Success>Guia jurídica registrada.</Success>}
      {query.salvo === "refund" && <Success>Reembolso registrado.</Success>}
      {creating && (
        <div className="finance-single mb-4" id="formulario">
          <Section title="Nova guia jurídica">
            <LegalGuideForm
              requestId={randomUUID()}
              month={month}
              today={today}
              owners={options.filter((item) => item.kind === "owner")}
              tenants={options.filter((item) => item.kind === "tenant")}
            />
            <div className="mt-3 flex justify-end">
              <Link className="finance-text-link" href={monthHref}>
                Fechar
              </Link>
            </div>
          </Section>
        </div>
      )}
      <form
        action={path}
        className="mb-4 flex flex-wrap items-end gap-3"
        aria-label="Filtrar guias jurídicas"
      >
        <RentMonthPicker key={month} month={month} />
        <div className="min-w-56 flex-1">
          <Field label="Pesquisar">
            <Input
              name="busca"
              placeholder="Proprietário ou inquilino"
              defaultValue={search}
              maxLength={120}
            />
          </Field>
        </div>
        <button
          type="submit"
          className={buttonVariants({ variant: "outline" })}
        >
          Filtrar
        </button>
      </form>
      <Section title="Guias jurídicas">
        <div className="finance-table-wrap">
          <table className="finance-table fixed-expense-table">
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Proprietário</th>
                <th scope="col">Inquilino</th>
                <th scope="col">Valor</th>
                <th scope="col">Reembolso</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={row.entry_id}>
                  <td>{dateLabel(row.paid_on)}</td>
                  <td>{row.owner}</td>
                  <td>{row.tenant}</td>
                  <td>{money(row.amount)}</td>
                  <td>
                    <div>{money(row.refund)}</div>
                    {writable && row.refund < row.amount && (
                      <details className="mt-1">
                        <summary className="finance-text-link cursor-pointer text-xs">
                          Registrar reembolso
                        </summary>
                        <LegalGuideForm
                          requestId={randomUUID()}
                          month={month}
                          today={today}
                          guide={{
                            id: row.entry_id,
                            paidOn: row.paid_on,
                            pending: row.amount - row.refund,
                          }}
                        />
                      </details>
                    )}
                  </td>
                </tr>
              ))}
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="text-muted-foreground">
                    Nenhuma guia jurídica registrada no mês.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row" colSpan={3}>
                  Total
                </th>
                <td>{money(data.totals.amount)}</td>
                <td>{money(data.totals.refund)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-4 font-semibold text-primary">
          <span>Total sem reembolso</span>
          <strong>{money(data.totals.net)}</strong>
        </div>
        <RentPagination
          label="Páginas de guias jurídicas"
          page={page}
          count={data.totals.count}
          pageSize={15}
          href={(target) => monthHref + "&pagina=" + target}
        />
      </Section>
    </>
  );
}
