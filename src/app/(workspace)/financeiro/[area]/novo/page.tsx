import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import { BackLink, Section } from "@/features/finance/components";
import { readFinanceOptions } from "@/features/finance/data";
import { ImmediateEntryForm } from "@/features/finance/forms";
import {
  categoryKind,
  financeModule,
  isManualIncomeCategory,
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
  const categories = options.filter(
    (item) =>
      item.active &&
      item.kind === categoryKind(view.direction) &&
      (view.direction === "outflow"
        ? item.name === "Despesas avulsas"
        : isManualIncomeCategory(item)),
  );
  const centers = options.filter(
    (item) => item.active && item.kind === "cost_center",
  );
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
            {view.direction === "inflow"
              ? "Registre um valor que já foi recebido."
              : "Registre uma despesa avulsa que já foi paga."}
          </p>
        </div>
      </div>
      <div className="finance-single">
        <Section title="Dados do lançamento">
          <ImmediateEntryForm
            requestId={randomUUID()}
            direction={view.direction}
            categories={categories}
            centers={centers}
            month={month}
            today={today}
          />
        </Section>
      </div>
    </>
  );
}
