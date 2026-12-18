import { randomUUID } from "node:crypto";
import { CalendarDays, Repeat2 } from "lucide-react";
import Link from "next/link";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { buttonVariants } from "@/components/ui/button";
import { money, monthLabel, resolveMonth } from "@/features/dashboard/period";
import { EmptyFinance, Section, Success } from "@/features/finance/components";
import {
  readFinanceOptions,
  readFinanceRecurring,
} from "@/features/finance/data";
import {
  GenerateRecurringForm,
  RecurringForm,
  ToggleRecurringForm,
} from "@/features/finance/forms";
import { intervalLabel, type FinanceSearch } from "@/features/finance/model";

export const metadata = { title: "Despesas fixas" };

export default async function RecurringExpensesPage({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  const [query, { membership }, options, entries] = await Promise.all([
    searchParams,
    requirePermission("consult"),
    readFinanceOptions(),
    readFinanceRecurring(),
  ]);
  const writable = can(membership.role, "operate");
  const month = resolveMonth(query.mes);
  const editing =
    writable && entries.find((entry) => entry.id === query.editar);
  const generated =
    typeof query.geradas === "string" && /^\d{1,8}$/.test(query.geradas)
      ? Number(query.geradas)
      : null;

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Despesas fixas</h1>
          <p>
            Configure despesas recorrentes e acompanhe as previsões geradas.
          </p>
        </div>
        {writable && (
          <Link
            href="/financeiro/despesas-fixas?novo=1#formulario"
            className={buttonVariants()}
          >
            Nova despesa recorrente
          </Link>
        )}
      </div>
      {query.salvo === "modelo" && (
        <Success>
          Recorrência salva. As próximas previsões elegíveis foram geradas.
        </Success>
      )}
      {query.salvo === "situacao" && (
        <Success>Situação da recorrência atualizada.</Success>
      )}
      {generated !== null && (
        <Success>
          {generated === 0
            ? "Nenhuma nova previsão neste mês."
            : generated +
              (generated === 1 ? " previsão gerada." : " previsões geradas.")}
        </Success>
      )}
      <div className="finance-detail-grid">
        <Section
          title="Despesas recorrentes"
          icon={<Repeat2 size={17} aria-hidden="true" />}
        >
          {entries.length === 0 ? (
            <EmptyFinance
              title="Nenhuma despesa recorrente"
              text="Cadastre uma despesa para gerar as próximas previsões de pagamento."
            />
          ) : (
            <ul className="finance-history">
              {entries.map((entry) => (
                <li key={entry.id}>
                  <div className="finance-history-row">
                    <div>
                      <strong>{entry.description}</strong>
                      <span
                        className={
                          "finance-status " +
                          (entry.active
                            ? "finance-status-completed"
                            : "finance-status-cancelled")
                        }
                      >
                        {entry.active ? "Ativa" : "Pausada"}
                      </span>
                      <p>
                        {entry.category_name} ·{" "}
                        {intervalLabel(entry.interval_months)} · Dia{" "}
                        {entry.due_day}
                      </p>
                      <p>
                        Desde {monthLabel(entry.start_month)}
                        {entry.end_month
                          ? " até " + monthLabel(entry.end_month)
                          : ""}
                      </p>
                    </div>
                    <strong>{money(entry.expected)}</strong>
                  </div>
                  <div className="finance-recurring-actions">
                    <Link
                      href={
                        "/financeiro/saidas?periodo=todos&recorrencia=" +
                        entry.id
                      }
                      className="finance-text-link"
                    >
                      Ver lançamentos
                    </Link>
                    {writable && (
                      <>
                        <Link
                          href={
                            "/financeiro/despesas-fixas?editar=" +
                            entry.id +
                            "#formulario"
                          }
                          className="finance-text-link"
                        >
                          Editar
                        </Link>
                        <ToggleRecurringForm
                          requestId={randomUUID()}
                          entry={entry}
                        />
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        {writable && (
          <Section
            title="Gerar para um mês"
            subtitle="Gere as previsões de um período adicional. Registros existentes são preservados."
            icon={<CalendarDays size={17} aria-hidden="true" />}
          >
            <GenerateRecurringForm requestId={randomUUID()} month={month} />
          </Section>
        )}
      </div>
      {writable && (query.novo === "1" || editing) && (
        <div
          className="finance-single finance-recurring-editor"
          id="formulario"
        >
          <Section
            title={
              editing ? "Editar despesa recorrente" : "Nova despesa recorrente"
            }
            subtitle="Ao salvar, o sistema gera previsões elegíveis para até 12 meses. O caixa muda após cada confirmação."
          >
            <RecurringForm
              key={editing ? editing.id : "new"}
              requestId={randomUUID()}
              options={options}
              month={month}
              entry={editing || undefined}
            />
          </Section>
        </div>
      )}
    </>
  );
}
