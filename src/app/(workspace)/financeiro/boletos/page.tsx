import { requirePermission } from "@/features/auth/workspace";
import { can } from "@/features/auth/permissions";
import { resolveMonth } from "@/features/dashboard/period";
import { boletoMonthSchema } from "@/features/boletos/model";
import { BoletoScreen } from "@/features/boletos/screen";
export const metadata = { title: "Boletos" };
export default async function BoletoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("boleto_month_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
  });
  if (error) throw new Error("Não foi possível consultar os boletos.");
  return (
    <BoletoScreen
      key={month}
      data={boletoMonthSchema.parse(data)}
      month={month}
      canOperate={can(membership.role, "operate")}
    />
  );
}
