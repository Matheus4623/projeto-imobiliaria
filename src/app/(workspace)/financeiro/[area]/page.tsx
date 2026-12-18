import { notFound } from "next/navigation";
import { z } from "zod";
import { FinanceEntryPanel } from "@/features/finance/entry-panel";
import { FinanceList, FinanceOptionsPage } from "@/features/finance/components";
import { financeModule, type FinanceSearch } from "@/features/finance/model";

type Props = {
  params: Promise<{ area: string }>;
  searchParams: Promise<FinanceSearch>;
};

export async function generateMetadata({ params }: Props) {
  const { area } = await params;
  return {
    title:
      financeModule(area)?.title ??
      (area === "contas-bancarias" ? "Contas bancárias" : "Financeiro"),
  };
}

export default async function FinancePage({ params, searchParams }: Props) {
  const [{ area }, query] = await Promise.all([params, searchParams]);
  if (area === "contas-bancarias")
    return <FinanceOptionsPage banksOnly saved={query.salvo === "1"} />;
  const view = financeModule(area);
  if (!view) notFound();
  const selected = z.uuid().safeParse(query.movimento).data;
  const retained = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string" && key !== "movimento" && key !== "salvo")
      retained.set(key, value);
  }
  return (
    <>
      <FinanceList slug={area} view={view} query={query} />
      {selected && (
        <FinanceEntryPanel
          id={selected}
          direction={view.direction}
          query={query}
          closeHref={"/financeiro/" + area + "?" + retained}
        />
      )}
    </>
  );
}
