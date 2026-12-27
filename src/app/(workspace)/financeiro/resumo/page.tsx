import { ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined } from "lucide-react";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth, money, monthLabel } from "@/features/dashboard/period";
import { RentMonthPicker } from "@/features/owner-rents/rent-month-picker";
import {
  summaryLines,
  resultLabels,
  summaryPath,
  type Line,
} from "@/features/summary/model";
import { readMonthlySummary } from "@/features/summary/data";
import { Closing } from "@/features/summary/closing";

export const metadata = { title: "Resumo" };

function Breakdown({
  incoming,
  lines,
  amount,
}: {
  incoming?: boolean;
  lines: Line[];
  amount: bigint;
}) {
  const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
  const heading = incoming ? "Entradas brutas" : "Saídas brutas";
  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden min-w-0">
      <h2 className="flex items-center gap-2.5 px-5 py-4 text-lg font-semibold border-b border-border">
        <Icon
          className={incoming ? "text-positive" : "text-negative"}
          size={20}
        />
        {heading}
      </h2>
      <dl className="px-5 text-sm">
        {lines.map(([name, value], index) => (
          <div
            key={index}
            className="flex justify-between items-center gap-3 py-2 border-b border-border/70 last:border-0"
          >
            <dt className="break-words min-w-0">{name}</dt>
            <dd className="font-semibold tabular-nums whitespace-nowrap">
              {money(value)}
            </dd>
          </div>
        ))}
      </dl>
      <div
        className={
          "flex flex-wrap justify-between gap-2 items-center text-sm px-5 py-3 font-semibold " +
          (incoming
            ? "bg-positive-soft text-positive"
            : "bg-negative-soft text-negative")
        }
      >
        Total de {heading.toLowerCase()}
        <span className="text-lg tabular-nums">{money(amount)}</span>
      </div>
    </section>
  );
}

export default async function SummaryPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const month = resolveMonth((await searchParams).mes);
  const [{ membership }, summary] = await Promise.all([
    requirePermission("consult"),
    readMonthlySummary(month),
  ]);
  const { received, paid, income, expenses, net, agency } =
    summaryLines(summary);
  return (
    <>
      <header className="page-heading finance-heading">
        <div>
          <h1>Resumo</h1>
          <p>Fechamento de {monthLabel(month)}</p>
        </div>
        <form action={summaryPath}>
          <RentMonthPicker key={month} month={month} />
        </form>
      </header>
      <div className="grid items-start gap-5 xl:grid-cols-[1.15fr_1fr]">
        <div className="grid gap-5 min-w-0">
          <Breakdown incoming lines={income} amount={received} />
          <Breakdown lines={expenses} amount={paid} />
        </div>
        <div className="grid gap-5 min-w-0">
          <section className="rounded-xl border border-border bg-card">
            <h2 className="flex items-center gap-2.5 px-5 py-4 text-lg font-semibold border-b border-border">
              <ChartNoAxesCombined className="text-primary" size={20} />
              Resultado do mês
            </h2>
            <dl className="px-5 divide-y divide-border">
              {(
                [
                  [resultLabels[0], received],
                  [resultLabels[1], paid],
                  [resultLabels[2], net],
                  [resultLabels[3], agency],
                ] as Line[]
              ).map(([label, amount], index) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                  key={label}
                >
                  <dt className={index >= 2 ? "font-semibold text-base" : ""}>
                    {label}
                  </dt>
                  <dd
                    className={
                      index >= 2
                        ? "text-primary font-bold text-2xl tabular-nums"
                        : "text-lg font-semibold tabular-nums"
                    }
                  >
                    {money(amount)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <Closing
            key={membership.organization.id + month}
            month={month}
            net={net}
            previous={summary.previous}
            banks={summary.banks}
            initialVersion={summary.version}
            edit={can(membership.role, "operate")}
            manage={can(membership.role, "manage")}
          />
        </div>
      </div>
    </>
  );
}
