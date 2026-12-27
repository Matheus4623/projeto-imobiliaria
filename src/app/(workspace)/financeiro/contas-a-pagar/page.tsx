import { randomUUID } from "node:crypto";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Repeat2,
} from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import { Section, Success } from "@/features/finance/components";
import {
  readFinanceOptions,
  readFinanceRecurring,
  readPayables,
} from "@/features/finance/data";
import { FinanceEntryPanel } from "@/features/finance/entry-panel";
import { PayableStatusSelect } from "@/features/finance/payable-status-select";
import {
  GenerateRecurringForm,
  PayableCreateForm,
  PayablePaymentForm,
  RecurringForm,
  ToggleRecurringForm,
} from "@/features/finance/forms";
import {
  intervalLabel,
  payableFilters,
  payableGroups,
  payableGroupForCategory,
  todayInBrazil,
  type FinanceSearch,
  type FinanceStatus,
  type PayableFilters,
} from "@/features/finance/model";

export const metadata = { title: "Contas a pagar" };
const path = "/financeiro/contas-a-pagar";
const labels: Record<FinanceStatus, string> = {
  completed: "Pago",
  pending: "Pendente",
  partial: "Parcial",
  overdue: "Vencido",
  cancelled: "Cancelado",
};

function href(
  filters: PayableFilters,
  changes: Record<string, string | number | undefined> = {},
) {
  const query = new URLSearchParams({
    mes: filters.month,
    periodo: filters.period,
    status: filters.status,
  });
  query.set("tipo", filters.kind || "todas");
  if (filters.category) query.set("categoria", filters.category);
  if (filters.q) query.set("q", filters.q);
  if (filters.recurring) query.set("recorrencia", filters.recurring);
  if (filters.page > 1) query.set("pagina", String(filters.page));
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) query.delete(key);
    else query.set(key, String(value));
  }
  return path + "?" + query;
}

function PaymentBadge({ status }: { status: FinanceStatus }) {
  return (
    <span className={"finance-status finance-status-" + status}>
      <i aria-hidden="true" />
      {labels[status]}
    </span>
  );
}

