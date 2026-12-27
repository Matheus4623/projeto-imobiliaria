import { requirePermission } from "@/features/auth/workspace";
import { can } from "@/features/auth/permissions";
import { resolveMonth } from "@/features/dashboard/period";
import { todayInBrazil } from "@/features/finance/model";
import { firstRentsSchema } from "@/features/broker-commissions/model";
import { FirstRentScreen } from "@/features/broker-commissions/first-rent-screen";
export const metadata = { title: "Primeiro aluguel" };
export default async function FirstRentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("first_rents_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_query: search,
  });
  if (error)
    throw new Error("Não foi possível consultar os primeiros aluguéis.");
  return (
    <FirstRentScreen
      data={firstRentsSchema.parse(data)}
      month={month}
      search={search}
      today={todayInBrazil()}
      canOperate={can(membership.role, "operate")}
    />
  );
}
