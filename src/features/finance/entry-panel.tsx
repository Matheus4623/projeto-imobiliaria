import { randomUUID } from "node:crypto";
import { CircleHelp, Clock3, ReceiptText } from "lucide-react";
import Link from "next/link";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import {
  EmptyFinance,
  Section,
  StatusBadge,
  Success,
} from "@/features/finance/components";
import { readFinanceEntry, readFinanceOptions } from "@/features/finance/data";
import { readLeaseOrigin } from "@/features/registry/data";
import { readLeasePayoutContext } from "@/features/leases/cash-data";
import { readOwnerExpenseContext } from "@/features/owner-expenses/data";
import {
  CorrectionForm,
  EntryForm,
  SettlementForm,
  PayablePaymentForm,
} from "@/features/finance/forms";
import {
  categoryKind,
  currencyField,
  financeEntryHref,
  type Direction,
  todayInBrazil,
  type FinanceSearch,
} from "@/features/finance/model";

const messages: Record<string, string> = {
  create: "Previsão cadastrada.",
  receive_now: "Entrada registrada no caixa.",
  pay_now: "Saída registrada no caixa.",
  edit: "Alterações salvas.",
  settle: "Movimentação confirmada no caixa.",
  cancel: "Previsão cancelada.",
  reverse: "Estorno registrado e saldo pendente atualizado.",
  repasse: "Previsão de repasse cadastrada.",
  "despesa-proprietario": "Despesa do proprietário cadastrada.",
};

