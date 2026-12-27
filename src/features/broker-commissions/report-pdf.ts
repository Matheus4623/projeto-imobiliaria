import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { dateLabel, monthLabel } from "@/features/dashboard/period";
import { todayInBrazil } from "@/features/finance/model";
import { brokerStatementRows, money, type BrokerDetail } from "./model";

const navy = "#13202d",
  gold = "#dbbc7d",
  muted = "#596a80";
const formatMoney = (value: number) => money(value).replace(/\u00a0/g, " ");
export function brokerReportPdf(
  data: BrokerDetail,
  month: string,
  logo?: Uint8Array,
) {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const width = doc.internal.pageSize.getWidth(),
    height = doc.internal.pageSize.getHeight();
  const margin = 14,
    top = 30,
    bottom = 15;
  doc.setProperties({
    title: `Histórico de corretagem - ${data.name} - ${monthLabel(month)}`,
    author: "Gran Sul Imóveis",
  });
  let y = top;
  function section(
    title: string,
    head: string[],
    body: string[][],
    foot?: string[],
    numeric: number[] = [],
  ) {
    if (y + 24 > height - bottom) {
      doc.addPage();
      y = top;
    }
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(navy);
    doc.text(title, margin, y);
    autoTable(doc, {
      startY: y + 4,
      margin: { top, bottom, left: margin, right: margin },
      head: [head],
      body: body.length
        ? body
        : [
            [
              "Nenhum registro nesta competência.",
              ...head.slice(1).map(() => ""),
            ],
          ],
      foot: foot ? [foot] : undefined,
      showHead: "everyPage",
      showFoot: "lastPage",
      theme: "striped",
      styles: {
        font: "helvetica",
        fontSize: 9,
        cellPadding: 3,
        overflow: "linebreak",
        textColor: navy,
      },
      headStyles: { fillColor: navy, textColor: "#ffffff" },
      footStyles: { fillColor: "#eee5d2", textColor: navy, fontStyle: "bold" },
      columnStyles: Object.fromEntries(
        numeric.map((index) => [index, { halign: "right" }]),
      ),
    });
    y =
      (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable
        .finalY + 10;
  }
  const rows = brokerStatementRows(data);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(navy);
  doc.text(`À receber: ${formatMoney(data.totals.balance)}`, margin, y);
  y += 10;
  section(
    `Corretagem ${data.name}`,
    ["Descrição", "Valor", "À receber", "Status"],
    rows.map((row) => [
      row.description,
      row.amount === null ? "-" : formatMoney(row.amount),
      formatMoney(row.receivable),
      row.status === "paid"
        ? "Pago"
        : row.status === "pending"
          ? "Pendente"
          : "-",
    ]),
    [
      "Total",
      formatMoney(rows.reduce((sum, row) => sum + (row.amount ?? 0), 0)),
      formatMoney(rows.reduce((sum, row) => sum + row.receivable, 0)),
      "",
    ],
    [1, 2],
  );
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    if (logo) doc.addImage(logo, "PNG", margin, 4, 17, 17);
    const x = logo ? margin + 21 : margin;
    doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(navy);
    doc.text("Histórico de corretagem", x, 10);
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.text(`${data.name} | ${monthLabel(month)}`, x, 17, {
      maxWidth: width - x - margin,
    });
    doc.setDrawColor(gold).setLineWidth(0.7);
    doc.line(margin, 24, width - margin, 24);
    doc.setFontSize(8).setTextColor(muted);
    doc.text(
      `Gran Sul Imóveis | Emitido em ${dateLabel(todayInBrazil())}`,
      margin,
      height - 7,
    );
    doc.text(`Página ${page} de ${pages}`, width - margin, height - 7, {
      align: "right",
    });
  }
  return doc.output("arraybuffer");
}
