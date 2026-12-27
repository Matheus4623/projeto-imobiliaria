import { randomUUID } from "node:crypto";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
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
  Section,
  Success,
} from "@/features/finance/components";
import { currencyField, todayInBrazil } from "@/features/finance/model";
import {
  readOwnerRentDetail,
  readOwnerAgreements,
  readOwnerMonthlyPayoutStatus,
} from "@/features/owner-rents/data";
import { readRegistryDetail } from "@/features/registry/data";
import { OwnerRentReportActions } from "@/features/owner-rents/report-actions";
import { OwnerPayoutModal } from "@/features/owner-rents/owner-payout-modal";
import { availableTransfer } from "@/features/owner-rents/payout-values";
import { OwnerDiscounts } from "@/features/owner-rents/owner-discounts";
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
  const [data, payout, ownerRecord, agreements] = await Promise.all([
    readOwnerRentDetail(owner, month, page, expensePage),
    readOwnerMonthlyPayoutStatus(owner, month),
    operate ? readRegistryDetail("owner", owner) : Promise.resolve(null),
    readOwnerAgreements(owner, month),
  ]);
  if (!data) notFound();
  const today = todayInBrazil();
  const previousOverdueCount =
    data?.overdue_months.reduce((sum, entry) => sum + entry.count, 0) ?? 0;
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
        <div className="flex flex-wrap items-start justify-end gap-3">
          <OwnerRentReportActions
            key={owner + ":" + month}
            ownerId={owner}
            ownerName={data.owner}
            month={month}
            canSend={operate}
            email={ownerRecord?.details.email}
            phone={ownerRecord?.details.whatsapp || ownerRecord?.details.phone}
          />
          {payout && (operate || payout.active) && (
            <OwnerPayoutModal
              key={[
                owner,
                month,
                payout.subtotal,
                payout.iptu,
                payout.pending,
                payout.latest_received_on,
                payout.agreement_balance,
                payout.agreement_latest,
                payout.paid_total,
                payout.active?.entry_id,
              ].join(":")}
              status={payout}
              operate={operate}
              today={today}
              context={{
                owner,
                month,
                page,
                expensePage,
                request: randomUUID(),
                subtotal: payout.subtotal.toString(),
                agreementBalance: payout.agreement_balance.toString(),
                iptu: payout.iptu.toString(),
              }}
            />
          )}
        </div>
      </div>
      <RentFilter path={path} month={month} />
      {data && data.overdue_months.length > 0 && (
        <aside
          className="mb-4 rounded-lg border p-4"
          style={{
            background: "var(--negative-soft)",
            borderColor:
              "color-mix(in srgb, var(--negative) 40%, var(--border))",
          }}
          aria-label="Aluguéis vencidos de competências anteriores"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0"
              style={{ color: "var(--negative)" }}
            />
            <div className="min-w-0">
              <h2
                className="font-semibold"
                style={{ color: "var(--negative)" }}
              >
                {previousOverdueCount}{" "}
                {previousOverdueCount === 1
                  ? "aluguel vencido"
                  : "aluguéis vencidos"}{" "}
                de competências anteriores
              </h2>
              <p className="mt-1 text-sm">
                Saldo em aberto:{" "}
                {money(
                  data.overdue_months.reduce(
                    (sum, entry) => sum + entry.balance,
                    0n,
                  ),
                )}
              </p>
              <ul className="mt-3 grid gap-2 text-sm">
                {data.overdue_months.map((entry) => (
                  <li key={entry.reference_month}>
                    <Link
                      className="finance-text-link font-semibold"
                      href={path + "?mes=" + entry.reference_month.slice(0, 7)}
                    >
                      {monthLabel(entry.reference_month)} ({entry.count})
                    </Link>
                    {entry.tenants.length > 0 && (
                      <ul className="mt-1 grid gap-1">
                        {entry.tenants.map((tenant) => (
                          <li
                            key={tenant.lease_id}
                            className="flex flex-wrap items-center gap-x-3"
                          >
                            <span>{tenant.tenant}</span>
                            <strong>{money(tenant.balance)}</strong>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </aside>
      )}
      {!data ? (
        <p>Atualize o banco de dados para consultar os aluguéis.</p>
      ) : (
        <>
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
              aguardam atribuição e ainda não compõem o valor do repasse.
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
                      <th scope="col">Venc.</th>
                      <th scope="col">Inquilino e endereço</th>
                      <th
                        scope="col"
                        title="Valor do aluguel efetivamente recebido"
                      >
                        Aluguel
                      </th>
                      <th scope="col">Multa/Juros</th>
                      <th scope="col">Subtotal</th>
                      <th scope="col">IPTU</th>
                      <th scope="col">Condomínio</th>
                      <th scope="col">Despesas</th>
                      <th scope="col">Taxa ADM</th>
                      <th scope="col">Valor repasse</th>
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
                      const condoPending =
                        row.condo_expected - row.condo_received;
                      const collectCondo =
                        condoPending > 0n && row.condo_destination !== null;
                      const paid =
                        row.paid >= row.rent &&
                        (!data.iptu_enabled || taxPending <= 0n) &&
                        condoPending <= 0n;
                      const overdue =
                        !paid && row.due_on !== null && row.due_on < today;
                      const waitingLabel = overdue ? "Vencido" : "Pendente";
                      const waitingColor = overdue
                        ? "finance-status-overdue"
                        : "finance-status-pending";
                      const canReceive =
                        operate &&
                        !row.cancelled &&
                        (row.paid < row.rent || collectTax || collectCondo);
                      return (
                        <tr key={row.lease_id}>
                          <td>
                            {row.due_on ? (
                              <time dateTime={row.due_on}>
                                {dateLabel(row.due_on)}
                              </time>
                            ) : (
                              "—"
                            )}
                          </td>
                          <th scope="row">
                            {row.tenant}
                            <small className="block font-normal">
                              {row.address || row.property}
                            </small>
                          </th>
                          <td>{money(row.paid)}</td>
                          <td>{money(row.interest)}</td>
                          <td>{money(row.received_subtotal)}</td>
                          <td>
                            {money(row.iptu_received)}
                            {row.iptu > 0n && row.iptu_destination && (
                              <small className="block">
                                {row.iptu_destination === "owner"
                                  ? "Guia paga pelo proprietário"
                                  : "Guia paga pela imobiliária"}
                              </small>
                            )}
                          </td>
                          <td>
                            {money(row.condo_received)}
                            {row.condo_expected > 0n &&
                              row.condo_destination && (
                                <small className="block">
                                  {row.condo_destination === "owner"
                                    ? "Guia paga pelo proprietário"
                                    : "Guia paga pela imobiliária"}
                                </small>
                              )}
                            {operate &&
                              row.condo_expected > 0n &&
                              !row.condo_destination && (
                                <Link
                                  className="finance-text-link block"
                                  href={
                                    "/cadastros/imoveis/" +
                                    row.property_id +
                                    "/editar"
                                  }
                                >
                                  Definir responsável
                                </Link>
                              )}
                          </td>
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
                            {percent.format(row.administration_bps / 10000)}
                            <small className="block">
                              {money(row.received_fee)}
                            </small>
                          </td>
                          <td>
                            {row.cancelled ? (
                              "Cancelado"
                            ) : (
                              <strong>{money(row.transfer)}</strong>
                            )}
                          </td>
                          <td>
                            {row.cancelled ? (
                              <span className="finance-status">Cancelado</span>
                            ) : paid ? (
                              operate && row.collected > 0n ? (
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
                                    condoAmount={
                                      collectCondo
                                        ? currencyField(condoPending)
                                        : undefined
                                    }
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
                  <tfoot className="finance-table-totals">
                    <tr>
                      <th scope="row" colSpan={2}>
                        Total
                      </th>
                      <td>{money(data.received_totals.rent)}</td>
                      <td>{money(data.received_totals.interest)}</td>
                      <td>{money(data.received_totals.subtotal)}</td>
                      <td>{money(data.received_totals.iptu)}</td>
                      <td>{money(data.received_totals.condo)}</td>
                      <td>{money(data.received_totals.expenses)}</td>
                      <td>{money(data.received_totals.fee)}</td>
                      <td>{money(data.received_totals.transfer)}</td>
                      <td />
                    </tr>
                  </tfoot>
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
          {data.later_payout_months.length > 0 && (
            <div className="mt-4 rounded-lg border border-border bg-card p-3 text-sm">
              <strong>
                Recebimentos destinados a repasses de meses posteriores
              </strong>
              <ul className="mt-2 grid gap-1">
                {data.later_payout_months.map((entry) => (
                  <li key={entry.month}>
                    <Link
                      className="finance-text-link"
                      href={path + "?mes=" + entry.month.slice(0, 7)}
                    >
                      {monthLabel(entry.month)}
                    </Link>
                    {" · "}
                    {money(entry.amount)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.late_receipts.length > 0 && (
            <div className="mt-4">
              <Section title="Recebimentos de meses anteriores">
                <div
                  className="finance-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Recebimentos de meses anteriores"
                >
                  <table className="finance-table">
                    <thead>
                      <tr>
                        <th scope="col">Competência de origem</th>
                        <th scope="col">Inquilino e endereço</th>
                        <th scope="col">Último recebimento</th>
                        <th scope="col">Aluguel</th>
                        <th scope="col">Multa/Juros</th>
                        <th scope="col">Subtotal</th>
                        <th scope="col">IPTU</th>
                        <th scope="col">Condomínio</th>
                        <th scope="col">Despesas</th>
                        <th scope="col">Taxa ADM</th>
                        <th scope="col">Valor repasse</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.late_receipts.map((row) => (
                        <tr key={row.reference_month + ":" + row.lease_id}>
                          <td>
                            <Link
                              className="finance-text-link"
                              href={
                                path + "?mes=" + row.reference_month.slice(0, 7)
                              }
                            >
                              {monthLabel(row.reference_month)}
                            </Link>
                          </td>
                          <th scope="row">
                            {row.tenant}
                            <small className="block font-normal">
                              {row.address}
                            </small>
                          </th>
                          <td>{dateLabel(row.received_on)}</td>
                          <td>{money(row.rent)}</td>
                          <td>{money(row.interest)}</td>
                          <td>{money(row.rent + row.interest)}</td>
                          <td>{money(row.iptu)}</td>
                          <td>{money(row.condo)}</td>
                          <td>{money(row.expenses)}</td>
                          <td>{money(row.fee)}</td>
                          <td>
                            <strong>{money(row.transfer)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="finance-table-totals">
                      <tr>
                        <th colSpan={3} scope="row">
                          Total
                        </th>
                        {(
                          [
                            "rent",
                            "interest",
                            "subtotal",
                            "iptu",
                            "condo",
                            "expenses",
                            "fee",
                            "transfer",
                          ] as const
                        ).map((field) => (
                          <td key={field}>
                            {money(
                              data.late_receipts.reduce(
                                (sum, row) =>
                                  sum +
                                  (field === "subtotal"
                                    ? row.rent + row.interest
                                    : row[field]),
                                0n,
                              ),
                            )}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {data.late_discounts.length > 0 && (
                  <div className="mt-4 text-sm">
                    <h3 className="font-semibold">
                      Adiantamentos de competências anteriores
                    </h3>
                    <ul className="mt-2 grid gap-1">
                      {data.late_discounts.map((discount) => (
                        <li
                          key={discount.id}
                          className="flex flex-wrap items-center justify-between gap-3"
                        >
                          <span>
                            {discount.description} ·{" "}
                            {monthLabel(discount.reference_month)}
                          </span>
                          <strong>{money(discount.amount)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Section>
            </div>
          )}
          {agreements.rows.length > 0 && (
            <div className="mt-4">
              <Section
                title="Acordos"
                subtitle="No lançamento do repasse, escolha quanto transferir de aluguel e de acordos."
              >
                <div
                  className="finance-table-wrap"
                  tabIndex={0}
                  role="region"
                  aria-label="Parcelas dos acordos"
                >
                  <table className="finance-table">
                    <thead>
                      <tr>
                        {agreements.columns.map((title) => (
                          <th key={title} scope="col">
                            {title}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {agreements.rows.map((row) => (
                        <tr key={row.id}>
                          {row.cells.map((value, index) => (
                            <td
                              key={agreements.columns[index]}
                              className={
                                index === 0
                                  ? "whitespace-pre-line"
                                  : "whitespace-nowrap"
                              }
                            >
                              {value}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="finance-table-totals">
                      <tr>
                        {agreements.totals.map((value, index) => (
                          <td key={agreements.columns[index]}>{value}</td>
                        ))}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Section>
            </div>
          )}
          <div className="mt-4">
            <OwnerDiscounts
              key={
                month +
                ":" +
                data.discounts
                  .map((item) => item.id + ":" + item.version)
                  .join(",")
              }
              owner={owner}
              month={month}
              page={page}
              expensePage={expensePage}
              items={data.discounts}
              operate={
                operate &&
                !(
                  payout?.active &&
                  payout.pending === 0 &&
                  payout.suggested <= 0n
                )
              }
              paidTotal={payout?.paid_total ?? 0n}
              payout={
                payout?.agreement_balance
                  ? availableTransfer(
                      payout.suggested,
                      payout.agreement_balance,
                    )
                  : (payout?.suggested ??
                    data.received_totals.transfer -
                      data.discounts.reduce(
                        (sum, item) => sum + item.amount,
                        0n,
                      ))
              }
            />
          </div>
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
