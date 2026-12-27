import type { AgreementRow } from "@/features/agreements/model";
import { dateLabel, money } from "@/features/dashboard/period";

export function ownerAgreementStatement(
  installments: AgreementRow[],
  owner: string,
  month: string,
  today: string,
) {
  let received = 0n;
  let deductions = 0n;
  let fees = 0n;
  let transfers = 0n;
  const rows = [];
  for (const item of installments) {
    const collected = item.paid_on?.slice(0, 7) === month;
    if (
      item.owner_id !== owner ||
      (!collected && item.due_on.slice(0, 7) !== month)
    )
      continue;
    const costs =
      BigInt(item.honorarium) + BigInt(item.discount) + BigInt(item.expenses);
    if (collected) {
      received += BigInt(item.paid);
      deductions += costs;
      fees += BigInt(item.administration);
      transfers += BigInt(item.payout);
    }
    const status = item.paid_on
      ? "Pago em " + dateLabel(item.paid_on)
      : item.due_on < today
        ? "Vencido"
        : "Pendente";
    const transferStatus = item.payout_id
      ? "Repassado"
      : item.transferred
        ? "Parcial\nSaldo " +
          money(BigInt(item.payout) - BigInt(item.transferred))
        : "A repassar";
    rows.push({
      id: item.id,
      cells: [
        item.tenant + "\n" + item.property,
        item.number + "/" + item.installment_count,
        dateLabel(item.due_on),
        money(BigInt(item.installment_cents)),
        status,
        collected ? money(BigInt(item.paid)) : "—",
        collected ? money(costs) : "—",
        collected ? money(BigInt(item.administration)) : "—",
        collected ? money(BigInt(item.payout)) : "—",
        collected && item.payout > 0 ? transferStatus : "—",
      ],
    });
  }
  return {
    rows,
    columns: [
      "Inquilino e imóvel",
      "Parcela",
      "Vencimento",
      "Valor da parcela",
      "Situação",
      "Recebido no mês",
      "Deduções",
      "Taxa ADM",
      "Repasse líquido",
      "Repasse",
    ],
    totals: [
      "Total do mês",
      "",
      "",
      "",
      "",
      money(received),
      money(deductions),
      money(fees),
      money(transfers),
      "",
    ],
  };
}
