import { randomUUID } from "node:crypto";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Download,
  Landmark,
  ListFilter,
  Plus,
  ReceiptText,
  Search,
  Users,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import {
  readFinanceList,
  readFinanceOptions,
  readFinanceBrokers,
} from "./data";
import { CategoryBrokerFilter } from "./category-broker-filter";
import { Field, FinanceSelect, OptionForm, ToggleOptionForm } from "./forms";
import {
  categoryKind,
  directionPath,
  financeFilters,
  financeModule,
  optionLabels,
  statuses,
  statusLabels,
  type FinanceOption,
  type FinanceSearch,
  type FinanceStatus,
  type OptionKind,
} from "./model";

export function Section({
  title,
  subtitle,
  children,
  icon,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <section className="surface finance-section">
      <div className="section-heading">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {icon && <span className="section-icon">{icon}</span>}
      </div>
      {children}
    </section>
  );
}

export function StatusBadge({ status }: { status: FinanceStatus }) {
  return (
    <span className={"finance-status finance-status-" + status}>
      <i aria-hidden="true" />
      {statusLabels[status]}
    </span>
  );
}

export function Success({ children }: { children: ReactNode }) {
  return (
    <div className="finance-feedback finance-success" role="status">
      <CheckCircle2 size={18} aria-hidden="true" />
      {children}
    </div>
  );
}

export function BackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className="finance-back">
      <ArrowLeft size={16} aria-hidden="true" />
      {children}
    </Link>
  );
}

