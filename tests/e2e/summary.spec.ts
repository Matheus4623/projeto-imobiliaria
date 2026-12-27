import { expect, test } from "@playwright/test";

test("Resumo mantém bancos cadastrados e separa os saldos de cada mês", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill("admin@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia-123");
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
  await page.getByRole("link", { name: "Resumo", exact: true }).first().click();
  await expect(page).toHaveURL(/financeiro\/resumo/);
  await page.goto("/financeiro/resumo?mes=2040-05");
  await page
    .getByLabel("Saldo do mês anterior", { exact: true })
    .fill("-250,00");
  await page.getByLabel("Bradesco", { exact: true }).fill("1.250,55");
  await page.getByRole("button", { name: "Adicionar banco" }).click();
  await page.getByLabel("Nome do banco").fill("Banco Resumo Teste");
  await page.getByRole("button", { name: "Cadastrar banco" }).click();
  const added = page.getByLabel("Banco Resumo Teste", { exact: true });
  await expect(added).toBeVisible();
  await added.fill("99,45");
  await expect(page.getByText("Saldo final").locator("span")).toHaveText(
    /1\.100,00/,
  );
  await page.getByRole("button", { name: "Salvar saldos" }).click();
  await expect(page.getByText("Saldos salvos.")).toBeVisible();
  await page.reload();
  await expect(added).toHaveValue("99,45");
  await page.goto("/dashboard?mes=2040-05");
  await page.getByRole("button", { name: "Mostrar dados financeiros" }).click();
  await expect(page.getByRole("article").locator(".metric-amount")).toHaveText(
    Array(4).fill(/R\$\s*0,00/),
  );
  await page.getByRole("link", { name: "Ver resumo completo" }).click();
  await expect(page).toHaveURL(/resumo\?mes=2040-05/);
  await expect(page.getByText("Saldo final").locator("span")).toHaveText(
    /1\.100,00/,
  );
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(page).toHaveURL(/mes=2040-06/);
  await expect(added).toHaveValue("0,00");
  await expect(
    page.getByLabel("Saldo do mês anterior", { exact: true }),
  ).toHaveValue("0,00");
});
