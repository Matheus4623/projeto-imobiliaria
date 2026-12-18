import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import {
  dateLabel,
  money,
  monthLabel,
  resolveMonth,
} from "@/features/dashboard/period";
import {
  BackLink,
  EmptyFinance,
  FinanceMetrics,
  Section,
  Success,
} from "@/features/finance/components";
import { currencyField, todayInBrazil } from "@/features/finance/model";
import {
  readOwnerRentDetail,
  readOwnerMonthlyPayoutStatus,
} from "@/features/owner-rents/data";
import { OwnerPayoutModal } from "@/features/owner-rents/owner-payout-modal";
import { ExpenseAllocationForm } from "@/features/owner-rents/expense-allocation-form";
import {
  pageNumber,
  RentFilter,
  RentPagination,
  rentsPath,
} from "@/features/owner-rents/navigation";
import { RentExpenseHistory } from "@/features/owner-rents/rent-expense-history";
import { RentExpenseList } from "@/features/owner-rents/rent-expense-list";
import { RentExpensesForm } from "@/features/owner-rents/rent-expenses-form";
import { RentReceiptForm } from "@/features/owner-rents/receipt-form";
import { RentReceiptReset } from "@/features/owner-rents/receipt-reset";

export const metadata = { title: "Aluguéis do proprietário" };

