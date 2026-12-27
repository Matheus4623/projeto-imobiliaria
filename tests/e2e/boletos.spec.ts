import { expect, test } from "@playwright/test";

test("salva quantidades e taxas mensais dos boletos em entradas", async ({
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
  await page.goto("/financeiro/boletos?mes=2025-04");
  const table = page.getByRole("region", { name: "Controle de boletos" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Boletos",
    "Quantidade",
    /Taxa do boleto/,
  ]);
  await page.getByLabel("Quantidade de boletos gerados").fill("100");
  await page.getByLabel("Quantidade de boletos compensados").fill("80");
  await expect(
    table.getByRole("row").filter({ hasText: "Gerados" }),
  ).toContainText(/R\$\s*550,00/);
  await expect(
    table.getByRole("row").filter({ hasText: "Compensados" }),
  ).toContainText(/R\$\s*440,00/);
  await expect(
    table.getByRole("row").filter({ hasText: "Diferença" }),
  ).toContainText(/R\$\s*110,00/);
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Boletos salvos" }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Quantidade de boletos gerados")).toHaveValue(
    "100",
  );
  await expect(
    page.getByLabel("Quantidade de boletos compensados"),
  ).toHaveValue("80");
  await page.goto("/financeiro/entradas?mes=2025-04");
  const entry = page
    .getByRole("row")
    .filter({ hasText: "Taxas de boletos compensados" });
  await expect(entry).toContainText(/R\$\s*440,00/);
  await expect(entry).toContainText("Confirmado");
});
