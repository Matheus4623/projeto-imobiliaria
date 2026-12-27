import { availableTransfer } from "./payout-values";
import { jsPDF } from "jspdf";
import { autoTable, type UserOptions } from "jspdf-autotable";
import { dateLabel, money, monthLabel } from "@/features/dashboard/period";
import { statusLabels, todayInBrazil } from "@/features/finance/model";
import type { OwnerRentReport } from "./data";

const navy = "#13202d";
const gold = "#dbbc7d";
const muted = "#596a80";
const margin = 12;
const top = 28;
const bottom = 14;
const formatMoney = (amount: bigint) => money(amount).replace(/\u00a0/g, " ");
const total = <T>(rows: T[], select: (row: T) => bigint) =>
  rows.reduce((sum, row) => sum + select(row), 0n);

function rentBalance(row: OwnerRentReport["detail"]["rows"][number]) {
  if (row.cancelled) return 0n;
  const rent = row.rent > row.paid ? row.rent - row.paid : 0n;
  const iptu =
    !row.iptu_cancelled && row.iptu > row.iptu_received
      ? row.iptu - row.iptu_received
      : 0n;
  const condo =
    row.condo_expected > row.condo_received
      ? row.condo_expected - row.condo_received
      : 0n;
  return rent + iptu + condo;
}

function rentStatus(
  row: OwnerRentReport["detail"]["rows"][number],
  today: string,
) {
  if (row.cancelled) return "Cancelado";
  if (rentBalance(row) === 0n) return "Pago";
  return row.due_on && row.due_on < today ? "Vencido" : "Pendente";
}

