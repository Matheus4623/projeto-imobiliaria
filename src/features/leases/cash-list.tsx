import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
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
import {
  financeEntryHref,
  statuses,
  statusLabels,
} from "@/features/finance/model";
import { readLeaseCashList } from "./cash-data";

export type LeaseCashQuery = Record<string, string | string[] | undefined>;

export async function LeaseCashList({
  mode,
  query,
}: {
  mode: "advance" | "payout";
  query: LeaseCashQuery;
}) {
  const advance = mode === "advance";
  const path = "/financeiro/" + (advance ? "alugueis-antecipados" : "repasses");
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const month = resolveMonth(query.mes);
  const all = query.periodo === "todos";
  const basis = advance && query.base !== "competencia" ? "cash" : "competence";
  const stateOptions = statuses;
  const status = advance
    ? "confirmed"
    : typeof query.situacao === "string" &&
        stateOptions.some((state) => state === query.situacao)
      ? query.situacao
      : "";
  const page =
    typeof query.pagina === "string" && /^\d{1,6}$/.test(query.pagina)
      ? Math.min(100000, Math.max(1, Number(query.pagina)))
      : 1;
  const result = await readLeaseCashList(mode, {
    month: all ? null : month + "-01",
    basis,
    search,
    status,
    page,
  });
  if (!result)
    return (
      <Section
        title={
          advance
            ? "Aluguéis recebidos antecipadamente"
            : "Repasses a proprietários"
        }
      >
        <p>
          Esta instalação precisa da atualização do banco de dados para
          consultar estas operações.
        </p>
      </Section>
    );
  const pageLink = (target: number) =>
    path +
    "?" +
    new URLSearchParams({
      busca: search,
      mes: month,
      periodo: all ? "todos" : "mes",
      base: basis === "cash" ? "caixa" : "competencia",
      situacao: status,
      pagina: String(target),
      ...(advance ? {} : { historico: "1" }),
    });
  const label = (value: string) =>
    value === "confirmed"
      ? "Pago"
      : value === "reversed"
        ? "Estornado"
        : statusLabels[value as keyof typeof statusLabels];

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            {advance
              ? "Aluguéis recebidos antecipadamente"
              : "Repasses a proprietários"}
          </h1>
          <p>
            {advance
              ? "Consulte os aluguéis recebidos antes do mês de competência."
              : "Acompanhe os repasses vinculados a recebimentos de aluguel."}
          </p>
        </div>
      </div>
      {!advance && (
        <FinanceMetrics
          cards={[
            { label: "Repasse previsto", cents: result.expected },
            { label: "Repasse pago", cents: result.settled },
            {
              label: "Saldo a repassar",
              cents: result.expected - result.settled,
              tone: "finance-pending",
            },
          ]}
        />
      )}
      <Section
        title={advance ? "Recebimentos antecipados" : "Previsões de repasse"}
        subtitle={all ? "Todos os períodos" : monthLabel(month)}
      >
        <form
          action={path}
          className={"finance-filters" + (advance ? " advance-filters" : "")}
          aria-label="Filtrar operações de aluguel"
        >
          {!advance && <input type="hidden" name="historico" value="1" />}
          <Field label="Pesquisar" controlId="lease-cash-search">
            <Input
              id="lease-cash-search"
              name="busca"
              defaultValue={search}
              maxLength={120}
              placeholder="Proprietário, inquilino, imóvel ou contrato"
            />
          </Field>
          <Field label="Período" controlId="lease-cash-period">
            <FinanceSelect
              id="lease-cash-period"
              name="periodo"
              defaultValue={all ? "todos" : "mes"}
            >
              <option value="mes">Mês selecionado</option>
              <option value="todos">Todos os períodos</option>
            </FinanceSelect>
          </Field>
          <RentMonthPicker key={month} month={month} />
          {advance && (
            <Field label="Data de referência" controlId="lease-cash-basis">
              <FinanceSelect
                id="lease-cash-basis"
                name="base"
                defaultValue={basis === "cash" ? "caixa" : "competencia"}
              >
                <option value="caixa">Mês do recebimento</option>
                <option value="competencia">Mês de competência</option>
              </FinanceSelect>
            </Field>
          )}
          {!advance && (
            <Field label="Situação" controlId="lease-cash-status">
              <FinanceSelect
                id="lease-cash-status"
                name="situacao"
                defaultValue={status}
              >
                <option value="">Todas</option>
                {stateOptions.map((item) => (
                  <option key={item} value={item}>
                    {label(item)}
                  </option>
                ))}
              </FinanceSelect>
            </Field>
          )}
          <button
            type="submit"
            className={buttonVariants({
              variant: "outline",
              className: "finance-filter-button",
            })}
          >
            Filtrar
          </button>
        </form>
        {advance ? (
          <div
            className="finance-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Aluguéis recebidos antecipadamente"
          >
            <table className="finance-table">
              <thead>
                <tr>
                  <th scope="col">Vencimento</th>
                  <th scope="col">Inquilino</th>
                  <th scope="col">Proprietário</th>
                  <th scope="col">Forma de pagamento</th>
                  <th scope="col">Valor</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 text-center text-muted-foreground"
                    >
                      Nenhuma antecipação encontrada.
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row) => (
                    <tr key={row.source_id}>
                      <td>{dateLabel(row.due_on)}</td>
                      <td>{row.tenant_name}</td>
                      <td>{row.owner_name}</td>
                      <td>{row.payment_method}</td>
                      <td>{money(row.received)}</td>
                      <td>
                        <span className="finance-status finance-status-paid">
                          <i aria-hidden />
                          Pago
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="finance-table-totals">
                <tr>
                  <th scope="row" colSpan={4}>
                    Total
                  </th>
                  <td>{money(result.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : result.rows.length === 0 ? (
          <EmptyFinance
            title={
              advance
                ? "Nenhuma antecipação encontrada"
                : "Nenhum repasse encontrado"
            }
            text={
              advance
                ? "Um recebimento de aluguel confirmado antes da competência aparece nesta lista."
                : "Abra um recebimento confirmado no histórico de caixa do aluguel para criar uma previsão de repasse."
            }
          />
        ) : (
          <div
            className="finance-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Operações de aluguel"
          >
            <table className="finance-table">
              <thead>
                <tr>
                  <th scope="col">Contrato e imóvel</th>
                  <th scope="col">Proprietário</th>
                  <th scope="col">Competência</th>
                  <th scope="col">{advance ? "Recebimento" : "Vencimento"}</th>
                  <th scope="col">
                    {advance ? "Valor recebido" : "Valor previsto"}
                  </th>
                  {!advance && <th scope="col">Pago</th>}
                  <th scope="col">Situação</th>
                  <th scope="col">Lançamento</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.payout_entry ?? row.source_id}>
                    <td>
                      <Link
                        className="underline underline-offset-4"
                        href={"/cadastros/contratos/" + row.lease_id}
                      >
                        {row.lease_name}
                      </Link>
                      <div>
                        {row.property_name} · {row.tenant_name}
                      </div>
                    </td>
                    <td>{row.owner_name}</td>
                    <td>{monthLabel(row.reference_month)}</td>
                    <td>{dateLabel(advance ? row.occurred_on : row.due_on)}</td>
                    <td>
                      {money(advance ? row.received : (row.expected ?? 0n))}
                    </td>
                    {!advance && <td>{money(row.settled ?? 0n)}</td>}
                    <td>
                      {row.status === "confirmed" ||
                      row.status === "reversed" ? (
                        <span>
                          {label(row.status)}
                          {row.reversed_on &&
                            " · " + dateLabel(row.reversed_on)}
                        </span>
                      ) : row.expected === 0n && row.status === "completed" ? (
                        <span>Compensado integralmente</span>
                      ) : (
                        <StatusBadge status={row.status} />
                      )}
                    </td>
                    <td>
                      <Link
                        className="underline underline-offset-4"
                        href={financeEntryHref(
                          advance ? "inflow" : "outflow",
                          row.reference_month,
                          row.payout_entry ?? row.receipt_entry,
                        )}
                      >
                        {advance ? "Ver recebimento" : "Ver repasse"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav className="finance-pagination" aria-label="Páginas das operações">
          <span>
            {result.count} {result.count === 1 ? "registro" : "registros"}
          </span>
          <div>
            {page > 1 && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={pageLink(page - 1)}
              >
                Anterior
              </Link>
            )}
            {page * 15 < result.count && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={pageLink(page + 1)}
              >
                Próxima
              </Link>
            )}
          </div>
        </nav>
      </Section>
    </>
  );
}
