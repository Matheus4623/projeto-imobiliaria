import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  dateLabel,
  money,
  monthLabel,
  resolveMonth,
} from "@/features/dashboard/period";
import {
  EmptyFinance,
  FinanceMetrics,
  Section,
  StatusBadge,
} from "@/features/finance/components";
import { Field, FinanceSelect } from "@/features/finance/forms";
import { financeEntryHref, type FinanceSearch } from "@/features/finance/model";
import { readOwnerMonthlyPayoutList } from "./data";
import { pageNumber, RentPagination } from "./navigation";

export async function MonthlyPayoutList({ query }: { query: FinanceSearch }) {
  const path = "/financeiro/repasses";
  const month = resolveMonth(query.mes);
  const all = query.periodo === "todos";
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const page = pageNumber(query.pagina);
  const result = await readOwnerMonthlyPayoutList(
    all ? null : month,
    search,
    page,
  );
  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Repasses a proprietários</h1>
          <p>Repasses mensais consolidados por proprietário.</p>
        </div>
        <Link
          className="finance-text-link"
          href={path + "?historico=1&mes=" + month}
        >
          Histórico de repasses individuais
        </Link>
      </div>
      {result ? (
        <>
          <FinanceMetrics
            cards={[
              {
                label: "Total repassado",
                cents: result.paid,
                tone: "finance-metric-accent",
              },
            ]}
          />
          <Section title="Repasses mensais">
            <form
              action={path}
              className="finance-filters"
              aria-label="Filtrar repasses mensais"
            >
              <Field label="Proprietário">
                <Input name="busca" defaultValue={search} maxLength={120} />
              </Field>
              <Field label="Período">
                <FinanceSelect
                  name="periodo"
                  defaultValue={all ? "todos" : "mes"}
                >
                  <option value="mes">Mês selecionado</option>
                  <option value="todos">Todos os períodos</option>
                </FinanceSelect>
              </Field>
              <Field label="Competência">
                <Input
                  name="mes"
                  type="month"
                  defaultValue={month}
                  min="2000-01"
                  max="2099-12"
                />
              </Field>
              <button
                type="submit"
                className={buttonVariants({ variant: "outline" })}
              >
                Filtrar
              </button>
            </form>
            {result.rows.length === 0 ? (
              <EmptyFinance
                title="Nenhum repasse mensal encontrado"
                text="Registre o repasse na tela de aluguéis do proprietário."
              />
            ) : (
              <div
                className="finance-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Repasses mensais"
              >
                <table className="finance-table">
                  <thead>
                    <tr>
                      <th scope="col">Proprietário</th>
                      <th scope="col">Competência</th>
                      <th scope="col">Data do repasse</th>
                      <th scope="col">Subtotal</th>
                      <th scope="col">IPTU do proprietário</th>
                      <th scope="col">Total repassado</th>
                      <th scope="col">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row) => (
                      <tr key={row.entry_id}>
                        <th scope="row">
                          <Link
                            className="finance-text-link"
                            href={
                              "/financeiro/alugueis/" +
                              row.owner_id +
                              "?mes=" +
                              row.reference_month.slice(0, 7)
                            }
                          >
                            {row.owner}
                          </Link>
                        </th>
                        <td>{monthLabel(row.reference_month)}</td>
                        <td>{dateLabel(row.paid_on)}</td>
                        <td>{money(row.subtotal)}</td>
                        <td>{money(row.iptu)}</td>
                        <td>{money(row.settled)}</td>
                        <td>
                          <StatusBadge status={row.status} />
                          <Link
                            className="finance-text-link block"
                            href={financeEntryHref(
                              "outflow",
                              row.reference_month,
                              row.entry_id,
                            )}
                          >
                            Gerenciar
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <RentPagination
              label="Páginas de repasses mensais"
              page={page}
              count={result.count}
              pageSize={15}
              href={(target) =>
                path +
                "?" +
                new URLSearchParams({
                  busca: search,
                  mes: month,
                  periodo: all ? "todos" : "mes",
                  pagina: String(target),
                })
              }
            />
          </Section>
        </>
      ) : (
        <p>Atualize o banco de dados para consultar os repasses mensais.</p>
      )}
    </>
  );
}
