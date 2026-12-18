import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });

async function enter(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia-123");
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
  await expect(
    page.getByRole("heading", { name: "Visão geral financeira" }),
  ).toBeVisible();
}

test("permite consultar as entradas ao perfil somente leitura", async ({
  page,
}) => {
  await enter(page, "equipe@example.test");
  await page.goto("/financeiro/entradas");
  await expect(
    page.getByRole("heading", { name: "Entradas", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Nova entrada" })).toHaveCount(0);
  await page.goto("/financeiro/entradas/novo");
  await expect(
    page.getByRole("heading", { name: "Acesso restrito" }),
  ).toBeVisible();
});

test("cadastra uma previsão, confirma uma parte e estorna pelo histórico", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto("/financeiro/entradas?mes=2025-01");
  await page.getByRole("link", { name: "Nova entrada" }).click();
  await expect(
    page.getByRole("heading", { name: "Nova entrada" }),
  ).toBeVisible();
  await page
    .getByLabel("Descrição", { exact: true })
    .fill("Entrada fictícia E2E");
  await page
    .getByLabel("Categoria", { exact: true })
    .selectOption({ label: "Entradas avulsas" });
  await page.getByLabel("Valor previsto (R$)", { exact: true }).fill("150,00");
  await page.getByLabel("Vencimento", { exact: true }).fill("2099-03-10");
  await page.getByRole("button", { name: "Salvar previsão" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Previsão cadastrada" }),
  ).toBeVisible();
  await expect(page.getByText("Nenhuma movimentação confirmada")).toBeVisible();
  await expect(page).toHaveURL(/\/financeiro\/entradas\?/);

  await page.getByLabel("Valor recebido (R$)").fill("60,40");
  await page.getByLabel("Data da movimentação").fill("2025-01-10");
  await page
    .getByLabel("Conta bancária", { exact: true })
    .selectOption({ label: "Conta operacional de teste" });
  await page
    .getByLabel("Forma de pagamento", { exact: true })
    .selectOption({ label: "Pix" });
  await page.getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Movimentação confirmada no caixa" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "Entrada fictícia E2E" })
      .getByText(/R\$\s89,60/),
  ).toBeVisible();

  await page.goto("/financeiro/contas-a-receber");
  const exportUrl = await page
    .getByRole("link", { name: "Exportar página" })
    .getAttribute("href");
  expect(exportUrl).toBeTruthy();
  const exported = await page.request.get(exportUrl!);
  expect(exported.ok()).toBe(true);
  expect(exported.headers()["content-type"]).toContain("text/csv");
  expect(await exported.text()).toContain("Entrada fictícia E2E");
  await page.getByRole("link", { name: "Entrada fictícia E2E" }).click();
  await expect(
    page.getByRole("heading", { name: "Entrada fictícia E2E" }),
  ).toBeVisible();
  await page.getByText("Estornar movimentação", { exact: true }).click();
  await page.getByLabel("Data do estorno").fill("2025-01-11");
  await page.getByLabel("Motivo do estorno").fill("Devolução de teste");
  await page.getByRole("button", { name: "Confirmar estorno" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Estorno registrado" }),
  ).toBeVisible();
  await expect(page.getByText("Estornado", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Motivo do estorno · Devolução de teste"),
  ).toBeVisible();

  await page.goto("/dashboard?mes=2025-01");
  const result = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Resultado de caixa" }) });
  await expect(result.getByText(/R\$\s0,00/)).toBeVisible();
});

test("gera saídas recorrentes por competência e preserva o lançamento já criado", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto("/financeiro/despesas-fixas");
  await page.getByRole("link", { name: "Nova despesa recorrente" }).click();
  await expect(
    page.getByRole("heading", { name: "Nova despesa recorrente" }),
  ).toBeVisible();
  await page.getByLabel("Nome da despesa").fill("Contabilidade fictícia E2E");
  await page.getByLabel("Valor previsto (R$)").fill("299,90");
  await page
    .getByLabel("Categoria")
    .selectOption({ label: "Despesas fixas Gran Sul" });
  await page.getByLabel("Dia do vencimento").fill("31");
  await page.getByLabel("Mês inicial").fill("2097-01");
  await page.getByLabel("Mês final (opcional)").fill("2097-03");
  await page.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Recorrência salva" }),
  ).toBeVisible();
  await page.getByLabel("Mês para gerar").fill("2097-02");
  await page.getByRole("button", { name: "Gerar previsões" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhuma nova previsão" }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Ver lançamentos", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Lançamentos da recorrência" }),
  ).toBeVisible();
  await expect(page.getByText("28/02/2097", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Contabilidade fictícia E2E" }),
  ).toHaveCount(3);
});
