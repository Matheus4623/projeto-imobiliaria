import { Dashboard } from "@/features/dashboard/components";
import { readResults } from "@/features/dashboard/data";
import { resolveMonth } from "@/features/dashboard/period";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { mes } = await searchParams;
  const month = resolveMonth(mes);
  const results = await readResults(month);
  return <Dashboard key={month} month={month} results={results} />;
}
