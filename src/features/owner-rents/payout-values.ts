import { parseCurrency } from "@/features/finance/validation";

export function payoutValue(text: string) {
  if (/^0+(,0{1,2})?$/.test(text.trim())) return 0n;
  const parsed = parseCurrency(text);
  return parsed === null ? null : BigInt(parsed);
}

export function availableTransfer(rent: bigint, agreements: bigint) {
  return (rent > 0n ? rent : 0n) + agreements;
}
