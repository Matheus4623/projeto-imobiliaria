import {
  Activity,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Landmark,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CashSummary } from "./data";
import { dateLabel, money, monthLabel, shiftMonth, shortMonth } from "./period";

export function MonthSelector({ month }: { month: string }) {
  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  return (
    <div className="month-selector" aria-label="Período do dashboard">
      <Link
        href={
          previous >= "2000-01"
            ? "/dashboard?mes=" + previous
            : "/dashboard?mes=" + month
        }
        aria-label="Mês anterior"
        aria-disabled={previous < "2000-01"}
        tabIndex={previous < "2000-01" ? -1 : undefined}
        className={buttonVariants({ variant: "ghost", size: "icon" })}
      >
        <ChevronLeft aria-hidden="true" />
      </Link>
      <form action="/dashboard" className="month-form">
        <CalendarDays size={16} aria-hidden="true" />
        <label htmlFor="mes" className="sr-only">
          Mês e ano
        </label>
        <input
          id="mes"
          name="mes"
          type="month"
          defaultValue={month}
          key={month}
          min="2000-01"
          max="2099-12"
          required
        />
        <button
          type="submit"
          aria-label="Aplicar período"
          title="Aplicar período"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </form>
      <Link
        href={
          next <= "2099-12"
            ? "/dashboard?mes=" + next
            : "/dashboard?mes=" + month
        }
        aria-label="Próximo mês"
        aria-disabled={next > "2099-12"}
        tabIndex={next > "2099-12" ? -1 : undefined}
        className={buttonVariants({ variant: "ghost", size: "icon" })}
      >
        <ChevronRight aria-hidden="true" />
      </Link>
    </div>
  );
}

function Metric({
  title,
  amount,
  note,
  icon: Icon,
  tone,
}: {
  title: string;
  amount?: bigint;
  note: string;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <article className="surface metric">
      <div className="metric-top">
        <h2>{title}</h2>
        <span className={cn("metric-icon", tone)}>
          <Icon size={17} aria-hidden="true" />
        </span>
      </div>
      <p className="metric-amount">
        {amount === undefined ? (
          <span aria-label="Indisponível">—</span>
        ) : (
          money(amount)
        )}
      </p>
      <p className="metric-note">{note}</p>
    </article>
  );
}

