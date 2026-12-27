import { readMonthlySummary } from "@/features/summary/data";
import { summaryLines } from "@/features/summary/model";
import { shiftMonth } from "./period";

export type MonthlyResult = Pick<
  ReturnType<typeof summaryLines>,
  "received" | "paid" | "net" | "agency"
> & { month: string };

export async function readResults(month: string): Promise<MonthlyResult[]> {
  const count = 6;
  const months = Array.from({ length: count }, (_, i) =>
    shiftMonth(month, i + 1 - count),
  ).filter((period) => period >= "2000-01");
  return Promise.all(
    months.map(async (period) => {
      const { received, paid, net, agency } = summaryLines(
        await readMonthlySummary(period),
      );
      return { month: period, received, paid, net, agency };
    }),
  );
}