type Props = {
  params: Promise<{ owner: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function OwnerRentDetailPage({
  params,
  searchParams,
}: Props) {
  const [{ owner }, query, { membership }] = await Promise.all([
    params,
    searchParams,
    requirePermission("consult"),
  ]);
  if (!z.uuid().safeParse(owner).success) notFound();
  const month = resolveMonth(query.mes);
  const page = pageNumber(query.pagina);
  const expensePage = pageNumber(query.despesas);
  const showHistory = query.historico === "1";
  const historyPage = pageNumber(query.paginaHistorico);
  const historyProperty = z.uuid().safeParse(query.imovel).data ?? null;
  const historySearch =
    typeof query.buscaDespesa === "string"
      ? query.buscaDespesa.trim().slice(0, 120)
      : "";
  const path = rentsPath + "/" + owner;
  const operate = can(membership.role, "operate");
  const [data, payout] = await Promise.all([
    readOwnerRentDetail(owner, month, page, expensePage),
    readOwnerMonthlyPayoutStatus(owner, month),
  ]);
  if (data === null) notFound();
  const today = todayInBrazil();
  const pageLink = (rows: number, expenses: number) =>
    path +
    "?" +
    new URLSearchParams({
      mes: month,
      pagina: String(rows),
      despesas: String(expenses),
    });
  const historyHref = (property?: string) => {
    const params = new URLSearchParams({
      mes: month,
      pagina: String(page),
      despesas: String(expensePage),
      historico: "1",
    });
    if (property) params.set("imovel", property);
    return path + "?" + params + "#despesas-da-competencia";
  };
  const percent = new Intl.NumberFormat("pt-BR", {
    style: "percent",
    maximumFractionDigits: 2,
  });

  return (
    <>
      <BackLink href={rentsPath + "?mes=" + month}>Proprietários</BackLink>
      <div className="page-heading finance-heading">
        <div>
          <h1>{data?.owner ?? "Aluguéis do proprietário"}</h1>
          <p>Recebimentos de aluguel de {monthLabel(month)}.</p>
        </div>
        {payout && (operate || payout.active) && (
          <OwnerPayoutModal
            key={[
              owner,
              month,
              payout.subtotal,
              payout.iptu,
              payout.pending,
              payout.latest_received_on,
              payout.active?.entry_id,
            ].join(":")}
            status={payout}
            today={today}
            context={{
              owner,
              month,
              page,
              expensePage,
              request: randomUUID(),
              subtotal: payout.subtotal.toString(),
              iptu: payout.iptu.toString(),
            }}
          />
        )}
      </div>
      <RentFilter path={path} month={month} />
      {!data ? (
        <p>Atualize o banco de dados para consultar os aluguéis.</p>
      ) : (
        <>
          <FinanceMetrics
            cards={[
              {
                label: "Valor recebido até o momento",
                cents: data.paid + data.iptu_received,
              },
              { label: "Taxa adm", cents: data.administration },
              {
                label: "Valor a repassar",
                cents: payout?.suggested ?? data.subtotal + data.iptu_payout,
                tone: "finance-metric-accent",
              },
            ]}
          />

          {query.repasse === "1" && (
            <Success>Repasse mensal registrado como pago.</Success>
          )}
          {query.pendente === "1" && (
            <Success>Recebimento estornado. Aluguel pendente.</Success>
          )}
          {query.recebido === "1" && (
            <Success>Recebimento de aluguel confirmado.</Success>
          )}
          {typeof query.cadastradas === "string" &&
            /^(?:[1-9]|1[0-9]|20)$/.test(query.cadastradas) && (
              <Success>
                {query.cadastradas === "1"
                  ? "Despesa registrada como paga."
                  : query.cadastradas + " despesas registradas como pagas."}
              </Success>
            )}
          {query.editada === "1" && <Success>Despesa atualizada.</Success>}
          {query.excluida === "1" && (
            <Success>Despesa excluída. Subtotal atualizado.</Success>
          )}
          {query.atribuida === "1" && (
            <Success>Despesa atribuída ao inquilino.</Success>
          )}
          {data.unallocated > 0n && (
            <p className="finance-feedback">
              <strong>{money(data.unallocated)}</strong> em despesas pagas
              aguardam atribuição e ainda não compõem o total previsto.
            </p>
          )}
          <Section title="Inquilinos">
            {data.rows.length === 0 ? (
              <EmptyFinance
                title="Nenhuma locação nesta competência"
                text="Selecione outro mês ou confira os vínculos do imóvel."
              />
            ) : (
              <div
                className="finance-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Inquilinos do proprietário"
              >
                <table className="finance-table">
                  <thead>
                    <tr>
                      <th scope="col">Inquilino e endereço</th>
                      <th scope="col">Vencimento</th>
                      <th scope="col">Aluguel</th>
                      <th scope="col">Administração</th>
                      {data.expense_items_enabled && <th scope="col">IPTU</th>}
                      <th scope="col">
                        {data.expense_items_enabled
                          ? "Outras despesas"
                          : "Despesas"}
                      </th>
                      <th scope="col">Subtotal</th>
                      <th scope="col">Total pago</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row) => {
                      const taxPending = row.iptu_cancelled
                        ? 0n
                        : row.iptu - row.iptu_received;
                      const collectTax =
                        data.iptu_enabled &&
                        taxPending > 0n &&
                        row.iptu_destination !== null;
                      const paid =
                        row.paid >= row.rent &&
                        (!data.iptu_enabled || taxPending <= 0n);
                      const overdue =
                        !paid && row.due_on !== null && row.due_on < today;
                      const waitingLabel = overdue ? "Vencido" : "Pendente";
                      const waitingColor = overdue
                        ? "finance-status-overdue"
                        : "finance-status-pending";
                      const canReceive =
                        operate &&
                        !row.cancelled &&
                        (row.paid < row.rent || collectTax);
                      return (
                        <tr key={row.lease_id}>
                          <th scope="row">
                            {row.tenant}
                            <small className="block font-normal">
                              {row.address || row.property}
                            </small>
                          </th>
                          <td>
                            {row.due_on ? (
                              <time dateTime={row.due_on}>
                                {dateLabel(row.due_on)}
                              </time>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td>{money(row.rent)}</td>
                          <td>
                            {percent.format(row.administration_bps / 10000)}
                            <small className="block">
                              {money(row.administration)}
                            </small>
                          </td>
                          {data.expense_items_enabled && (
                            <td>
                              {money(row.iptu)}
                              {row.iptu_other_lease && (
                                <small className="block">
                                  Lançado em outra locação do imóvel
                                </small>
                              )}
                              {row.iptu > 0n && (
                                <>
                                  {row.iptu_destination && (
                                    <small className="block">
                                      {row.iptu_destination === "owner"
                                        ? "Guia paga pelo proprietário"
                                        : "Guia paga pela imobiliária"}
                                    </small>
                                  )}
                                  {operate &&
                                    data.iptu_enabled &&
                                    !row.iptu_destination && (
                                      <Link
                                        className="finance-text-link block text-sm"
                                        href={
                                          "/cadastros/imoveis/" +
                                          row.property_id +
                                          "/editar"
                                        }
                                      >
                                        Definir quem paga a guia
                                      </Link>
                                    )}
                                </>
                              )}
                              {row.iptu_cancelled && (
                                <small className="block">IPTU cancelado</small>
                              )}
                            </td>
                          )}
                          <td>
                            {money(row.expenses - row.iptu_paid)}
                            <RentExpenseList
                              items={row.expense_items}
                              count={row.item_count}
                              historyHref={historyHref(row.property_id)}
                              actionContext={
                                operate
                                  ? { owner, month, page, expensePage }
                                  : undefined
                              }
                            />
                            {data.expense_items_enabled &&
                              operate &&
                              !row.cancelled && (
                                <RentExpensesForm
                                  key={row.item_count}
                                  firstId={randomUUID()}
                                  tenant={row.tenant}
                                  context={{
                                    owner,
                                    lease: row.lease_id,
                                    month,
                                    page,
                                    expensePage,
                                  }}
                                />
                              )}
                          </td>
                          <td>
                            {row.cancelled ? (
                              "Cancelado"
                            ) : (
                              <strong>{money(row.subtotal)}</strong>
                            )}
                          </td>
                          <td>{money(row.paid + row.iptu_received)}</td>
                          <td>
                            {row.cancelled ? (
                              <span className="finance-status">Cancelado</span>
                            ) : paid ? (
                              operate && row.paid + row.iptu_received > 0n ? (
                                <details key="paid-status" className="my-2">
                                  <summary
                                    className="finance-status finance-status-paid finance-status-trigger"
                                    title="Voltar para pendente"
                                  >
                                    <i aria-hidden="true" /> Pago
                                  </summary>
                                  <RentReceiptReset
                                    context={{
                                      owner,
                                      lease: row.lease_id,
                                      month,
                                      page,
                                      version: row.version,
                                      iptuVersion: row.iptu_version,
                                    }}
                                  />
                                </details>
                              ) : (
                                <span className="finance-status finance-status-paid">
                                  <i aria-hidden="true" /> Pago
                                </span>
                              )
                            ) : canReceive ? (
                              <details key="pending-status" className="my-2">
                                <summary
                                  className={
                                    "finance-status finance-status-trigger " +
                                    waitingColor
                                  }
                                  title="Lançar pagamento"
                                >
                                  <i aria-hidden="true" /> {waitingLabel}
                                </summary>
                                <div className="min-w-64 pt-3">
                                  <RentReceiptForm
                                    key={row.version + ":" + row.iptu_version}
                                    tenant={row.tenant}
                                    today={today}
                                    amount={currencyField(row.rent - row.paid)}
                                    iptuAmount={
                                      collectTax
                                        ? currencyField(taxPending)
                                        : undefined
                                    }
                                    context={{
                                      owner,
                                      lease: row.lease_id,
                                      month,
                                      page,
                                      version: row.version,
                                      request: randomUUID(),
                                      iptu: collectTax
                                        ? {
                                            version: row.iptu_version,
                                            expected: row.iptu.toString(),
                                          }
                                        : undefined,
                                    }}
                                  />
                                </div>
                              </details>
                            ) : (
                              <span
                                className={"finance-status " + waitingColor}
                              >
                                <i aria-hidden="true" /> {waitingLabel}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <RentPagination
              label="Páginas de inquilinos"
              page={page}
              pageSize={15}
              count={data.count}
              href={(target) => pageLink(target, expensePage)}
            />
          </Section>
          {data.expense_count > 0 && (
            <div className="mt-4">
              <Section
                title="Atribuição de despesas"
                subtitle="Escolha o inquilino quando o imóvel tiver mais de uma locação na competência."
              >
                <ul className="grid gap-4">
                  {data.expense_rows.map((expense) => (
                    <li
                      key={expense.expense_id}
                      className="grid gap-2 rounded-md border p-4"
                    >
                      <span className="font-medium">{expense.description}</span>
                      <span>
                        {expense.property} · {money(expense.amount)}
                      </span>
                      {expense.choices.length === 0 ? (
                        <span>
                          Imóvel sem locação disponível nesta competência.
                        </span>
                      ) : operate ? (
                        <ExpenseAllocationForm
                          current={expense.lease_id}
                          choices={expense.choices}
                          context={{
                            owner,
                            month,
                            page,
                            expensePage,
                            expense: expense.expense_id,
                          }}
                        />
                      ) : (
                        <span>
                          {expense.choices.find(
                            (choice) => choice.lease_id === expense.lease_id,
                          )?.tenant ?? "Aguardando atribuição"}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <RentPagination
                  label="Páginas de despesas"
                  page={expensePage}
                  pageSize={15}
                  count={data.expense_count}
                  href={(target) => pageLink(page, target)}
                />
              </Section>
            </div>
          )}
          <div className="mt-4">
            {showHistory ? (
              <RentExpenseHistory
                owner={owner}
                month={month}
                path={path}
                page={page}
                expensePage={expensePage}
                historyPage={historyPage}
                property={historyProperty}
                search={historySearch}
                operate={operate}
              />
            ) : (
              <Link
                href={historyHref()}
                className="finance-text-link inline-block w-fit"
              >
                Ver todas as despesas da competência
              </Link>
            )}
          </div>
        </>
      )}
    </>
  );
}
