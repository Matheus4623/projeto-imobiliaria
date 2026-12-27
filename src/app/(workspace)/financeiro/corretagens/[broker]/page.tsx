import { notFound } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { can } from "@/features/auth/permissions";
import { resolveMonth } from "@/features/dashboard/period";
import { todayInBrazil } from "@/features/finance/model";
import { brokerDetailSchema } from "@/features/broker-commissions/model";
import { BrokerScreen } from "@/features/broker-commissions/broker-screen";
export const metadata = { title: "Corretagem" };
export default async function BrokerPage({
  params,
  searchParams,
}: {
  params: Promise<{ broker: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ broker }, query] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(broker).success) notFound();
  const month = resolveMonth(query.mes);
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("broker_commissions_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_broker: broker,
  });
  if (error) throw new Error("Não foi possível consultar a corretagem.");
  if (data === null) notFound();
  return (
    <BrokerScreen
      data={brokerDetailSchema.parse(data)}
      month={month}
      today={todayInBrazil()}
      canOperate={can(membership.role, "operate")}
    />
  );
}