export function EmptyFinance({ title, text }: { title: string; text: string }) {
  return (
    <div className="dashboard-empty finance-empty">
      <span className="empty-icon">
        <ReceiptText size={24} aria-hidden="true" />
      </span>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

export function FinanceMetrics({
  cards,
}: {
  cards: { label: string; cents: bigint; tone?: string }[];
}) {
  return (
    <div className="finance-metrics">
      {cards.map(({ label, cents, tone }) => (
        <article className="surface finance-metric" key={label}>
          <h2>{label}</h2>
          <p className={tone}>{money(cents)}</p>
        </article>
      ))}
    </div>
  );
}

function listHref(
  path: string,
  filters: ReturnType<typeof financeFilters>,
  page: number,
) {
  const query = new URLSearchParams({
    periodo: filters.period,
    mes: filters.month,
  });
  if (filters.q) query.set("q", filters.q);
  if (filters.status) query.set("status", filters.status);
  if (filters.payoutOrigin)
    query.set("categoria", "repasse-" + filters.payoutOrigin);
  else if (filters.category) query.set("categoria", filters.category);
  if (filters.broker) query.set("corretor", filters.broker);
  if (filters.recurring) query.set("recorrencia", filters.recurring);
  if (page > 1) query.set("pagina", String(page));
  return path + "?" + query.toString();
}

const incomeFilterCategories = [
  { name: "Aluguéis", label: "Aluguéis recebidos" },
  { name: "Acordos", label: "Acordos recebidos" },
  { name: "Primeiro aluguel", label: "Primeiros aluguéis recebidos" },
  { name: "Entradas avulsas", label: "Entradas avulsas" },
  {
    name: "Taxas de boletos compensados",
    label: "Taxa de boletos compensados",
  },
  { name: "Aluguéis antecipados", label: "Aluguéis antecipados" },
];
const expenseFilterCategories = [
  { name: "Despesas fixas Gran Sul", label: "Despesas fixas Gran Sul" },
  { name: "Despesas avulsas", label: "Despesas avulsas" },
  { name: "Despesas Vanilson", label: "Despesas Vanilson" },
  { name: "IPTU", label: "IPTU" },
  { name: "Taxas bancárias", label: "Taxas bancárias" },
  { name: "Guias jurídicas", label: "Guias jurídicas" },
  { name: "Despesa do proprietário", label: "Despesas de proprietários" },
  { name: "Repasses aos proprietários", label: "Repasses aos proprietários" },
  { name: "Corretagens", label: "Corretagens" },
];
export async function FinanceList({
  slug,
  view,
  query,
}: {
  slug: string;
  view: NonNullable<ReturnType<typeof financeModule>>;
  query: FinanceSearch;
}) {
  const filters = financeFilters(query, view.openOnly, view.direction);
  const [{ membership }, options, data, brokers] = await Promise.all([
    requirePermission("consult"),
    readFinanceOptions(),
    readFinanceList(view.direction, view.openOnly, filters),
    view.direction === "outflow" && !view.openOnly
      ? readFinanceBrokers(filters.month)
      : Promise.resolve([]),
  ]);
  const availableCategories = options.filter(
    (option) => option.kind === categoryKind(view.direction),
  );
  const filterCategories =
    view.direction === "inflow"
      ? incomeFilterCategories
      : expenseFilterCategories;
  const categories = filterCategories.flatMap(({ name, label }) => {
    const option = availableCategories.find((item) => item.name === name);
    if (!option) return [];
    if (
      view.direction === "outflow" &&
      !view.openOnly &&
      name === "Repasses aos proprietários"
    )
      return [
        { ...option, id: "repasse-atual", name: "Repasse mês atual" },
        { ...option, id: "repasse-anterior", name: "Repasse mês anterior" },
      ];
    return [{ ...option, name: label }];
  });
  const selectedCategory = availableCategories.find(
    (option) => option.id === filters.category,
  );
  if (
    selectedCategory &&
    !categories.some((option) => option.id === selectedCategory.id)
  ) {
    categories.push(selectedCategory);
  }
  const path = "/financeiro/" + slug;
  const createPath =
    directionPath(view.direction) + "/novo?mes=" + filters.month;
  const createLabel =
    view.direction === "inflow" ? "Nova entrada" : "Nova saída";
  const totalPages = Math.max(
    1,
    Math.min(10_000, Math.ceil(data.totals.count / 15)),
  );
  const MovementIcon =
    view.direction === "inflow" ? ArrowDownLeft : ArrowUpRight;

  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>{view.title}</h1>
          <p>{view.subtitle}</p>
        </div>
        {can(membership.role, "operate") && (
          <div className="flex flex-wrap gap-2">
            {view.direction === "inflow" && (
              <Link
                href={"/financeiro/alugueis?mes=" + filters.month}
                className={buttonVariants({ variant: "outline" })}
              >
                Lançar aluguel
              </Link>
            )}
            <Link href={createPath} className={buttonVariants()}>
              <Plus aria-hidden="true" />
              {createLabel}
            </Link>
          </div>
        )}
      </div>
      <FinanceMetrics
        cards={[
          { label: "Valor previsto", cents: data.totals.expected },
          {
            label: "Valor confirmado",
            cents: data.totals.settled,
            tone:
              view.direction === "inflow"
                ? "movement-inflow"
                : "movement-outflow",
          },
          {
            label: "Saldo pendente",
            cents: data.totals.pending,
            tone: "finance-pending",
          },
        ]}
      />
      <section className="surface finance-section">
        <div className="section-heading">
          <div>
            <h2>
              {filters.recurring ? "Lançamentos da recorrência" : "Lançamentos"}
            </h2>
            <p>
              {data.totals.count}{" "}
              {data.totals.count === 1
                ? "registro encontrado"
                : "registros encontrados"}
            </p>
          </div>
          {data.rows.length > 0 ? (
            <a
              href={listHref(path + "/exportar", filters, data.page)}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Download aria-hidden="true" />
              Exportar página
            </a>
          ) : (
            <span className="section-icon">
              <ListFilter size={16} aria-hidden="true" />
            </span>
          )}
        </div>
        <form
          action={path}
          className="finance-filters"
          aria-label="Filtrar lançamentos"
        >
          {filters.recurring && (
            <input type="hidden" name="recorrencia" value={filters.recurring} />
          )}
          <Field label="Pesquisar" controlId="finance-search">
            <Input
              id="finance-search"
              name="q"
              defaultValue={filters.q}
              maxLength={100}
              placeholder="Descrição, categoria ou pessoa"
            />
          </Field>
          <Field
            label={view.openOnly ? "Vencimento" : "Período"}
            controlId="finance-period"
          >
            <FinanceSelect
              id="finance-period"
              name="periodo"
              defaultValue={filters.period}
            >
              {view.openOnly && view.direction === "outflow" && (
                <option value="mes-e-vencidos">
                  Mês e vencidos anteriores
                </option>
              )}
              <option value="mes">Mês selecionado</option>
              <option value="todos">Todos os períodos</option>
            </FinanceSelect>
          </Field>
          <RentMonthPicker key={filters.month} month={filters.month} />
          <CategoryBrokerFilter
            key={
              (filters.payoutOrigin || filters.category) + ":" + filters.broker
            }
            categories={categories}
            selected={
              filters.payoutOrigin
                ? "repasse-" + filters.payoutOrigin
                : filters.category
            }
            brokerCategory={
              view.direction === "outflow" && !view.openOnly
                ? availableCategories.find(
                    (option) => option.name === "Corretagens",
                  )?.id
                : undefined
            }
            brokers={brokers}
            selectedBroker={filters.broker}
          />
          <Field label="Situação" controlId="finance-status">
            <FinanceSelect
              id="finance-status"
              name="status"
              defaultValue={filters.status}
            >
              <option
                value={
                  view.direction === "outflow" && !view.openOnly
                    ? "not_cancelled"
                    : ""
                }
              >
                {view.direction === "outflow" && !view.openOnly
                  ? "Não cancelados"
                  : "Todas"}
              </option>
              {statuses
                .filter(
                  (status) =>
                    !view.openOnly ||
                    status === "pending" ||
                    status === "partial" ||
                    status === "overdue",
                )
                .map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
            </FinanceSelect>
          </Field>
          <button
            className={buttonVariants({
              variant: "outline",
              className: "finance-filter-button",
            })}
            type="submit"
          >
            <Search aria-hidden="true" />
            Filtrar
          </button>
        </form>
        {data.rows.length === 0 ? (
          <EmptyFinance
            title="Nenhum lançamento encontrado"
            text={
              view.openOnly
                ? "As previsões com saldo pendente aparecerão aqui."
                : "Cadastre uma previsão ou selecione outro período."
            }
          />
        ) : (
          <div
            className="finance-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabela de lançamentos"
          >
            <table className="finance-table">
              <thead>
                <tr>
                  <th scope="col">Descrição</th>
                  <th scope="col">Vencimento</th>
                  <th scope="col">Previsto</th>
                  <th scope="col">Confirmado</th>
                  <th scope="col">Pendente</th>
                  <th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="finance-record">
                        <span
                          className={
                            "metric-icon " +
                            (view.direction === "inflow"
                              ? "tone-inflow"
                              : "tone-outflow")
                          }
                        >
                          <MovementIcon size={16} aria-hidden="true" />
                        </span>
                        <span>
                          <Link
                            href={
                              listHref(path, filters, data.page) +
                              "&movimento=" +
                              row.id +
                              "#movimento"
                            }
                          >
                            {row.description}
                          </Link>
                          <small>
                            {row.category_name}
                            {row.counterparty && " · " + row.counterparty}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>
                      <time dateTime={row.due_on}>{dateLabel(row.due_on)}</time>
                    </td>
                    <td>{money(row.expected)}</td>
                    <td>{money(row.settled)}</td>
                    <td>
                      {row.status === "cancelled"
                        ? "—"
                        : money(row.expected - row.settled)}
                    </td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <nav
            className="finance-pagination"
            aria-label="Paginação dos lançamentos"
          >
            <span>
              Página {data.page} de {totalPages}
            </span>
            <div>
              {data.page > 1 && (
                <Link
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  href={listHref(path, filters, data.page - 1)}
                >
                  <ChevronLeft aria-hidden="true" />
                  Anterior
                </Link>
              )}
              {data.page < totalPages && (
                <Link
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                  href={listHref(path, filters, data.page + 1)}
                >
                  Próxima
                  <ChevronRight aria-hidden="true" />
                </Link>
              )}
            </div>
          </nav>
        )}
      </section>
      <div className="dashboard-footnote">
        <CalendarDays size={16} aria-hidden="true" />
        <span>
          {filters.allPeriods
            ? "Todos os períodos"
            : monthLabel(filters.month) +
              (filters.period === "mes-e-vencidos"
                ? " e vencidos anteriores"
                : "")}{" "}
          ·{" "}
          {view.openOnly
            ? "Filtro pela data de vencimento."
            : "Filtro pelo mês de competência."}
        </span>
      </div>
    </>
  );
}

function OptionPanel({
  kind,
  options,
  editable,
}: {
  kind: OptionKind;
  options: FinanceOption[];
  editable: boolean;
}) {
  const bank = kind === "bank_account";
  return (
    <Section
      title={optionLabels[kind]}
      icon={bank ? <Landmark size={16} aria-hidden="true" /> : undefined}
    >
      {editable && <OptionForm requestId={randomUUID()} kind={kind} />}
      {options.length === 0 ? (
        <EmptyFinance
          title={bank ? "Nenhuma conta cadastrada" : "Nenhum cadastro"}
          text={
            bank
              ? "Cadastre a primeira conta para confirmar movimentações."
              : "Os cadastros adicionados ficarão disponíveis nos formulários."
          }
        />
      ) : (
        <ul className="finance-options-list">
          {options.map((option) => (
            <li key={option.id} className="finance-option-row">
              {editable ? (
                <details className="finance-disclosure">
                  <summary>
                    <span>{option.name}</span>
                    <span
                      className={
                        "finance-status " +
                        (option.active
                          ? "finance-status-completed"
                          : "finance-status-cancelled")
                      }
                    >
                      {option.active ? "Ativo" : "Inativo"}
                    </span>
                  </summary>
                  <div className="finance-option-actions">
                    <OptionForm
                      requestId={randomUUID()}
                      kind={kind}
                      option={option}
                    />
                    <ToggleOptionForm
                      requestId={randomUUID()}
                      option={option}
                    />
                  </div>
                </details>
              ) : (
                <div className="finance-static-option">
                  <span>{option.name}</span>
                  <span
                    className={
                      "finance-status " +
                      (option.active
                        ? "finance-status-completed"
                        : "finance-status-cancelled")
                    }
                  >
                    {option.active ? "Ativo" : "Inativo"}
                  </span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export async function FinanceOptionsPage({
  banksOnly,
  saved,
}: {
  banksOnly: boolean;
  saved: boolean;
}) {
  const [{ membership }, options] = await Promise.all([
    requirePermission("consult"),
    readFinanceOptions(),
  ]);
  const editable = can(membership.role, "manage");
  const kinds: OptionKind[] = banksOnly
    ? ["bank_account"]
    : ["income_category", "expense_category", "cost_center", "payment_method"];
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            {banksOnly ? "Contas bancárias" : "Configurações financeiras"}
          </h1>
          <p>
            {banksOnly
              ? "Gerencie as contas usadas para registrar pagamentos e recebimentos."
              : "Organize as categorias, centros de custo e formas de pagamento da imobiliária."}
          </p>
        </div>
        {editable && !banksOnly && (
          <Link href="/configuracoes/usuarios" className={buttonVariants()}>
            <Users aria-hidden="true" /> Usuários
          </Link>
        )}
      </div>
      {saved && <Success>Cadastro atualizado.</Success>}
      {!editable && (
        <div className="dashboard-footnote finance-access-note">
          <CircleHelp size={16} aria-hidden="true" />
          Um administrador pode alterar estes cadastros.
        </div>
      )}
      <div className={banksOnly ? "finance-single" : "finance-option-grid"}>
        {kinds.map((kind) => (
          <OptionPanel
            key={kind}
            kind={kind}
            options={options.filter((option) => option.kind === kind)}
            editable={editable}
          />
        ))}
      </div>
    </>
  );
}