function guide(value: bigint, expected: bigint, destination: string | null) {
  return [
    formatMoney(value),
    destination === "owner"
      ? "Proprietário"
      : destination === "agency"
        ? "Imobiliária"
        : "",
    expected > value ? "Prev. " + formatMoney(expected) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function ownerRentReportPdf(
  report: OwnerRentReport,
  month: string,
  logo?: Uint8Array,
) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
    compress: true,
  });
  const { detail, payout } = report;
  const today = todayInBrazil();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = top;
  doc.setProperties({
    title:
      "Demonstrativo de aluguéis - " + detail.owner + " - " + monthLabel(month),
    author: "Gran Sul Imóveis",
    subject: "Demonstrativo mensal do proprietário",
  });

  function section(
    title: string,
    head: string[],
    body: string[][],
    widths: number[],
    foot?: string[],
    numeric: number[] = [],
  ) {
    if (y + 17 > pageHeight - bottom) {
      doc.addPage();
      y = top;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(navy);
    doc.text(title, margin, y);
    if (!body.length) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(muted);
      doc.text("Nenhum registro nesta competência.", margin, y + 5);
      y += 12;
      return;
    }
    const columnStyles: UserOptions["columnStyles"] = {};
    widths.forEach((cellWidth, index) => {
      columnStyles[index] = {
        cellWidth,
        halign: numeric.includes(index) ? "right" : "left",
      };
    });
    autoTable(doc, {
      startY: y + 4,
      margin: { top, bottom, left: margin, right: margin },
      head: [head],
      body,
      foot: foot ? [foot] : undefined,
      showHead: "everyPage",
      showFoot: "lastPage",
      theme: "grid",
      rowPageBreak: "avoid",
      styles: {
        font: "helvetica",
        fontSize: 7.6,
        cellPadding: 1.5,
        valign: "middle",
        overflow: "linebreak",
        lineColor: "#dce2e8",
        lineWidth: 0.15,
        textColor: navy,
      },
      headStyles: {
        fillColor: navy,
        textColor: "#ffffff",
        fontStyle: "bold",
        fontSize: 7.6,
      },
      footStyles: { fillColor: "#f2ead8", textColor: navy, fontStyle: "bold" },
      alternateRowStyles: { fillColor: "#f7f9fb" },
      columnStyles,
      didParseCell(cell) {
        if (cell.section !== "body") return;
        const label = cell.cell.text.join(" ");
        if (label === "Vencido" || label === "Atrasado") {
          cell.cell.styles.textColor = "#a22525";
          cell.cell.styles.fontStyle = "bold";
        }
        if (label === "Pago" || label === "Confirmado") {
          cell.cell.styles.textColor = "#14723d";
          cell.cell.styles.fontStyle = "bold";
        }
        if (label === "Pendente" || label === "Parcial") {
          cell.cell.styles.textColor = "#8a5421";
          cell.cell.styles.fontStyle = "bold";
        }
      },
    });
    y =
      (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable
        .finalY + 9;
  }

  const lateGross = total(
    detail.late_receipts,
    (row) => row.rent + row.interest + row.iptu + row.condo,
  );
  const metrics = [
    {
      label: "Recebimentos da competência",
      value: detail.received_totals.collected,
    },
    { label: "Recebimentos de meses anteriores", value: lateGross },
    { label: "Valor já repassado", value: payout.paid_total },
    {
      label: "Saldo a repassar",
      value:
        payout.agreement_balance > 0n
          ? availableTransfer(payout.suggested, payout.agreement_balance)
          : payout.suggested,
    },
  ];
  const boxWidth = (pageWidth - margin * 2 - 9) / 4;
  metrics.forEach((metric, index) => {
    const x = margin + index * (boxWidth + 3);
    doc.setFillColor(index === 3 ? "#f2ead8" : "#f4f6f8");
    doc.roundedRect(x, y, boxWidth, 17, 1.7, 1.7, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(muted);
    doc.text(metric.label, x + 3, y + 5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(navy);
    const value = formatMoney(metric.value);
    if (doc.getTextWidth(value) > boxWidth - 6) doc.setFontSize(11);
    doc.text(value, x + 3, y + 13);
  });
  y += 24;

  const rows = detail.rows;
  const percent = new Intl.NumberFormat("pt-BR", {
    style: "percent",
    maximumFractionDigits: 2,
  });
  section(
    "Inquilinos da competência",
    [
      "Vencimento",
      "Inquilino e endereço",
      "Aluguel previsto",
      "Aluguel recebido",
      "Multa / juros",
      "Subtotal",
      "IPTU",
      "Condomínio",
      "Despesas",
      "Taxa ADM",
      "Repasse",
      "Saldo em aberto",
      "Status",
    ],
    rows.map((row) => [
      row.due_on ? dateLabel(row.due_on) : "-",
      row.tenant + "\n" + (row.address || row.property),
      formatMoney(row.rent),
      formatMoney(row.paid),
      formatMoney(row.interest),
      formatMoney(row.received_subtotal),
      guide(
        row.iptu_received,
        row.iptu_cancelled ? 0n : row.iptu,
        row.iptu_destination,
      ),
      guide(row.condo_received, row.condo_expected, row.condo_destination),
      formatMoney(row.expenses - row.iptu_paid),
      percent.format(row.administration_bps / 10000) +
        "\n" +
        formatMoney(row.received_fee),
      row.cancelled ? "-" : formatMoney(row.transfer),
      formatMoney(rentBalance(row)),
      rentStatus(row, today),
    ]),
    [20, 44, 20, 20, 16, 19, 19, 19, 17, 19, 20, 19, 21],
    [
      "Total",
      "",
      formatMoney(detail.rent),
      formatMoney(detail.received_totals.rent),
      formatMoney(detail.received_totals.interest),
      formatMoney(detail.received_totals.subtotal),
      formatMoney(detail.received_totals.iptu),
      formatMoney(detail.received_totals.condo),
      formatMoney(detail.received_totals.expenses),
      formatMoney(detail.received_totals.fee),
      formatMoney(detail.received_totals.transfer),
      formatMoney(total(rows, rentBalance)),
      "",
    ],
    [2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  );

  if (detail.late_receipts.length) {
    const late = detail.late_receipts;
    section(
      "Recebimentos de meses anteriores",
      [
        "Competência original",
        "Inquilino e endereço",
        "Último recebimento",
        "Aluguel",
        "Multa / juros",
        "Subtotal",
        "IPTU",
        "Condomínio",
        "Despesas",
        "Taxa ADM",
        "Repasse",
      ],
      late.map((row) => [
        monthLabel(row.reference_month),
        row.tenant + "\n" + row.address,
        dateLabel(row.received_on),
        formatMoney(row.rent),
        formatMoney(row.interest),
        formatMoney(row.rent + row.interest),
        formatMoney(row.iptu),
        formatMoney(row.condo),
        formatMoney(row.expenses),
        formatMoney(row.fee),
        formatMoney(row.transfer),
      ]),
      [27, 48, 22, 22, 19, 23, 20, 22, 21, 22, 27],
      [
        "Total",
        "",
        "",
        formatMoney(total(late, (r) => r.rent)),
        formatMoney(total(late, (r) => r.interest)),
        formatMoney(total(late, (r) => r.rent + r.interest)),
        formatMoney(total(late, (r) => r.iptu)),
        formatMoney(total(late, (r) => r.condo)),
        formatMoney(total(late, (r) => r.expenses)),
        formatMoney(total(late, (r) => r.fee)),
        formatMoney(total(late, (r) => r.transfer)),
      ],
      [3, 4, 5, 6, 7, 8, 9, 10],
    );
  }
  if (detail.later_payout_months.length) {
    section(
      "Recebimentos destinados a repasses de meses posteriores",
      ["Competência do repasse", "Valor recebido"],
      detail.later_payout_months.map((row) => [
        monthLabel(row.month),
        formatMoney(row.amount),
      ]),
      [200, 73],
      undefined,
      [1],
    );
  }
  if (detail.overdue_months.length) {
    const overdue = detail.overdue_months.flatMap((entry) =>
      entry.tenants.length
        ? entry.tenants.map((tenant) => [
            monthLabel(entry.reference_month),
            tenant.tenant,
            formatMoney(tenant.balance),
          ])
        : [
            [
              monthLabel(entry.reference_month),
              String(entry.count) + " aluguel(is)",
              formatMoney(entry.balance),
            ],
          ],
    );
    section(
      "Aluguéis vencidos de competências anteriores",
      ["Competência", "Inquilino", "Saldo em aberto"],
      overdue,
      [50, 160, 63],
      [
        "Total",
        "",
        formatMoney(total(detail.overdue_months, (row) => row.balance)),
      ],
      [2],
    );
  }
  section(
    "Despesas da competência",
    [
      "Imóvel / inquilino",
      "Descrição",
      "Valor lançado",
      "Pago",
      "Vinculado a repasses",
      "Disponível para desconto",
      "Situação",
    ],
    report.expenses.map((row) => [
      row.property + (row.tenant ? "\n" + row.tenant : ""),
      row.description,
      formatMoney(row.expected),
      formatMoney(row.paid),
      formatMoney(row.deducted),
      formatMoney(row.available),
      statusLabels[row.status],
    ]),
    [53, 83, 26, 26, 30, 31, 24],
    [
      "Total",
      "",
      formatMoney(
        total(
          report.expenses.filter((row) => row.status !== "cancelled"),
          (row) => row.expected,
        ),
      ),
      formatMoney(total(report.expenses, (row) => row.paid)),
      formatMoney(total(report.expenses, (row) => row.deducted)),
      formatMoney(total(report.expenses, (row) => row.available)),
      "",
    ],
    [2, 3, 4, 5],
  );
  if (report.previous_expenses.length) {
    section(
      "Despesas anteriores consideradas no repasse",
      [
        "Competência original",
        "Imóvel / inquilino",
        "Descrição",
        "Valor considerado",
      ],
      report.previous_expenses.map((row) => [
        monthLabel(row.reference_month),
        row.property + "\n" + row.tenant,
        row.description,
        formatMoney(row.amount),
      ]),
      [46, 75, 119, 33],
      [
        "Total",
        "",
        "",
        formatMoney(total(report.previous_expenses, (row) => row.amount)),
      ],
      [3],
    );
  }
  const agreements = report.agreements;
  if (agreements.rows.length) {
    section(
      "Acordos",
      agreements.columns,
      agreements.rows.map((row) => row.cells),
      [52, 17, 23, 26, 35, 27, 23, 21, 26, 23],
      agreements.totals,
      [3, 5, 6, 7, 8],
    );
  }
  const discounts = [
    ...detail.discounts.map((row) => ({
      ...row,
      reference_month: month + "-01",
    })),
    ...detail.late_discounts,
  ];
  if (discounts.length > 0) {
    section(
      "Adiantamentos",
      ["Competência", "Descrição", "Valor"],
      discounts.map((row) => [
        monthLabel(row.reference_month),
        row.description,
        formatMoney(row.amount),
      ]),
      [48, 175, 50],
      ["Total", "", formatMoney(total(discounts, (row) => row.amount))],
      [2],
    );
  }
  if (payout.agreement_balance > 0n || payout.agreement_paid > 0n) {
    section(
      "Saldo por tipo de repasse",
      ["Origem", "Já repassado", "Saldo a repassar"],
      [
        [
          "Aluguéis",
          formatMoney(payout.paid_total - payout.agreement_paid),
          formatMoney(payout.suggested),
        ],
        [
          "Acordos",
          formatMoney(payout.agreement_paid),
          formatMoney(payout.agreement_balance),
        ],
      ],
      [119, 77, 77],
      undefined,
      [1, 2],
    );
  }
  if (report.payouts.length) {
    section(
      "Repasses registrados",
      ["Data", "Aluguel com IPTU", "Acordos", "Total transferido", "Situação"],
      report.payouts.map((row) => [
        dateLabel(row.date),
        formatMoney(row.amount - row.agreement),
        formatMoney(row.agreement),
        formatMoney(row.settled),
        statusLabels[row.status],
      ]),
      [46, 58, 54, 62, 53],
      [
        "Total",
        "",
        "",
        formatMoney(total(report.payouts, (row) => row.settled)),
        "",
      ],
      [1, 2, 3],
    );
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    if (logo) doc.addImage(logo, "PNG", margin, 4, 17, 17);
    const x = logo ? margin + 21 : margin;
    doc.setFont("helvetica", "bold");
    doc.setTextColor(navy);
    doc.setFontSize(15);
    doc.text("Demonstrativo de aluguéis", x, 10);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const heading = detail.owner + " | " + monthLabel(month);
    const maxHeadingWidth = pageWidth - x - margin;
    if (doc.getTextWidth(heading) > maxHeadingWidth) doc.setFontSize(8);
    doc.text(heading, x, 17);
    doc.setDrawColor(gold);
    doc.setLineWidth(0.7);
    doc.line(margin, 23, pageWidth - margin, 23);
    doc.setDrawColor("#dce2e8");
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setTextColor(muted);
    doc.setFontSize(8);
    doc.text(
      "Gran Sul Imóveis | Emitido em " + dateLabel(today),
      margin,
      pageHeight - 6,
    );
    doc.text(
      "Página " + page + " de " + pages,
      pageWidth - margin,
      pageHeight - 6,
      { align: "right" },
    );
  }
  return doc.output("arraybuffer");
}
