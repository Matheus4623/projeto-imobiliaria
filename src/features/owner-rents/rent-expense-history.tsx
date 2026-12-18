import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money } from "@/features/dashboard/period";
import {
  EmptyFinance,
  Section,
  StatusBadge,
} from "@/features/finance/components";
import { Field } from "@/features/finance/forms";
import { readRentExpenseHistory } from "@/features/owner-expenses/data";
import { RentPagination } from "./navigation";
import { RentExpenseActions } from "./rent-expense-actions";

export async function RentExpenseHistory({
  owner,
  month,
  path,
  page,
  expensePage,
  historyPage,
  property,
  search,
  operate,
}: {
  owner: string;
  month: string;
  path: string;
  page: number;
  expensePage: number;
  historyPage: number;
  property: string | null;
  search: string;
  operate: boolean;
}) {
  const result = await readRentExpenseHistory({
    owner,
    month,
    property,
    search,
    page: historyPage,
  });
  const params = new URLSearchParams({
    mes: month,
    pagina: String(page),
    despesas: String(expensePage),
    historico: "1",
  });
  const baseHref = path + "?" + params + "#despesas-da-competencia";
  if (property) params.set("imovel", property);
  return (
    <div id="despesas-da-competencia">
      <Section title="Despesas da competência">
        <div className="flex flex-wrap items-end gap-3">
          <form
            action={path}
            className="flex flex-wrap items-end gap-3"
            aria-label="Pesquisar despesas na competência"
          >
            {Array.from(params).map(([key, value]) => (
              <input key={key} type="hidden" name={key} value={value} />
            ))}
            <Field label="Pesquisar despesa">
              <Input
                name="buscaDespesa"
                defaultValue={search}
                maxLength={120}
                placeholder="Descrição ou imóvel"
              />
            </Field>
            <button
              type="submit"
              className={buttonVariants({ variant: "outline" })}
            >
              Filtrar
            </button>
          </form>
          {(property || search) && (
            <Link className="finance-text-link" href={baseHref}>
              Limpar filtros
            </Link>
          )}
          <Link
            className="finance-text-link"
            href={
              path +
              "?" +
              new URLSearchParams({
                mes: month,
                pagina: String(page),
                despesas: String(expensePage),
              })
            }
          >
            Ocultar consulta
          </Link>
        </div>
        {!result ? (
          <p>Atualize o banco de dados para consultar todas as despesas.</p>
        ) : result.rows.length === 0 ? (
          <EmptyFinance
            title="Nenhuma despesa encontrada"
            text="As despesas registradas nesta competência aparecerão aqui."
          />
        ) : (
          <>
            <div
              className="finance-table-wrap"
              tabIndex={0}
              role="region"
              aria-label="Despesas da competência"
            >
              <table className="finance-table">
                <thead>
                  <tr>
                    <th scope="col">Despesa</th>
                    <th scope="col">Imóvel</th>
                    <th scope="col">Valor</th>
                    <th scope="col">Pago</th>
                    <th scope="col">Vinculado a repasses</th>
                    <th scope="col">Disponível para desconto</th>
                    <th scope="col">Situação</th>
                    {operate && <th scope="col">Ações</th>}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.entry_id}>
                      <th scope="row">{row.description}</th>
                      <td>{row.property}</td>
                      <td>{money(row.expected_cents)}</td>
                      <td>{money(row.settled_cents)}</td>
                      <td>{money(row.deducted_cents)}</td>
                      <td>{money(row.available_cents)}</td>
                      <td>
                        <StatusBadge status={row.status} />
                      </td>
                      {operate && (
                        <td>
                          {row.status !== "cancelled" && (
                            <RentExpenseActions
                              key={
                                row.description +
                                ":" +
                                row.expected_cents +
                                ":" +
                                row.settled_cents
                              }
                              expected={row.expected_cents}
                              paid={row.settled_cents}
                              description={row.description}
                              context={{
                                owner,
                                month,
                                page,
                                expensePage,
                                expense: row.entry_id,
                                history: {
                                  page: historyPage,
                                  property,
                                  search,
                                },
                              }}
                            />
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {result && (
          <RentPagination
            label="Páginas das despesas da competência"
            page={historyPage}
            pageSize={15}
            count={result.count}
            href={(target) =>
              path +
              "?" +
              new URLSearchParams({
                ...Object.fromEntries(params),
                buscaDespesa: search,
                paginaHistorico: String(target),
              }) +
              "#despesas-da-competencia"
            }
          />
        )}
      </Section>
    </div>
  );
}
