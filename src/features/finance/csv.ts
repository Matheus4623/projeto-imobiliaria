import { dateLabel } from "@/features/dashboard/period";
import { currencyField, statusLabels, type financeListSchema } from "./model";
import type { z } from "zod";

function cell(value: string) {
  const text =
    /^[\s]*[=+@-]/.test(value) || /^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function financeCsv(rows: z.infer<typeof financeListSchema>["rows"]) {
  const header = [
    "Descrição",
    "Categoria",
    "Parte",
    "Vencimento",
    "Competência",
    "Previsto (R$)",
    "Confirmado (R$)",
    "Pendente (R$)",
    "Situação",
  ];
  const records = rows.map((row) => [
    row.description,
    row.category_name,
    row.counterparty ?? "",
    dateLabel(row.due_on),
    row.reference_month.slice(0, 7),
    currencyField(row.expected),
    currencyField(row.settled),
    row.status === "cancelled" ? "" : currencyField(row.expected - row.settled),
    statusLabels[row.status],
  ]);
  return (
    "\uFEFF" +
    [header, ...records]
      .map((record) => record.map(cell).join(";"))
      .join("\r\n") +
    "\r\n"
  );
}
