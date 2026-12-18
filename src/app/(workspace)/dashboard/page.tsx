import { Dashboard } from "@/features/dashboard/components";
import { readCashSummary } from "@/features/dashboard/data";
import { resolveMonth } from "@/features/dashboard/period";
import { requirePermission } from "@/features/auth/workspace";
import { can } from "@/features/auth/permissions";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await searchParams;
  const month = resolveMonth(mes);
  const [summary, { membership }] = await Promise.all([
    readCashSummary(month),
    requirePermission("consult"),
  ]);
  return (
    <Dashboard
      month={month}
      summary={summary}
      canWrite={can(membership.role, "operate")}
    />
  );
}
