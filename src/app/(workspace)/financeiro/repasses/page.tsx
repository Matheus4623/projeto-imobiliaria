import Link from "next/link";
import { MonthlyPayoutList } from "@/features/owner-rents/monthly-payout-list";
import {
  LeaseCashList,
  type LeaseCashQuery,
} from "@/features/leases/cash-list";

export const metadata = { title: "Repasses a proprietários" };

export default async function PayoutsPage({
  searchParams,
}: {
  searchParams: Promise<LeaseCashQuery>;
}) {
  const query = await searchParams;
  if (query.historico === "1") {
    return (
      <>
        <Link className="finance-text-link w-fit" href="/financeiro/repasses">
          Voltar aos repasses mensais
        </Link>
        <LeaseCashList mode="payout" query={query} />
      </>
    );
  }
  return <MonthlyPayoutList query={query} />;
}
