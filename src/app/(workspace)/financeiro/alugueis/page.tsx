import Link from "next/link";
import type { ReactNode } from "react";
import {
  dateLabel,
  monthLabel,
  resolveMonth,
} from "@/features/dashboard/period";
import { EmptyFinance, Section } from "@/features/finance/components";
import { readOwnerRentList } from "@/features/owner-rents/data";
import {
  pageNumber,
  RentFilter,
  RentPagination,
  rentsPath,
} from "@/features/owner-rents/navigation";

function ProgressBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "paid" | "pending" | "overdue";
}) {
  return (
    <span
      className={
        "finance-status " + (tone === "neutral" ? "" : "finance-status-" + tone)
      }
    >
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

const reportStates = {
  not_sent: { label: "Não enviado", tone: "neutral" },
  sent: { label: "Enviado", tone: "paid" },
  outdated: { label: "Atualizar envio", tone: "pending" },
  failed: { label: "Falha no envio", tone: "overdue" },
  unconfirmed: { label: "Sem confirmação", tone: "pending" },
} as const;

export const metadata = { title: "Aluguéis por proprietário" };

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function OwnerRentsPage({ searchParams }: Props) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const page = pageNumber(query.pagina);
  const data = await readOwnerRentList(month, search, page);

  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Aluguéis por proprietário</h1>
          <p>
            Acompanhe os recebimentos, repasses e relatórios da competência.
          </p>
        </div>
      </div>
      <RentFilter path={rentsPath} month={month} search={search} />
      <Section title="Proprietários" subtitle={monthLabel(month)}>
        {!data ? (
          <p>Atualize o banco de dados para consultar os aluguéis.</p>
        ) : (
          <>
            {data.rows.length === 0 ? (
              <EmptyFinance
                title="Nenhum proprietário encontrado"
                text="Consulte os filtros ou cadastre um proprietário."
              />
            ) : (
              <div
                className="finance-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Aluguéis por proprietário"
              >
                <table className="finance-table">
                  <thead>
                    <tr>
                      <th scope="col">Proprietário</th>
                      <th scope="col">Recebimentos</th>
                      <th scope="col">Repasse</th>
                      <th scope="col">Relatório do mês</th>
                      <th scope="col">Vencidos anteriores</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((owner) => {
                      const paidCount = Math.max(
                        0,
                        owner.tenancies - owner.payment_pending,
                      );
                      const report = reportStates[owner.report_status];
                      return (
                        <tr key={owner.id}>
                          <th scope="row">
                            <Link
                              className="finance-text-link"
                              href={
                                rentsPath + "/" + owner.id + "?mes=" + month
                              }
                            >
                              {owner.name}
                            </Link>
                          </th>
                          <td>
                            {owner.tenancies > 0 ? (
                              <div className="grid gap-1">
                                <ProgressBadge
                                  tone={
                                    owner.payment_pending === 0
                                      ? "paid"
                                      : "pending"
                                  }
                                >
                                  {owner.payment_pending === 0
                                    ? "Todos pagos"
                                    : "Pendente"}
                                </ProgressBadge>
                                <small className="text-muted-foreground">
                                  {paidCount} de {owner.tenancies}{" "}
                                  {owner.tenancies === 1
                                    ? "aluguel pago"
                                    : "aluguéis pagos"}
                                </small>
                              </div>
                            ) : (
                              <ProgressBadge>Sem aluguéis</ProgressBadge>
                            )}
                          </td>
                          <td>
                            <div className="grid gap-1">
                              {owner.payout_paid ? (
                                <ProgressBadge
                                  tone={
                                    owner.payout_pending ? "pending" : "paid"
                                  }
                                >
                                  {owner.payout_pending
                                    ? "Repasse parcial"
                                    : "Repassado"}
                                </ProgressBadge>
                              ) : owner.payout_legacy ? (
                                <ProgressBadge>
                                  Repasse individual
                                </ProgressBadge>
                              ) : owner.payout_pending ? (
                                <ProgressBadge tone="pending">
                                  Pendente
                                </ProgressBadge>
                              ) : (
                                <ProgressBadge>
                                  {owner.payment_pending > 0
                                    ? "Aguardando recebimento"
                                    : "Sem saldo a repassar"}
                                </ProgressBadge>
                              )}
                              {owner.payout_paid && owner.payout_date && (
                                <small className="text-muted-foreground">
                                  {dateLabel(owner.payout_date)}
                                </small>
                              )}
                              {owner.payout_paid &&
                                !owner.payout_pending &&
                                owner.payment_pending > 0 && (
                                  <small className="text-muted-foreground">
                                    Dos valores recebidos
                                  </small>
                                )}
                            </div>
                          </td>
                          <td>
                            <div className="grid gap-1">
                              <ProgressBadge tone={report.tone}>
                                {report.label}
                              </ProgressBadge>
                              {owner.report_date && (
                                <small className="text-muted-foreground">
                                  {dateLabel(owner.report_date)}
                                </small>
                              )}
                            </div>
                          </td>
                          <td>
                            {owner.overdue_count > 0 && owner.overdue_month ? (
                              <div className="grid gap-1">
                                <Link
                                  className="finance-status finance-status-overdue"
                                  href={
                                    rentsPath + "/" + owner.id + "?mes=" + month
                                  }
                                >
                                  <i aria-hidden="true" />
                                  {owner.overdue_count}{" "}
                                  {owner.overdue_count === 1
                                    ? "vencido"
                                    : "vencidos"}
                                </Link>
                                <small className="text-muted-foreground">
                                  {monthLabel(owner.overdue_month)}
                                </small>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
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
              label="Páginas de proprietários"
              page={page}
              pageSize={20}
              count={data.count}
              href={(target) =>
                rentsPath +
                "?" +
                new URLSearchParams({
                  mes: month,
                  busca: search,
                  pagina: String(target),
                })
              }
            />
          </>
        )}
      </Section>
    </>
  );
}
