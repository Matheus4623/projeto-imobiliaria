import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { dateLabel, money } from "@/features/dashboard/period";
import { Section, Success } from "@/features/finance/components";
import { readFinanceList, readFinanceOptions } from "@/features/finance/data";
import { BankFeeForm } from "@/features/finance/forms";
import {
  financeFilters,
  todayInBrazil,
  type FinanceSearch,
} from "@/features/finance/model";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";

export const metadata = { title: "Taxas bancárias" };
const path = "/financeiro/taxas-bancarias";

export default async function BankFeesPage({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  const query = await searchParams;
  const [{ membership }, options] = await Promise.all([
    requirePermission("consult"),
    readFinanceOptions(),
  ]);
  const category = options.find(
    (option) =>
      option.kind === "expense_category" && option.name === "Taxas bancárias",
  );
  const filters = financeFilters(
    {
      mes: query.mes,
      pagina: query.pagina,
      status: "completed",
      periodo: "mes",
      categoria: category?.id,
    },
    false,
    "outflow",
  );
  const data = category
    ? await readFinanceList("outflow", false, filters)
    : null;
  const writable = can(membership.role, "operate") && category?.active;
  const monthHref = path + "?mes=" + filters.month;
  const pages = Math.max(1, Math.ceil((data?.totals.count ?? 0) / 15));
  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Taxas bancárias</h1>
          <p>Despesas bancárias pagas no mês.</p>
        </div>
        {writable && (
          <Link
            href={monthHref + "&novo=1#formulario"}
            className={buttonVariants()}
          >
            <Plus aria-hidden="true" /> Nova taxa bancária
          </Link>
        )}
      </div>
      {query.salvo === "1" && <Success>Taxa bancária registrada.</Success>}
      {writable && query.novo === "1" && (
        <div className="finance-single mb-4" id="formulario">
          <Section title="Nova taxa bancária">
            <BankFeeForm
              requestId={randomUUID()}
              today={todayInBrazil()}
              month={filters.month}
            />
            <div className="mt-3 flex justify-end">
              <Link href={monthHref} className="finance-text-link">
                Fechar
              </Link>
            </div>
          </Section>
        </div>
      )}
      <form
        action={path}
        className="mb-4 flex items-end gap-3"
        aria-label="Filtrar taxas bancárias"
      >
        <RentMonthPicker key={filters.month} month={filters.month} />
      </form>
      <Section title="Taxas bancárias">
        <div className="finance-table-wrap">
          <table className="finance-table fixed-expense-table">
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Descrição</th>
                <th scope="col">Valor</th>
              </tr>
            </thead>
            <tbody>
              {data?.rows.map((row) => (
                <tr key={row.id}>
                  <td>{dateLabel(row.due_on)}</td>
                  <td>{row.description}</td>
                  <td>{money(row.settled)}</td>
                </tr>
              ))}
              {!data?.rows.length && (
                <tr>
                  <td colSpan={3} className="text-muted-foreground">
                    Nenhuma taxa bancária registrada no mês.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row" colSpan={2}>
                  Total
                </th>
                <td>{money(data?.totals.settled ?? 0n)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {pages > 1 && (
          <nav
            className="mt-3 flex items-center justify-end gap-3"
            aria-label="Paginação"
          >
            {filters.page > 1 && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={
                  monthHref + "&pagina=" + (Math.min(filters.page, pages) - 1)
                }
              >
                Anterior
              </Link>
            )}
            <span className="text-sm text-muted-foreground">
              Página {data?.page} de {pages}
            </span>
            {(data?.page ?? 1) < pages && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={monthHref + "&pagina=" + ((data?.page ?? 1) + 1)}
              >
                Próxima
              </Link>
            )}
          </nav>
        )}
      </Section>
    </>
  );
}