function CashChart({ series }: Pick<CashSummary, "series">) {
  const peak = series.reduce(
    (max, point) =>
      [point.inflow, point.outflow].reduce((a, b) => (a > b ? a : b), max),
    0n,
  );
  function height(amount: bigint) {
    return (peak === 0n ? 0 : Number((amount * 10000n) / peak) / 100) + "%";
  }

  return (
    <section className="surface chart-card" aria-label="Evolução do caixa">
      <div className="section-heading">
        <div>
          <h2>Evolução do caixa</h2>
          <p>Entradas e saídas nos seis meses até o período selecionado.</p>
        </div>
        <span className="section-icon">
          <Activity size={18} aria-hidden="true" />
        </span>
      </div>
      <div className="chart-legend">
        <span>
          <i />
          Entradas
        </span>
        <span>
          <i />
          Saídas
        </span>
      </div>
      <div className="chart-frame">
        <div className="chart-grid" aria-hidden="true" />
        {peak === 0n && (
          <p className="chart-empty">Sem movimentações nesse intervalo</p>
        )}
        {series.map(({ month, inflow, outflow }) => (
          <div className="chart-column" key={month}>
            <div
              className="chart-column-bars"
              tabIndex={peak > 0n ? 0 : undefined}
              aria-label={
                monthLabel(month) +
                ", entradas " +
                money(inflow) +
                ", saídas " +
                money(outflow)
              }
              style={
                {
                  "--inflow-height": height(inflow),
                  "--outflow-height": height(outflow),
                } as CSSProperties
              }
            >
              <span className="chart-bar chart-inflow" aria-hidden="true" />
              <span className="chart-bar chart-outflow" aria-hidden="true" />
              {peak > 0n && (
                <span className="chart-tooltip" aria-hidden="true">
                  <strong>{monthLabel(month)}</strong>
                  <span>Entradas {money(inflow)}</span>
                  <span>Saídas {money(outflow)}</span>
                </span>
              )}
            </div>
            <span className="chart-month">{shortMonth(month)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function RecentMovements({ recent }: Pick<CashSummary, "recent">) {
  return (
    <section className="surface recent-card" aria-label="Últimas movimentações">
      <div className="section-heading">
        <div>
          <h2>Últimas movimentações</h2>
          <p>Registros confirmados no período.</p>
        </div>
        <span className="section-icon">
          <ArrowDownRight size={18} aria-hidden="true" />
        </span>
      </div>
      {recent.length === 0 ? (
        <div className="dashboard-empty">
          <span className="empty-icon">
            <Landmark size={24} aria-hidden="true" />
          </span>
          <strong>Nenhuma movimentação</strong>
          <p>As próximas entradas e saídas confirmadas aparecem aqui.</p>
        </div>
      ) : (
        <ul className="recent-list">
          {recent.map((movement) => {
            const inflow = movement.direction === "inflow";
            const Icon = inflow ? ArrowDownLeft : ArrowUpRight;
            return (
              <li key={movement.id}>
                <span
                  className={cn(
                    "metric-icon",
                    inflow ? "tone-inflow" : "tone-outflow",
                  )}
                >
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span className="movement-description">
                  <strong>{movement.description}</strong>
                  <small>{dateLabel(movement.occurred_on)}</small>
                </span>
                <strong
                  className={inflow ? "movement-inflow" : "movement-outflow"}
                >
                  {money(inflow ? movement.amount : -movement.amount)}
                </strong>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function Dashboard({
  month,
  summary,
  canWrite,
}: {
  month: string;
  summary: CashSummary;
  canWrite: boolean;
}) {
  const selected = summary.series.at(-1)!;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Visão geral financeira</h1>
          <p>Acompanhe as movimentações de {monthLabel(month)}.</p>
        </div>
        <MonthSelector month={month} />
      </div>
      <div className="dashboard-metrics">
        <Metric
          title="Entradas brutas"
          amount={selected.inflow}
          note="Recebimentos confirmados"
          icon={ArrowDownLeft}
          tone="tone-inflow"
        />
        <Metric
          title="Saídas brutas"
          amount={selected.outflow}
          note="Pagamentos confirmados"
          icon={ArrowUpRight}
          tone="tone-outflow"
        />
        <Metric
          title="Resultado de caixa"
          amount={selected.inflow - selected.outflow}
          note="Entradas menos saídas"
          icon={Activity}
          tone="tone-result"
        />
        <Metric
          title="Saldo disponível"
          note="Requer contas e obrigações"
          icon={Landmark}
          tone="tone-neutral"
        />
      </div>
      <div className="dashboard-panels">
        <CashChart series={summary.series} />
        <RecentMovements recent={summary.recent} />
      </div>
      <div className="dashboard-footnote">
        <CircleHelp size={16} aria-hidden="true" />
        <span>O caixa segue a data de confirmação de cada movimentação.</span>
      </div>
      {canWrite && (
        <nav
          className="finance-dashboard-actions"
          aria-label="Atalhos financeiros"
        >
          <Link
            href={"/financeiro/entradas/novo?mes=" + month}
            className={buttonVariants({ variant: "outline" })}
          >
            <ArrowDownLeft aria-hidden="true" />
            Nova entrada
          </Link>
          <Link
            href={"/financeiro/saidas/novo?mes=" + month}
            className={buttonVariants({ variant: "outline" })}
          >
            <ArrowUpRight aria-hidden="true" />
            Nova saída
          </Link>
        </nav>
      )}
    </>
  );
}
