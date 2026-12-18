import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import { BackLink, Section } from "@/features/finance/components";
import { readFinanceOptions } from "@/features/finance/data";
import { EntryForm } from "@/features/finance/forms";
import {
  categoryKind,
  financeModule,
  isLinkedRentCategory,
  todayInBrazil,
  type FinanceSearch,
} from "@/features/finance/model";

export const metadata = { title: "Novo lançamento" };

export default async function NewEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ area: string }>;
  searchParams: Promise<FinanceSearch>;
}) {
  const [{ area }, query] = await Promise.all([params, searchParams]);
  const view = financeModule(area);
  if (!view || view.openOnly) notFound();
  await requirePermission("operate");
  const options = await readFinanceOptions();
  const month = resolveMonth(query.mes);
  const today = todayInBrazil();
  const title = view.direction === "inflow" ? "Nova entrada" : "Nova saída";
  return (
    <>
      <BackLink href={"/financeiro/" + area + "?mes=" + month}>
        {view.title}
      </BackLink>
      <div className="page-heading">
        <div>
          <h1>{title}</h1>
          <p>
            Registre a previsão e confirme a movimentação quando ela acontecer.
          </p>
        </div>
      </div>
      <div className="finance-single">
        <Section title="Dados do lançamento">
          <EntryForm
            requestId={randomUUID()}
            direction={view.direction}
            month={month}
            dueOn={today.startsWith(month) ? today : month + "-01"}
            categories={options.filter(
              (item) =>
                item.active &&
                item.kind === categoryKind(view.direction) &&
                !isLinkedRentCategory(item),
            )}
            centers={options.filter(
              (item) => item.active && item.kind === "cost_center",
            )}
          />
        </Section>
      </div>
    </>
  );
}