export default async function PayablesPage({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  const query = await searchParams;
  const filters = payableFilters(query);
  const { supabase, membership } = await requirePermission("consult");
  const writable = can(membership.role, "operate");
  if (writable && filters.kind !== "avulsas") {
    const { error } = await supabase.rpc("finance_ensure_recurring_month", {
      p_org: membership.organization.id,
      p_month: filters.month + "-01",
    });
    if (error) throw new Error("Não foi possível atualizar as despesas fixas.");
  }
  const [options, models, data] = await Promise.all([
    readFinanceOptions(),
    readFinanceRecurring(),
    readPayables(filters),
  ]);
  const fixed = filters.kind === "gran-sul";
  const vanilson = filters.kind === "vanilson";
  const title = filters.kind
    ? payableGroups[filters.kind]
    : "Todas as despesas";
  const defaultType =
    filters.kind === "avulsas" || vanilson ? "avulsa" : "fixa";
  const createTitle = vanilson
    ? "Nova despesa Vanilson"
    : defaultType === "avulsa"
      ? "Nova despesa avulsa"
      : "Nova despesa fixa";
  const categoryName = filters.kind ? payableGroups[filters.kind] : undefined;
  const groupOptions = options.filter(
    (option) =>
      option.kind !== "expense_category" ||
      !categoryName ||
      option.name === categoryName,
  );
  const visibleModels = models.filter(
    (model) =>
      !categoryName ||
      options.find((option) => option.id === model.category_id)?.name ===
        categoryName,
  );
  const today = todayInBrazil();
  const editing = writable && models.find((model) => model.id === query.editar);
  const editor = writable && (query.novo === "1" || editing);
  const selected = z.uuid().safeParse(query.movimento).data;
  const generated =
    typeof query.geradas === "string" && /^\d{1,8}$/.test(query.geradas)
      ? Number(query.geradas)
      : null;
  const modelById = new Map(models.map((model) => [model.id, model]));
  const categories = groupOptions.filter(
    (item) => item.kind === "expense_category",
  );

  const pageCount = Math.max(1, Math.ceil(data.totals.count / 15));
  const success: Record<string, string> = {
    modelo: "Despesa fixa salva.",
    situacao: "Situação da recorrência atualizada.",
    pagamento: "Pagamento registrado.",
    create: "Despesa cadastrada.",
    edit: "Alterações salvas.",
    reverse: "Estorno registrado.",
    cancel: "Despesa cancelada.",
  };

  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Contas a pagar</h1>
          <p>{title}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {writable && (
            <Link
              href={
                href(filters, {
                  novo: 1,
                  tipoCadastro: defaultType,
                }) + "#formulario"
              }
              className={buttonVariants()}
            >
              <Plus aria-hidden="true" />
              {createTitle}
            </Link>
          )}
        </div>
      </div>
      <nav
        aria-label="Categorias de contas a pagar"
        className="mb-4 flex flex-wrap gap-2"
      >
        {Object.entries(payableGroups).map(([group, label]) => (
          <Link
            key={group}
            className={buttonVariants({
              variant: filters.kind === group ? "default" : "outline",
            })}
            href={href(filters, {
              tipo: group,
              pagina: undefined,
              recorrencia: undefined,
              categoria: undefined,
              q: undefined,
            })}
          >
            {label}
          </Link>
        ))}
      </nav>
      {typeof query.salvo === "string" &&
        Object.hasOwn(success, query.salvo) && (
          <Success>{success[query.salvo]}</Success>
        )}
      {generated !== null && (
        <Success>
          {generated === 0
            ? "Nenhuma nova previsão neste mês."
            : generated +
              (generated === 1 ? " previsão gerada." : " previsões geradas.")}
        </Success>
      )}
      {editor && (
        <div className="finance-single mb-4" id="formulario">
          <Section title={editing ? "Editar despesa fixa" : createTitle}>
            {editing ? (
              <RecurringForm
                key={editing.id}
                requestId={randomUUID()}
                options={groupOptions}
                month={filters.month}
                entry={editing}
              />
            ) : (
              <PayableCreateForm
                key={filters.month + ":" + filters.kind}
                requestId={randomUUID()}
                options={groupOptions}
                month={filters.month}
                today={today}
                initialType={defaultType}
                lockedType={vanilson || !filters.kind ? undefined : defaultType}
              />
            )}
            <div className="mt-3 flex justify-end">
              <Link href={href(filters)} className="finance-text-link">
                Fechar
              </Link>
            </div>
          </Section>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <form
          action={path}
          className="flex flex-wrap items-end gap-3"
          aria-label="Filtrar contas a pagar"
        >
          <RentMonthPicker key={filters.month} month={filters.month} />
          <input type="hidden" name="tipo" value={filters.kind || "todas"} />
          <input type="hidden" name="periodo" value={filters.period} />
          <input type="hidden" name="status" value={filters.status} />
          {filters.recurring && (
            <input type="hidden" name="recorrencia" value={filters.recurring} />
          )}
          {filters.q && <input type="hidden" name="q" value={filters.q} />}
          {filters.category && (
            <input type="hidden" name="categoria" value={filters.category} />
          )}
        </form>
        <PayableStatusSelect
          status={filters.status}
          options={[
            ["Todas", "not_cancelled", "mes"],
            ["Pendentes", "open", "mes-e-vencidos"],
            ["Pagas", "completed", "mes"],
            ["Vencidas", "overdue", "mes-e-vencidos"],
          ].map(([label, status, period]) => ({
            label,
            value: status,
            href: href(filters, {
              status,
              periodo: filters.allPeriods ? "todos" : period,
              pagina: undefined,
            }),
          }))}
          currentLabel={labels[filters.status as FinanceStatus]}
        />
      </div>
      <section className="surface finance-section">
        <div className="section-heading">
          <div>
            <h2>{title}</h2>
            {filters.allPeriods && <p>Todos os períodos</p>}
          </div>
          {data.rows.length > 0 && (
            <a
              className={buttonVariants({ variant: "outline", size: "sm" })}
              href={href(filters).replace(path + "?", path + "/exportar?")}
            >
              Exportar página
            </a>
          )}
        </div>
        <details className="mb-3">
          <summary className="cursor-pointer text-sm text-muted-foreground">
            Mais filtros
          </summary>
          <form
            action={path}
            className="payables-filters"
            aria-label="Filtros adicionais de contas a pagar"
          >
            <input type="hidden" name="mes" value={filters.month} />
            <input type="hidden" name="tipo" value={filters.kind || "todas"} />
            <input type="hidden" name="status" value={filters.status} />
            {filters.recurring && (
              <input
                type="hidden"
                name="recorrencia"
                value={filters.recurring}
              />
            )}
            <div className="finance-field">
              <label htmlFor="payables-q">Pesquisar</label>
              <Input
                id="payables-q"
                name="q"
                defaultValue={filters.q}
                maxLength={100}
              />
            </div>
            <div className="finance-field">
              <label htmlFor="payables-periodo">Período</label>
              <select
                className="finance-select"
                id="payables-periodo"
                name="periodo"
                defaultValue={filters.period}
              >
                <option value="mes-e-vencidos">
                  Mês e vencidos anteriores
                </option>
                <option value="mes">Mês selecionado</option>
                <option value="todos">Todos os períodos</option>
              </select>
            </div>
            <div className="finance-field">
              <label htmlFor="payables-categoria">Categoria</label>
              <select
                className="finance-select"
                id="payables-categoria"
                name="categoria"
                defaultValue={filters.category}
              >
                <option value="">Todas</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className={buttonVariants({ variant: "outline" })}
            >
              Filtrar
            </button>
          </form>
        </details>
        {filters.recurring && (
          <Link
            className="finance-text-link mt-2 inline-block"
            href={href(filters, { recorrencia: undefined, pagina: undefined })}
          >
            Limpar filtro da recorrência
          </Link>
        )}
        <div className="finance-table-wrap">
          <table className="finance-table fixed-expense-table">
            <thead>
              <tr>
                <th scope="col">Vencimento</th>
                <th scope="col">Descrição</th>
                <th scope="col">Valor</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center text-muted-foreground">
                    Nenhuma despesa encontrada.
                  </td>
                </tr>
              )}
              {data.rows.map((row) => {
                const model = row.recurring_id
                  ? modelById.get(row.recurring_id)
                  : undefined;
                const pending =
                  row.status === "cancelled" ? 0n : row.expected - row.settled;
                return (
                  <tr key={row.id}>
                    <td>{dateLabel(row.due_on)}</td>
                    <td className="fixed-expense-description">
                      <div className="flex items-center gap-2">
                        <Link
                          className="finance-text-link font-medium"
                          href={
                            href(filters, { movimento: row.id }) + "#movimento"
                          }
                        >
                          {row.description}
                        </Link>
                        {writable && model && (
                          <Link
                            className={buttonVariants({
                              variant: "ghost",
                              size: "icon",
                            })}
                            href={
                              href(filters, { editar: model.id }) +
                              "#formulario"
                            }
                            aria-label={
                              "Editar recorrência de " + row.description
                            }
                            title="Editar recorrência"
                          >
                            <Pencil aria-hidden="true" />
                          </Link>
                        )}
                      </div>
                      {vanilson && (
                        <small>
                          {row.recurring_id ? "Fixa (recorrente)" : "Avulsa"}
                        </small>
                      )}
                    </td>
                    <td>{money(row.expected)}</td>
                    <td>
                      {writable && pending > 0n ? (
                        <details className="fixed-expense-payment">
                          <summary
                            aria-label={
                              "Lançar pagamento de " + row.description
                            }
                          >
                            <PaymentBadge status={row.status} />
                            <ChevronDown size={14} aria-hidden="true" />
                          </summary>
                          <PayablePaymentForm
                            requestId={randomUUID()}
                            entryId={row.id}
                            amount={pending}
                            today={today}
                          />
                        </details>
                      ) : (
                        <PaymentBadge status={row.status} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="finance-table-totals">
              <tr>
                <th scope="row" colSpan={2}>
                  {fixed
                    ? "Total Gran Sul"
                    : vanilson
                      ? "Total Vanilson"
                      : "Total"}
                </th>
                <td>{money(data.totals.expected)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        {pageCount > 1 && (
          <nav
            aria-label="Páginas das contas a pagar"
            className="mt-4 flex items-center gap-2 text-sm"
          >
            <span>
              Página {data.page} de {pageCount}
            </span>
            {data.page > 1 && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={href(filters, { pagina: data.page - 1 })}
              >
                <ChevronLeft aria-hidden="true" /> Anterior
              </Link>
            )}
            {data.page < pageCount && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={href(filters, { pagina: data.page + 1 })}
              >
                Próxima <ChevronRight aria-hidden="true" />
              </Link>
            )}
          </nav>
        )}
      </section>
      {selected && (
        <div className="mt-4">
          <FinanceEntryPanel
            id={selected}
            direction="outflow"
            query={query}
            closeHref={href(filters)}
            payables
          />
        </div>
      )}
      {filters.kind !== "avulsas" && (
        <details
          className="surface finance-section mt-4"
          open={query.gerenciar === "1"}
        >
          <summary className="flex cursor-pointer items-center gap-2 font-semibold list-none">
            <Repeat2 size={17} aria-hidden="true" /> Gerenciar despesas fixas (
            {visibleModels.length}){" "}
            <ChevronDown size={16} aria-hidden="true" className="ml-auto" />
          </summary>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              Recorrências cadastradas e geração de previsões para{" "}
              {monthLabel(filters.month)}.
            </p>
            {writable && (
              <GenerateRecurringForm
                requestId={randomUUID()}
                month={filters.month}
                group={filters.kind || "todas"}
              />
            )}
          </div>
          {visibleModels.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              Nenhuma recorrência cadastrada.
            </p>
          ) : (
            <div className="finance-table-wrap">
              <table className="finance-table">
                <thead>
                  <tr>
                    <th>Despesa</th>
                    <th>Frequência</th>
                    <th>Vencimento</th>
                    <th>Valor</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleModels.map((model) => (
                    <tr key={model.id}>
                      <td>{model.description}</td>
                      <td>{intervalLabel(model.interval_months)}</td>
                      <td>Dia {model.due_day}</td>
                      <td>{money(model.expected)}</td>
                      <td>
                        <span
                          className={
                            "finance-status " +
                            (model.active
                              ? "finance-status-completed"
                              : "finance-status-cancelled")
                          }
                        >
                          {model.active ? "Ativa" : "Pausada"}
                        </span>
                      </td>
                      <td>
                        <div className="fixed-expense-actions">
                          <Link
                            className="finance-text-link"
                            href={href(filters, {
                              recorrencia: model.id,
                              tipo: payableGroupForCategory(
                                options.find(
                                  (option) => option.id === model.category_id,
                                )?.name,
                              ),
                              status: "not_cancelled",
                              periodo: "todos",
                              pagina: undefined,
                            })}
                          >
                            Ver lançamentos
                          </Link>
                          {writable && (
                            <>
                              <Link
                                className={buttonVariants({
                                  variant: "ghost",
                                  size: "icon",
                                })}
                                href={
                                  href(filters, { editar: model.id }) +
                                  "#formulario"
                                }
                                aria-label={"Editar " + model.description}
                              >
                                <Pencil aria-hidden="true" />
                              </Link>
                              <ToggleRecurringForm
                                requestId={randomUUID()}
                                month={filters.month}
                                entry={model}
                              />
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      )}
    </>
  );
}
