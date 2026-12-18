import {
  LeaseCashList,
  type LeaseCashQuery,
} from "@/features/leases/cash-list";

export const metadata = { title: "Aluguéis antecipados" };

export default async function AdvancesPage({
  searchParams,
}: {
  searchParams: Promise<LeaseCashQuery>;
}) {
  return <LeaseCashList mode="advance" query={await searchParams} />;
}