export async function FinanceEntryPanel({
  id,
  query,
  direction,
  closeHref,
  payables = false,
}: {
  id: string;
  query: FinanceSearch;
  direction: Direction;
  closeHref: string;
  payables?: boolean;
}) {
  const [data, { membership }] = await Promise.all([
    readFinanceEntry(id),
    requirePermission("consult"),
  ]);
  if (!data || data.entry.direction !== direction) return null;
  const { entry, movements } = data;
  const writable =
    can(membership.role, "operate") && entry.status !== "cancelled";
  const [options, lease, payoutContext, ownerExpense] = await Promise.all([
    writable ? readFinanceOptions() : [],
    readLeaseOrigin(id),
    readLeasePayoutContext(id),
    readOwnerExpenseContext(id),
  ]);
  const expenseDiscounts = ownerExpense.deductions.reduce(
    (sum, item) => sum + item.amount,
    0n,
  );
  const fullyOffset =
    entry.expected === 0n &&
    expenseDiscounts > 0n &&
    entry.status !== "cancelled";
  const banks = options.filter(
    (item) => item.active && item.kind === "bank_account",
  );
  const methods = options.filter(
    (item) => item.active && item.kind === "payment_method",
  );
  const today = todayInBrazil();
  const pending =
    entry.status === "cancelled" ? 0n : entry.expected - entry.settled;
  const reversed = new Set(
    movements.flatMap((movement) =>
      movement.reverses_id ? [movement.reverses_id] : [],
    ),
  );
  const inflow = entry.direction === "inflow";
  const success =
    typeof query.salvo === "string" && Object.hasOwn(messages, query.salvo)
      ? messages[query.salvo]
      : null;

  return (
    <div id="movimento" className="surface finance-section">
      <div className="page-heading finance-heading">
        <div>
          <h2 className="text-lg font-semibold">{entry.description}</h2>
          {lease && (
            <p>
              Contrato{" "}
              <Link
                className="underline underline-offset-4"
                href={"/cadastros/contratos/" + lease.id}
              >
                {lease.name}
              </Link>
            </p>
          )}
          {payoutContext.receipt_entry && (
            <p>
              <Link
                className="finance-text-link"
                href={financeEntryHref(
                  "inflow",
                  entry.reference_month,
                  payoutContext.receipt_entry,
                )}
              >
                Ver recebimento de origem
              </Link>
            </p>
          )}
          <p>
            {ownerExpense.expense
              ? "Despesa do proprietário · " + ownerExpense.expense.owner
              : entry.category_name}{" "}
            · {monthLabel(entry.reference_month)}
          </p>
        </div>
        <Link href={closeHref} className="finance-text-link">
          Fechar
        </Link>
        {fullyOffset ? (
          <span className="finance-status">Compensado integralmente</span>
        ) : (
          <StatusBadge status={entry.status} />
        )}
      </div>
      {success && <Success>{success}</Success>}
      {ownerExpense.expense && (
        <Section title="Despesa do proprietário">
          <p className="text-sm">
            <Link
              className="finance-text-link"
              href={"/cadastros/proprietarios/" + ownerExpense.expense.owner_id}
            >
              {ownerExpense.expense.owner}
            </Link>
            {" · "}
            <Link
              className="finance-text-link"
              href={"/cadastros/imoveis/" + ownerExpense.expense.property_id}
            >
              {ownerExpense.expense.property}
            </Link>
          </p>
          <p className="text-sm">
            Vinculado a repasses {money(ownerExpense.expense.deducted)} ·
            Disponível para desconto {money(ownerExpense.expense.remaining)}
          </p>
        </Section>
      )}
      {ownerExpense.deductions.length > 0 && (
        <Section title="Despesas descontadas do repasse">
          <ul className="grid gap-2 text-sm">
            {ownerExpense.deductions.map((item) => (
              <li key={item.id}>
                <span>{item.description}</span> · {money(item.amount)}
              </li>
            ))}
          </ul>
          <p className="text-sm">
            Repasse bruto {money(entry.expected + expenseDiscounts)} · Descontos{" "}
            {money(expenseDiscounts)} ·{" "}
            <strong>Repasse líquido {money(entry.expected)}</strong>
          </p>
        </Section>
      )}
      <div className="finance-detail-grid">
        <div className="finance-detail-main">
          {writable && pending > 0n && (
            <Section
              title={inflow ? "Registrar recebimento" : "Registrar pagamento"}
              subtitle="Informe o valor que passou pela conta. Pagamentos e recebimentos parciais mantêm o restante em aberto."
            >
              {(payables || entry.recurring_id) && !inflow ? (
                <PayablePaymentForm
                  requestId={randomUUID()}
                  entryId={entry.id}
                  amount={pending}
                  today={today}
                />
              ) : banks.length > 0 && methods.length > 0 ? (
                <SettlementForm
                  requestId={randomUUID()}
                  id={entry.id}
                  direction={entry.direction}
                  amount={currencyField(pending)}
                  today={today}
                  banks={banks}
                  methods={methods}
                  bank={
                    banks.find((item) => item.id === entry.default_bank_id)?.id
                  }
                  method={
                    methods.find((item) => item.id === entry.default_method_id)
                      ?.id
                  }
                />
              ) : (
                <p className="finance-access-note">
                  Para confirmar, um administrador precisa ativar{" "}
                  {banks.length === 0 && (
                    <Link href="/financeiro/contas-bancarias">
                      uma conta bancária
                    </Link>
                  )}
                  {banks.length === 0 && methods.length === 0 && " e "}
                  {methods.length === 0 && (
                    <Link href="/configuracoes">uma forma de pagamento</Link>
                  )}
                  .
                </p>
              )}
            </Section>
          )}
          <Section
            title="Histórico de caixa"
            subtitle="Confirmações e estornos vinculados a este lançamento."
            icon={<Clock3 size={17} aria-hidden="true" />}
          >
            {movements.length === 0 ? (
              <EmptyFinance
                title="Nenhuma movimentação confirmada"
                text="Os valores confirmados aparecerão aqui com a data e a conta utilizadas."
              />
            ) : (
              <ul className="finance-history">
                {movements.map((item) => {
                  const isReversal = item.reverses_id !== null;
                  const payouts = payoutContext.payouts.filter(
                    (payout) => payout.source_id === item.id,
                  );
                  const anticipado =
                    lease &&
                    !isReversal &&
                    item.direction === "inflow" &&
                    item.occurred_on < entry.reference_month;
                  return (
                    <li key={item.id}>
                      <div className="finance-history-row">
                        <div>
                          <strong>
                            {isReversal
                              ? "Estorno"
                              : inflow
                                ? "Recebimento"
                                : "Pagamento"}
                          </strong>
                          {reversed.has(item.id) && (
                            <span className="finance-status finance-status-cancelled">
                              Estornado
                            </span>
                          )}
                          {anticipado && (
                            <span className="finance-status">
                              Antecipado · {monthLabel(entry.reference_month)}
                            </span>
                          )}
                          <p>
                            {dateLabel(item.occurred_on)} · {item.bank_account}{" "}
                            · {item.payment_method}
                          </p>
                          {item.reason && (
                            <p>Motivo do estorno · {item.reason}</p>
                          )}
                        </div>
                        <strong
                          className={
                            item.direction === "inflow"
                              ? "movement-inflow"
                              : "movement-outflow"
                          }
                        >
                          {money(
                            item.direction === "inflow"
                              ? item.amount
                              : -item.amount,
                          )}
                        </strong>
                      </div>
                      {payouts.length > 0 && (
                        <ul className="mt-2 grid gap-2 text-sm">
                          {payouts.map((payout) => (
                            <li
                              key={payout.entry_id}
                              className="flex flex-wrap items-center gap-2"
                            >
                              <Link
                                className="finance-text-link"
                                href={financeEntryHref(
                                  "outflow",
                                  entry.reference_month,
                                  payout.entry_id,
                                )}
                              >
                                Repasse de {money(payout.expected)}
                              </Link>
                              <StatusBadge status={payout.status} />
                            </li>
                          ))}
                        </ul>
                      )}

                      {writable && !isReversal && !reversed.has(item.id) && (
                        <details className="finance-disclosure finance-history-disclosure">
                          <summary>Estornar movimentação</summary>
                          <p>
                            O estorno registra uma movimentação no sentido
                            inverso e reabre o valor estornado.
                          </p>
                          <CorrectionForm
                            requestId={randomUUID()}
                            payables={payables}
                            id={entry.id}
                            today={today}
                            movement={{ id: item.id, date: item.occurred_on }}
                          />
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        </div>
        <div className="finance-detail-aside">
          <Section
            title="Dados da previsão"
            icon={<ReceiptText size={17} aria-hidden="true" />}
          >
            <dl className="finance-details">
              <div>
                <dt>Vencimento</dt>
                <dd>{dateLabel(entry.due_on)}</dd>
              </div>
              <div>
                <dt>Competência</dt>
                <dd>{monthLabel(entry.reference_month)}</dd>
              </div>
              <div>
                <dt>Centro de custo</dt>
                <dd>{entry.cost_center_name ?? "—"}</dd>
              </div>
              {entry.recurring_id && (
                <div>
                  <dt>Origem</dt>
                  <dd>
                    <Link
                      className="finance-text-link"
                      href={
                        (payables
                          ? "/financeiro/contas-a-pagar?periodo=todos&status=not_cancelled&recorrencia="
                          : "/financeiro/saidas?periodo=todos&recorrencia=") +
                        entry.recurring_id
                      }
                    >
                      Despesa recorrente
                    </Link>
                  </dd>
                </div>
              )}
              <div>
                <dt>{inflow ? "Pagador" : "Fornecedor ou beneficiário"}</dt>
                <dd>{entry.counterparty ?? "—"}</dd>
              </div>
              {entry.cancellation_reason && (
                <div>
                  <dt>Motivo do cancelamento</dt>
                  <dd className="finance-notes">{entry.cancellation_reason}</dd>
                </div>
              )}
              {entry.notes && (
                <div>
                  <dt>Observações</dt>
                  <dd className="finance-notes">{entry.notes}</dd>
                </div>
              )}
            </dl>
            {writable && !fullyOffset && (
              <details className="finance-disclosure">
                <summary>Editar previsão</summary>
                <EntryForm
                  requestId={randomUUID()}
                  payables={payables}
                  direction={entry.direction}
                  dueOn={entry.due_on}
                  month={entry.reference_month.slice(0, 7)}
                  categories={options.filter(
                    (item) =>
                      item.kind === categoryKind(entry.direction) &&
                      (item.active || item.id === entry.category_id),
                  )}
                  centers={options.filter(
                    (item) =>
                      item.kind === "cost_center" &&
                      (item.active || item.id === entry.cost_center_id),
                  )}
                  entry={{
                    id: entry.id,
                    version: entry.version,
                    description: entry.description,
                    expected: currencyField(entry.expected),
                    dueOn: entry.due_on,
                    month: entry.reference_month.slice(0, 7),
                    category: entry.category_id,
                    center: entry.cost_center_id ?? "",
                    counterparty: entry.counterparty ?? "",
                    notes: entry.notes ?? "",
                  }}
                />
              </details>
            )}
            {writable && entry.settled === 0n && (
              <details className="finance-disclosure finance-cancel">
                <summary>Cancelar previsão</summary>
                <p>
                  O lançamento ficará marcado como cancelado. O histórico será
                  preservado.
                </p>
                <CorrectionForm
                  requestId={randomUUID()}
                  payables={payables}
                  id={entry.id}
                  today={today}
                />
              </details>
            )}
          </Section>
          <div className="dashboard-footnote">
            <CircleHelp size={16} aria-hidden="true" />
            <span>
              A competência organiza a previsão. A data da movimentação
              determina o mês de caixa.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
