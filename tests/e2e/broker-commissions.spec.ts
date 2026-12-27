import { expect, test } from "@playwright/test";
import { PDFDocument } from "pdf-lib";

test("lança corretagem, filtra pendentes e confirma pagamento", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("financeiro@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia-123");
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
  await expect(
    page.getByRole("heading", { name: "Visão geral financeira" }),
  ).toBeVisible();
  await page.goto("/cadastros/parceiros/novo");
  await page
    .getByLabel("Nome ou razão social", { exact: true })
    .fill("Corretor E2E");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Corretor E2E", exact: true }),
  ).toBeVisible();
  await page.goto("/financeiro/corretagens?mes=2025-01");
  await page.getByRole("link", { name: "Corretor E2E", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Corretagem · Corretor E2E" }),
  ).toBeVisible();
  for (const [description, value] of [
    ["Primeira comissão", "600,00"],
    ["Segunda comissão", "1000,00"],
  ]) {
    await page.getByRole("button", { name: "Adicionar lançamento" }).click();
    await page.getByLabel("Descrição", { exact: true }).fill(description);
    await page
      .getByLabel("Valor do fechamento (R$)", { exact: true })
      .fill(value);
    await page.getByLabel("Comissão (%)", { exact: true }).fill("50,00");
    await page.getByRole("button", { name: "Salvar lançamento" }).click();
    await expect(
      page.getByRole("row").filter({ hasText: description }),
    ).toContainText("Pendente");
  }
  const table = page.getByRole("region", { name: "Lançamentos de corretagem" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Descrição",
    "Valor",
    "À receber",
    "Status",
  ]);
  await page.getByRole("button", { name: "Lançar pagamento" }).click();
  await expect(
    page.getByRole("button", { name: "Confirmar pagamento" }),
  ).toBeDisabled();
  await page.getByRole("checkbox", { name: /Segunda comissão/ }).check();
  await expect(page.getByLabel("Valor pago (R$)", { exact: true })).toHaveValue(
    "500,00",
  );
  await page
    .getByLabel("Data do pagamento", { exact: true })
    .fill("2025-01-20");
  await page.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(
    table.getByRole("row").filter({ hasText: "Segunda comissão" }),
  ).toContainText("Pago");
  await expect(
    table.getByRole("row").filter({ hasText: "Primeira comissão" }),
  ).toContainText("Pendente");
  await page.getByRole("button", { name: "Pendentes", exact: true }).click();
  await expect(
    table.getByRole("row").filter({ hasText: "Segunda comissão" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Lançar pagamento" }).click();
  await page.getByRole("checkbox", { name: /Primeira comissão/ }).check();
  await expect(page.getByLabel("Valor pago (R$)", { exact: true })).toHaveValue(
    "300,00",
  );
  await page
    .getByLabel("Data do pagamento", { exact: true })
    .fill("2025-01-21");
  await page.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(
    page.getByRole("button", { name: "Lançar pagamento" }),
  ).toBeDisabled();
  await expect(
    table.getByRole("row").filter({ hasText: "Primeira comissão" }),
  ).toContainText("Pago");
  const historyUrl = await page
    .getByRole("link", { name: "Imprimir histórico", exact: true })
    .getAttribute("href");
  expect(historyUrl).toBeTruthy();
  const report = await page.request.get(historyUrl!);
  expect(report.ok()).toBe(true);
  expect(report.headers()["content-type"]).toContain("application/pdf");
  expect(report.headers()["content-disposition"]).toContain(
    "corretagem-corretor-e2e-2025-01.pdf",
  );
  const document = await PDFDocument.load(await report.body());
  expect(document.getPageCount()).toBeGreaterThan(0);
  await page.goto("/cadastros/parceiros/novo");
  await page
    .getByLabel("Nome ou razão social", { exact: true })
    .fill("Outro corretor E2E");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Outro corretor E2E", exact: true }),
  ).toBeVisible();
  await page.goto("/financeiro/corretagens?mes=2025-01");
  await page
    .getByLabel("Corretor", { exact: true })
    .selectOption({ label: "Corretor E2E" });
  await page.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Outro corretor E2E", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Imprimir histórico de Corretor E2E" }),
  ).toHaveAttribute("href", historyUrl!);
  await page.getByRole("link", { name: "Pagos", exact: true }).click();
  await expect(
    page.getByLabel("Corretor", { exact: true }).locator("option:checked"),
  ).toHaveText("Corretor E2E");
  await page.goto("/financeiro/corretagens?mes=2025-01&status=paid");
  await expect(
    page.getByRole("link", { name: "Corretor E2E", exact: true }),
  ).toBeVisible();
  await page.goto("/financeiro/corretagens?mes=2025-01&status=pending");
  await expect(
    page.getByRole("link", { name: "Corretor E2E", exact: true }),
  ).toHaveCount(0);
});
