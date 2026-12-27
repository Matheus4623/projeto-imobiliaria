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
import type { FinanceSearch } from "@/features/finance/model";
import { readOwnerMonthlyPayoutList } from "./data";
import { pageNumber, RentPagination } from "./navigation";
import { RentMonthPicker } from "./rent-month-picker";

export async function MonthlyPayoutList({ query }: { query: FinanceSearch }) {
  const path = "/financeiro/repasses";
  const month = resolveMonth(query.mes);
  const all = query.periodo === "todos";
  const origin = query.origem === "anterior" ? "anterior" : "todas";
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const page = pageNumber(query.pagina);
  const result = await readOwnerMonthlyPayoutList(
    all ? null : month,
    search,
    page,
    origin,
  );
  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Repasses a proprietários</h1>
          <p>Repasses por proprietário, organizados pelo mês do pagamento.</p>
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
              className="finance-filters advance-filters"
              aria-label="Filtrar repasses mensais"
            >
              <Field label="Proprietário" controlId="payout-owner">
                <Input
                  id="payout-owner"
                  name="busca"
                  defaultValue={search}
                  maxLength={120}
                />
              </Field>
              <Field label="Período" controlId="payout-period">
                <FinanceSelect
                  id="payout-period"
                  name="periodo"
                  defaultValue={all ? "todos" : "mes"}
                >
                  <option value="mes">Mês do repasse</option>
                  <option value="todos">Todos os períodos</option>
                </FinanceSelect>
              </Field>
              <RentMonthPicker
                key={month}
                month={month}
                label="Mês do repasse"
              />
              <Field label="Competência de origem" controlId="payout-origin">
                <FinanceSelect
                  id="payout-origin"
                  name="origem"
                  defaultValue={origin}
                >
                  <option value="todas">Todas</option>
                  <option value="anterior">Mês anterior</option>
                </FinanceSelect>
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
                text={
                  origin === "todas"
                    ? "Registre o repasse na tela de aluguéis do proprietário."
                    : "Nenhum repasse pago corresponde à competência de origem selecionada."
                }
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
                      <th scope="col">Competência do fechamento</th>
                      <th scope="col">Competência de origem</th>
                      <th scope="col">Data do repasse</th>
                      <th scope="col">Aluguel líquido</th>
                      <th scope="col">IPTU do proprietário</th>
                      <th scope="col">Acordos</th>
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
                        <td>
                          {row.origin_months.map((origin) => (
                            <div key={origin}>{monthLabel(origin)}</div>
                          ))}
                        </td>
                        <td>{dateLabel(row.paid_on)}</td>
                        <td>{money(row.subtotal)}</td>
                        <td>{money(row.iptu)}</td>
                        <td>{money(row.agreement)}</td>
                        <td>{money(row.settled)}</td>
                        <td>
                          <StatusBadge status={row.status} />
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
                  origem: origin,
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
