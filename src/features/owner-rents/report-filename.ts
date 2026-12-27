export function ownerRentReportFilename(owner: string, month: string) {
  const slug = owner
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return "relatorio-alugueis-" + (slug ? slug + "-" : "") + month + ".pdf";
}
