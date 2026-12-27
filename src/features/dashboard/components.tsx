"use client";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Landmark,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useState, type CSSProperties } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CalendarInput } from "@/components/ui/calendar-input";
import { resultLabels, summaryPath } from "@/features/summary/model";
import type { MonthlyResult } from "./data";
import { money, monthLabel, shiftMonth, shortMonth } from "./period";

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
        <CalendarInput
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
  visible,
  note,
  icon: Icon,
  tone,
}: {
  title: string;
  amount: bigint;
  visible: boolean;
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
        {visible ? (
          money(amount)
        ) : (
          <span aria-label="Valor oculto">R$ ••••••</span>
        )}
      </p>
      <p className="metric-note">{note}</p>
    </article>
  );
}

function ResultsChart({
  results,
  visible,
}: {
  results: MonthlyResult[];
  visible: boolean;
}) {
  const amounts = results.flatMap(({ net, agency }) => [net, agency]);
  const high = amounts.reduce((a, b) => (a > b ? a : b), 0n);
  const low = amounts.reduce((a, b) => (a < b ? a : b), 0n);
  const range = high - low || 1n;
  const percent = (value: bigint) =>
    Number((value * 10000n) / range) / 100 + "%";
  const zero = percent(-low);
  return (
    <section
      className="surface chart-card"
      aria-label="Histórico dos resultados"
    >
      <div className="section-heading flex-wrap items-center">
        <div>
          <h2>Resultado por mês</h2>
          <p>
            {monthLabel(results[0].month)} a {monthLabel(results.at(-1)!.month)}
          </p>
        </div>
        <div className="chart-legend">
          <span>
            <i />
            {resultLabels[2]}
          </span>
          <span>
            <i />
            {resultLabels[3]}
          </span>
        </div>
      </div>
      {!visible ? (
        <div className="dashboard-hidden-panel">
          <EyeOff size={24} aria-hidden="true" />
          <span>Resultados ocultos</span>
        </div>
      ) : (
        <>
          {high === low && (
            <p className="text-sm text-muted-foreground mt-4">
              Resultados zerados no período.
            </p>
          )}
          <div
            className="result-history"
            style={{
              gridTemplateColumns:
                "repeat(" + results.length + ", minmax(0, 1fr))",
            }}
          >
            {results.map(({ month, net, agency }) => (
              <Link
                key={month}
                className="result-month"
                href={summaryPath + "?mes=" + month}
                aria-label={
                  "Resumo de " +
                  monthLabel(month) +
                  ", " +
                  resultLabels[2] +
                  " " +
                  money(net) +
                  ", " +
                  resultLabels[3] +
                  " " +
                  money(agency)
                }
              >
                <div className="result-plot" aria-hidden="true">
                  <span
                    className="result-baseline"
                    style={{ "--zero": zero } as CSSProperties}
                  />
                  {[net, agency].map((amount, index) => (
                    <span
                      className={cn("result-bar", amount < 0n && "loss")}
                      key={index}
                      style={
                        {
                          "--start": amount < 0n ? percent(amount - low) : zero,
                          "--size": percent(amount < 0n ? -amount : amount),
                        } as CSSProperties
                      }
                    />
                  ))}
                </div>
                <time dateTime={month}>
                  {shortMonth(month)} {month.slice(0, 4)}
                </time>
                <div className="result-figures">
                  <span>{money(net)}</span>
                  <span>{money(agency)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export function Dashboard({
  month,
  results,
}: {
  month: string;
  results: MonthlyResult[];
}) {
  const selected = results.at(-1)!;
  const [visible, setVisible] = useState(false);
  const visibilityLabel = visible
    ? "Ocultar dados financeiros"
    : "Mostrar dados financeiros";
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Visão geral financeira</h1>
          <p>Resultado do mês · {monthLabel(month)}</p>
        </div>
        <div className="dashboard-heading-actions">
          <Button
            variant="outline"
            size="icon"
            aria-label={visibilityLabel}
            title={visibilityLabel}
            onClick={() => setVisible((current) => !current)}
          >
            {visible ? (
              <EyeOff aria-hidden="true" />
            ) : (
              <Eye aria-hidden="true" />
            )}
          </Button>
          <MonthSelector month={month} />
        </div>
      </div>

      <div className="dashboard-metrics">
        <Metric
          visible={visible}
          title={resultLabels[0]}
          amount={selected.received}
          note="Recebimentos do mês"
          icon={ArrowDownLeft}
          tone="tone-inflow"
        />
        <Metric
          visible={visible}
          title={resultLabels[1]}
          amount={selected.paid}
          note="Pagamentos do mês"
          icon={ArrowUpRight}
          tone="tone-outflow"
        />
        <Metric
          visible={visible}
          title={resultLabels[2]}
          amount={selected.net}
          note="Entradas menos saídas"
          icon={Activity}
          tone="tone-result"
        />
        <Metric
          visible={visible}
          title={resultLabels[3]}
          amount={selected.agency}
          note="Sem as despesas de Vanilson"
          icon={Landmark}
          tone="tone-agency"
        />
      </div>
      <ResultsChart results={results} visible={visible} />
      <div className="mt-4 flex justify-end">
        <Link
          className={buttonVariants({})}
          href={summaryPath + "?mes=" + month}
        >
          Ver resumo completo <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
