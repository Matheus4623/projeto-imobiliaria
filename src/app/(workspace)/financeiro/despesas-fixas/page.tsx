import { redirect } from "next/navigation";
import type { FinanceSearch } from "@/features/finance/model";

export default async function RecurringExpensesRedirect({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  const query = await searchParams;
  const params = new URLSearchParams({
    tipo: "fixa",
    status: "not_cancelled",
    gerenciar: "1",
  });
  for (const [key, value] of Object.entries(query))
    if (typeof value === "string") params.set(key, value);
  if (query.novo === "1") params.set("tipoCadastro", "fixa");
  redirect("/financeiro/contas-a-pagar?" + params.toString());
}
