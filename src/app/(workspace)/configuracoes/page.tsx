import { FinanceOptionsPage } from "@/features/finance/components";
import type { FinanceSearch } from "@/features/finance/model";

export const metadata = { title: "Configurações financeiras" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<FinanceSearch>;
}) {
  return (
    <FinanceOptionsPage
      banksOnly={false}
      saved={(await searchParams).salvo === "1"}
    />
  );
}
