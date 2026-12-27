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
    page.getByRole("heading", { name: "Entradas", level: 1, exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Nova entrada" })).toHaveCount(0);
  await page.goto("/financeiro/entradas/novo");
  await expect(
    page.getByRole("heading", { name: "Acesso restrito" }),
  ).toBeVisible();
});

test("registra entrada recebida imediatamente e preserva o histórico de estorno", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto("/financeiro/entradas?mes=2024-01");
  await page.getByRole("link", { name: "Nova entrada" }).click();
  await expect(
    page.getByRole("heading", { name: "Nova entrada" }),
  ).toBeVisible();
  await page
    .getByLabel("Descrição", { exact: true })
    .fill("Entrada fictícia E2E");
  await page.getByLabel("Valor recebido (R$)", { exact: true }).fill("150,00");
  await page
    .getByLabel("Data do recebimento", { exact: true })
    .fill("2024-01-10");
  await expect(page.getByLabel("Vencimento", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Conta bancária", { exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Registrar entrada" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Entrada registrada no caixa" }),
  ).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Entrada fictícia E2E" });
  await expect(row).toContainText("Confirmado");
  await expect(row.getByRole("cell", { name: /R\$\s150,00/ })).toHaveCount(2);
  await expect(row).toContainText(/R\$\s0,00/);

  await page.goto("/financeiro/contas-a-receber");
  await expect(
    page.getByRole("link", { name: "Entrada fictícia E2E" }),
  ).toHaveCount(0);
  await page.goto("/financeiro/entradas?mes=2024-01");
  const exportUrl = await page
    .getByRole("link", { name: "Exportar página" })
    .getAttribute("href");
  expect(exportUrl).toBeTruthy();
  const exported = await page.request.get(exportUrl!);
  expect(exported.ok()).toBe(true);
  expect(await exported.text()).toContain("Entrada fictícia E2E");
  await page.getByRole("link", { name: "Entrada fictícia E2E" }).click();
  await expect(
    page.getByRole("heading", { name: "Entrada fictícia E2E" }),
  ).toBeVisible();
  await page.getByText("Estornar movimentação", { exact: true }).click();
  await page.getByLabel("Data do estorno").fill("2024-01-11");
  await page.getByLabel("Motivo do estorno").fill("Devolução de teste");
  await page.getByRole("button", { name: "Confirmar estorno" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Estorno registrado" }),
  ).toBeVisible();
  await expect(page.getByText("Estornado", { exact: true })).toBeVisible();
  await page.goto("/dashboard?mes=2024-01");
  await page.getByRole("button", { name: "Mostrar dados financeiros" }).click();
  const result = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: "Total com Vanilson" }) });
  await expect(result.getByText(/R\$\s0,00/)).toBeVisible();
});

