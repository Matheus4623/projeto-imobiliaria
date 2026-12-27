import { requirePermission } from "@/features/auth/workspace";
import { can } from "@/features/auth/permissions";
import { resolveMonth } from "@/features/dashboard/period";
import { todayInBrazil } from "@/features/finance/model";
import { agreementsSchema } from "@/features/agreements/model";
import { AgreementsScreen } from "@/features/agreements/screen";

export const metadata = { title: "Acordos" };
export default async function AgreementsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const { supabase, membership } = await requirePermission("consult");
  const result = await supabase.rpc("agreements_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_query: search,
  });
  if (result.error) throw new Error("Não foi possível consultar os acordos.");
  return (
    <AgreementsScreen
      data={agreementsSchema.parse(result.data)}
      month={month}
      search={search}
      today={todayInBrazil()}
      canOperate={can(membership.role, "operate")}
    />
  );
}