test("gera saídas recorrentes por competência e preserva o lançamento já criado", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto(
    "/financeiro/contas-a-pagar?mes=2097-01&status=not_cancelled",
  );
  await page.getByRole("link", { name: /Nova despesa (fixa|avulsa)/ }).click();
  await expect(page.getByLabel("Tipo de despesa")).toHaveValue("fixa");
  await expect(
    page.getByRole("heading", { name: /Nova despesa (fixa|avulsa)/ }),
  ).toBeVisible();
  await page.getByLabel("Nome da despesa").fill("Contabilidade fictícia E2E");
  await page.getByLabel("Valor previsto (R$)").fill("299,90");
  await page
    .locator("#formulario")
    .getByLabel("Categoria")
    .selectOption({ label: "Despesas fixas Gran Sul" });
  await page.getByLabel("Dia do vencimento").fill("31");
  await page.getByLabel("Mês inicial").fill("2097-01");
  await page.getByText("Mais opções", { exact: true }).click();
  await page.getByLabel("Mês final (opcional)").fill("2097-03");
  await page.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Despesa fixa salva" }),
  ).toBeVisible();
  await page.goto(
    "/financeiro/contas-a-pagar?mes=2097-02&status=not_cancelled&gerenciar=1",
  );
  await page.getByRole("button", { name: "Gerar previsões" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Nenhuma nova previsão" }),
  ).toBeVisible();
  await page.getByText(/Gerenciar despesas fixas/).click();
  await page
    .getByRole("row")
    .filter({ hasText: "Contabilidade fictícia E2E" })
    .filter({ has: page.getByRole("link", { name: "Ver lançamentos" }) })
    .getByRole("link", { name: "Ver lançamentos" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Despesas fixas Gran Sul", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("28/02/2097", { exact: true })).toBeVisible();
  await expect(
    page
      .locator(".fixed-expense-table tbody")
      .getByRole("row")
      .filter({ hasText: "Contabilidade fictícia E2E" }),
  ).toHaveCount(3);
});

test("despesas fixas têm cadastro simples e pagamento na planilha sem conta bancária", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  const month = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  await page.goto(
    "/financeiro/contas-a-pagar?mes=" + month + "&status=not_cancelled",
  );
  await page.getByRole("link", { name: /Nova despesa (fixa|avulsa)/ }).click();
  await expect(page.getByLabel("Tipo de despesa")).toHaveValue("fixa");
  await expect(page.getByLabel("Conta bancária padrão")).toHaveCount(0);
  await expect(page.getByLabel("Forma de pagamento padrão")).toHaveCount(0);
  await expect(page.locator("#formulario").getByLabel("Categoria")).toHaveValue(
    /.+/,
  );
  await page
    .getByLabel("Nome da despesa")
    .fill("Despesa fixa simplificada E2E");
  await page.getByLabel("Valor previsto (R$)").fill("195,00");
  await page.getByLabel("Dia do vencimento").fill("20");
  await page.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Despesa fixa salva" }),
  ).toBeVisible();
  const row = page
    .locator(".fixed-expense-table tbody")
    .getByRole("row")
    .filter({ hasText: "Despesa fixa simplificada E2E" });
  await expect(
    page.locator(".fixed-expense-table").getByRole("columnheader"),
  ).toHaveText(["Vencimento", "Descrição", "Valor", "Status"]);
  await expect(row).toContainText(/R\$\s195,00/);
  await row
    .getByLabel("Lançar pagamento de Despesa fixa simplificada E2E")
    .click();
  await expect(row.getByLabel("Valor pago (R$)")).toHaveValue("195,00");
  await expect(row.getByLabel("Conta bancária", { exact: true })).toHaveCount(
    0,
  );
  await row.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Pagamento registrado" }),
  ).toBeVisible();
  await expect(row.getByText("Pago", { exact: true })).toBeVisible();
  await expect(row.getByRole("cell", { name: /R\$\s195,00/ })).toHaveCount(1);
  await page
    .getByRole("link", { name: "Despesas avulsas", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Nova despesa avulsa", exact: true })
    .click();
  await expect(page.getByLabel("Tipo de despesa")).toHaveValue("avulsa");
  await page.getByLabel("Nome da despesa").fill("Despesa avulsa unificada E2E");
  await page.getByLabel("Valor previsto (R$)").fill("80,00");
  await page.getByRole("button", { name: "Salvar previsão" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Despesa cadastrada" }),
  ).toBeVisible();
  const avulsa = page
    .locator(".fixed-expense-table tbody")
    .getByRole("row")
    .filter({ hasText: "Despesa avulsa unificada E2E" });
  await expect(
    page.getByRole("heading", { name: "Despesas avulsas", exact: true }),
  ).toBeVisible();
  const avulsaAlert = page.getByRole("region", {
    name: "Alerta de contas a pagar",
  });
  if (await avulsaAlert.isVisible())
    await avulsaAlert
      .getByRole("button", { name: "Fechar alerta de contas a pagar" })
      .click();
  await avulsa
    .getByLabel("Lançar pagamento de Despesa avulsa unificada E2E")
    .click();
  await avulsa.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Pagamento registrado" }),
  ).toBeVisible();
  await expect(avulsa.getByText("Pago", { exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
  await page
    .getByRole("link", { name: "Despesas fixas Gran Sul", exact: true })
    .click();
  await expect(avulsa).toHaveCount(0);
  await expect(row).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Despesas fixas Gran Sul", exact: true }),
  ).toHaveCount(1);
});

test("alerta contas vencidas e de hoje em qualquer tela e reaparece após recarregar", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  const today = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const shift = (days: number) => {
    const date = new Date(today + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const alert = page.getByRole("region", { name: "Alerta de contas a pagar" });
  async function expense(name: string, date: string, value: string) {
    if (
      !(await page
        .getByRole("link", { name: "Nova despesa avulsa", exact: true })
        .isVisible())
    )
      await page
        .getByRole("link", { name: "Despesas avulsas", exact: true })
        .click();
    await page
      .getByRole("link", { name: "Nova despesa avulsa", exact: true })
      .click();
    await page.getByLabel("Nome da despesa").fill(name);
    await page.getByLabel("Valor previsto (R$)").fill(value);
    await page.getByLabel("Vencimento", { exact: true }).fill(date);
    await page.getByRole("button", { name: "Salvar previsão" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Despesa cadastrada" }),
    ).toBeVisible();
  }
  await page.goto("/financeiro/contas-a-pagar");
  if (await alert.isVisible())
    await alert
      .getByRole("button", { name: "Fechar alerta de contas a pagar" })
      .click();
  await expense("Conta vencida alerta E2E", shift(-1), "99,90");
  await expect(
    alert.getByText("Conta vencida alerta E2E", { exact: true }),
  ).toBeVisible();
  await alert
    .getByRole("button", { name: "Fechar alerta de contas a pagar" })
    .click();
  await expect(alert).toHaveCount(0);
  await expense("Conta de hoje alerta E2E", today, "150,00");
  await expense("Conta futura alerta E2E", shift(1), "200,00");
  await page.goto("/dashboard");
  await expect(
    alert.getByText("Conta vencida alerta E2E", { exact: true }),
  ).toBeVisible();
  await expect(
    alert.getByText("Conta de hoje alerta E2E", { exact: true }),
  ).toBeVisible();
  await expect(
    alert.getByText("Conta futura alerta E2E", { exact: true }),
  ).toHaveCount(0);
  await expect(alert.getByText(/R\$\s150,00/)).toBeVisible();
  await expect(alert.getByText("Vence hoje", { exact: true })).toBeVisible();
  await page.goto("/financeiro/saidas/novo");
  await expect(alert).toBeVisible();
  const submit = page.getByRole("button", { name: "Registrar saída" });
  await submit.click({ trial: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await submit.click({ trial: true });
  await expect(alert).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("link", { name: "Proprietários", exact: true }).click();
  await expect(alert).toBeVisible();
  await alert
    .getByRole("button", { name: "Fechar alerta de contas a pagar" })
    .click();
  await expect(alert).toHaveCount(0);
  await page.getByRole("link", { name: "Inquilinos", exact: true }).click();
  await expect(alert).toHaveCount(0);
  await page.reload();
  await expect(
    alert.getByText("Conta de hoje alerta E2E", { exact: true }),
  ).toBeVisible();
});

test("despesas Vanilson aceitam cadastro fixo e avulso na mesma categoria", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto(
    "/financeiro/contas-a-pagar?mes=2098-04&status=not_cancelled&periodo=mes",
  );
  await page
    .getByRole("link", { name: "Despesas Vanilson", exact: true })
    .click();
  await page
    .getByRole("link", { name: "Nova despesa Vanilson", exact: true })
    .click();
  await expect(page.getByLabel("Tipo de despesa")).toHaveValue("avulsa");
  await expect(
    page
      .locator("#formulario")
      .getByLabel("Categoria", { exact: true })
      .locator("option:checked"),
  ).toHaveText("Despesas Vanilson");
  await page.getByLabel("Nome da despesa").fill("Despesa Vanilson avulsa E2E");
  await page.getByLabel("Valor previsto (R$)").fill("100,00");
  await page.getByRole("button", { name: "Salvar previsão" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Despesa cadastrada" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Despesas Vanilson", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Nova despesa Vanilson", exact: true })
    .click();
  await page.getByLabel("Tipo de despesa").selectOption("fixa");
  await expect(
    page
      .locator("#formulario")
      .getByLabel("Categoria", { exact: true })
      .locator("option:checked"),
  ).toHaveText("Despesas Vanilson");
  await page.getByLabel("Nome da despesa").fill("Despesa Vanilson fixa E2E");
  await page.getByLabel("Valor previsto (R$)").fill("200,00");
  await page.getByLabel("Dia do vencimento").fill("12");
  await page.getByRole("button", { name: "Criar despesa recorrente" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Despesa fixa salva" }),
  ).toBeVisible();
  const table = page.locator(".fixed-expense-table");
  await expect(
    table.getByRole("row").filter({ hasText: "Despesa Vanilson avulsa E2E" }),
  ).toBeVisible();
  await expect(
    table.getByRole("row").filter({ hasText: "Despesa Vanilson fixa E2E" }),
  ).toBeVisible();
  await expect(
    table.getByRole("row").filter({ hasText: "Total Vanilson" }),
  ).toContainText(/R\$\s*300,00/);
  await page
    .getByRole("link", { name: "Despesas fixas Gran Sul", exact: true })
    .click();
  await expect(
    table.getByRole("row").filter({ hasText: "Despesa Vanilson" }),
  ).toHaveCount(0);
  await page.goto(
    "/financeiro/contas-a-pagar?mes=2098-05&tipo=vanilson&status=not_cancelled&periodo=mes",
  );
  await expect(
    table.getByRole("row").filter({ hasText: "Despesa Vanilson fixa E2E" }),
  ).toBeVisible();
  await expect(
    table.getByRole("row").filter({ hasText: "Despesa Vanilson avulsa E2E" }),
  ).toHaveCount(0);
});

test("registra taxa bancária e mostra a saída confirmada automaticamente", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page
    .getByRole("link", { name: "Taxas bancárias", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Taxas bancárias", exact: true }).first(),
  ).toBeVisible();
  await page.goto("/financeiro/taxas-bancarias?mes=2025-02");
  await page.getByRole("link", { name: "Nova taxa bancária" }).click();
  await page
    .getByLabel("Descrição", { exact: true })
    .fill("Tarifa bancária E2E");
  await page.getByLabel("Valor (R$)").fill("67,50");
  await page.getByLabel("Data do pagamento").fill("2025-02-10");
  await page.getByRole("button", { name: "Registrar taxa" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Taxa bancária registrada" }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Tarifa bancária E2E" }),
  ).toContainText(/R\$\s*67,50/);
  await expect(
    page.getByRole("row").filter({ hasText: "Total" }),
  ).toContainText(/R\$\s*67,50/);
  await page.goto("/financeiro/saidas?mes=2025-02");
  await expect(
    page.getByRole("row").filter({ hasText: "Tarifa bancária E2E" }),
  ).toContainText("Confirmado");
});

test("saída geral avulsa tem categoria fixa e é paga ao salvar", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  await page.goto("/financeiro/saidas?mes=2025-03");
  await page.getByRole("link", { name: "Nova saída" }).click();
  await expect(page.getByRole("heading", { name: "Nova saída" })).toBeVisible();
  await expect(
    page.getByLabel("Categoria", { exact: true }).locator("option"),
  ).toHaveText(["Despesas avulsas"]);
  await expect(
    page.getByLabel("Categoria", { exact: true }).locator("option:checked"),
  ).toHaveText("Despesas avulsas");
  await page
    .getByLabel("Descrição", { exact: true })
    .fill("Material de escritório E2E");
  await page.getByLabel("Valor pago (R$)", { exact: true }).fill("84,00");
  await page
    .getByLabel("Data do pagamento", { exact: true })
    .fill("2025-03-10");
  await expect(page.getByLabel("Conta bancária", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByLabel("Vencimento", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Registrar saída" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Saída registrada no caixa" }),
  ).toBeVisible();
  const row = page
    .getByRole("row")
    .filter({ hasText: "Material de escritório E2E" });
  await expect(row).toContainText("Confirmado");
  await expect(row.getByRole("cell", { name: /R\$\s*84,00/ })).toHaveCount(2);
  await expect(row).toContainText(/R\$\s*0,00/);
  await page.goto("/dashboard?mes=2025-03");
  await page.getByRole("button", { name: "Mostrar dados financeiros" }).click();
  const march = page
    .getByRole("region", { name: "Histórico dos resultados" })
    .getByRole("link")
    .last();
  await expect(march).toContainText(/-R\$\s*84,00/);
  await march.click();
  await expect(page).toHaveURL(/resumo\?mes=2025-03/);
  const result = page
    .getByRole("heading", { name: "Resultado do mês" })
    .locator("..");
  await expect(result.locator("dd")).toHaveText([
    /R\$\s*0,00/,
    /R\$\s*84,00/,
    /-R\$\s*84,00/,
    /-R\$\s*84,00/,
  ]);
});

test("guias jurídicas registram a saída e reembolsos com total líquido", async ({
  page,
}) => {
  await enter(page, "financeiro@example.test");
  for (const [area, name] of [
    ["proprietarios", "Proprietário guia E2E"],
    ["inquilinos", "Inquilino guia E2E"],
  ]) {
    await page.goto("/cadastros/" + area + "/novo");
    await page.getByLabel("Nome ou razão social").fill(name);
    await page.getByRole("button", { name: "Salvar cadastro" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await page.goto("/financeiro/guias-juridicas?mes=2025-01");
  await page.getByRole("link", { name: "Nova guia jurídica" }).click();
  const form = page.locator("#formulario");
  await form.getByLabel("Data", { exact: true }).fill("2025-01-10");
  await form
    .getByLabel("Proprietário", { exact: true })
    .selectOption({ label: "Proprietário guia E2E" });
  await form
    .getByLabel("Inquilino", { exact: true })
    .selectOption({ label: "Inquilino guia E2E" });
  await form.getByLabel("Valor (R$)", { exact: true }).fill("900,00");
  await form.getByLabel("Reembolso recebido (R$)").fill("300,00");
  await form.getByRole("button", { name: "Registrar guia" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Guia jurídica registrada" }),
  ).toBeVisible();
  const row = page
    .getByRole("row")
    .filter({ hasText: "Proprietário guia E2E" });
  await expect(row).toContainText(/R\$\s*900,00/);
  await expect(row).toContainText(/R\$\s*300,00/);
  await row
    .locator("summary")
    .filter({ hasText: "Registrar reembolso" })
    .click();
  await row.getByLabel("Valor do reembolso (R$)").fill("150,00");
  await row.getByLabel("Data do reembolso", { exact: true }).fill("2025-02-01");
  await row.getByRole("button", { name: "Registrar reembolso" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Reembolso registrado" }),
  ).toBeVisible();
  await expect(row).toContainText(/R\$\s*450,00/);
  await expect(
    page.getByText("Total sem reembolso", { exact: true }).locator(".."),
  ).toContainText(/R\$\s*450,00/);
  await page.goto("/financeiro/saidas?mes=2025-01");
  await page
    .getByLabel("Categoria", { exact: true })
    .selectOption({ label: "Guias jurídicas" });
  await page.getByRole("button", { name: "Filtrar", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Proprietário guia E2E" }),
  ).toContainText("Confirmado");
  await page.goto("/financeiro/entradas?mes=2025-02");
  await expect(
    page.getByRole("row").filter({ hasText: "Reembolso de guia jurídica" }),
  ).toContainText(/R\$\s*150,00/);
});
