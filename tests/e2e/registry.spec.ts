import { expect, test } from "@playwright/test";

test("recebe aluguel, edita despesas e retorna pagamento a pendente sem página de lançamento", async ({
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

  for (const [area, name] of [
    ["proprietarios", "Proprietária teste"],
    ["inquilinos", "Inquilino teste"],
    ["parceiros", "Parceiro teste"],
  ]) {
    await page.goto("/cadastros/" + area + "/novo");
    await page.getByLabel("Nome ou razão social", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Salvar cadastro" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }

  await page.goto("/cadastros/imoveis/novo");
  await page.getByLabel("Código interno", { exact: true }).fill("IM-E2E");
  await page.getByLabel("Endereço", { exact: true }).fill("Rua do teste");
  await page.getByLabel("Taxa administrativa (%)").fill("10,00");
  await page.getByLabel("Tem IPTU?").selectOption({ label: "Sim" });
  await page.getByLabel("IPTU por boleto (R$)").fill("75,00");
  await page
    .getByLabel("Quem paga a guia do IPTU?")
    .selectOption({ label: "Proprietário" });
  await page
    .getByLabel("Proprietário", { exact: true })
    .selectOption({ label: "Proprietária teste" });
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "IM-E2E", exact: true }),
  ).toBeVisible();

  await page.goto("/cadastros/contratos/novo");
  await page.getByLabel("Código interno", { exact: true }).fill("CT-E2E");
  await page
    .getByLabel("Imóvel", { exact: true })
    .selectOption({ label: "IM-E2E" });
  await page
    .getByLabel("Inquilino", { exact: true })
    .selectOption({ label: "Inquilino teste" });
  await page.getByLabel("Início da vigência").fill("2027-01-01");
  await page.getByLabel("Fim da vigência").fill("2027-12-31");
  await page.getByLabel("Aluguel (R$)", { exact: true }).fill("1750,00");
  await page.getByLabel("Dia de vencimento").fill("10");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "CT-E2E", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Proprietária teste", exact: true }),
  ).toBeVisible();
  const detailUrl = page.url();

  await page.goto("/financeiro/alugueis?mes=2027-01");
  await page
    .getByRole("link", { name: "Proprietária teste", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Despesas de proprietários", exact: true }),
  ).toHaveCount(0);
  const tenantRow = page
    .getByRole("row")
    .filter({ hasText: "Inquilino teste" });
  await expect(tenantRow).toContainText("Rua do teste");
  await expect(
    tenantRow.getByRole("cell", { name: "10/01/2027", exact: true }),
  ).toBeVisible();
  const ownerRentsUrl = page.url();
  await expect(tenantRow).toContainText("10%");
  await expect(
    page.getByRole("button", { name: "Lançar repasse" }),
  ).toBeDisabled();
  await expect(tenantRow).toContainText("Guia paga pelo proprietário");
  await expect(tenantRow).not.toContainText(/IPTU recebido R\$/);
  await expect(tenantRow).toContainText(/R\$\s*1\.575,00/);
  const pendingStatus = tenantRow.getByText("Pendente", { exact: true });
  await expect(pendingStatus).toHaveClass(/finance-status-pending/);
  await pendingStatus.click();
  await page
    .getByLabel("Aluguel recebido (R$)", { exact: true })
    .fill("900,00");
  await expect(
    page.getByLabel("IPTU recebido (R$)", { exact: true }),
  ).toHaveValue("75,00");
  await page
    .getByLabel("Data da movimentação", { exact: true })
    .fill("2025-12-20");
  const receiptForm = tenantRow.getByRole("form", {
    name: "Recebimento de Inquilino teste",
  });
  await expect(
    receiptForm.getByLabel("Conta bancária", { exact: true }),
  ).toHaveCount(0);
  await expect(
    receiptForm.getByLabel("Forma de pagamento", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(
    page.getByText("Recebimento de aluguel confirmado.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("columnheader", { name: "Total pago", exact: true }),
  ).toBeVisible();
  await expect(
    tenantRow.getByRole("cell", { name: /^R\$\s*975,00$/ }),
  ).toBeVisible();
  await expect(
    tenantRow.getByRole("link", { name: "Ver lançamento", exact: true }),
  ).toHaveCount(0);
  await expect(pendingStatus).toHaveClass(/finance-status-pending/);
  if (
    !(await tenantRow
      .getByLabel("Valor recebido (R$)", { exact: true })
      .isVisible())
  )
    await pendingStatus.click();
  await tenantRow
    .getByLabel("Valor recebido (R$)", { exact: true })
    .fill("850,00");
  await tenantRow
    .getByLabel("Data da movimentação", { exact: true })
    .fill("2026-01-02");
  await tenantRow
    .getByRole("button", { name: "Confirmar recebimento" })
    .click();
  const paidStatus = tenantRow.getByText("Pago", { exact: true });
  await expect(paidStatus).toHaveClass(/finance-status-paid/);
  await expect(
    tenantRow.getByRole("cell", { name: /^R\$\s*1\.825,00$/ }),
  ).toBeVisible();
  await expect(pendingStatus).toHaveCount(0);
  await expect(tenantRow).toContainText("Guia paga pelo proprietário");
  await expect(tenantRow).not.toContainText(/IPTU recebido R\$/);
  await expect(tenantRow).toContainText(/R\$\s*75,00/);
  await expect(
    page.locator("article").filter({
      has: page.getByRole("heading", {
        name: "Valor recebido até o momento",
        exact: true,
      }),
    }),
  ).toContainText(/1\.825,00/);
  await expect(tenantRow).toContainText(/R\$\s*1\.575,00/);
  await expect(
    page.locator("article").filter({
      has: page.getByRole("heading", {
        name: "Valor a repassar",
        exact: true,
      }),
    }),
  ).toContainText(/1\.650,00/);
  await tenantRow.getByText("Adicionar despesas", { exact: true }).click();
  const rentExpenses = tenantRow.getByRole("form", {
    name: "Despesas de Inquilino teste",
  });
  await expect(rentExpenses.getByLabel("Vencimento")).toHaveCount(0);
  await expect(rentExpenses.getByLabel("Categoria da despesa")).toHaveCount(0);
  await rentExpenses.getByLabel("Descrição da despesa").fill("Rascunho");
  await rentExpenses.getByRole("button", { name: "Fechar" }).click();
  await expect(rentExpenses).toHaveCount(0);
  await tenantRow.getByText("Adicionar despesas", { exact: true }).click();
  await expect(rentExpenses.getByLabel("Descrição da despesa")).toHaveValue("");
  const firstExpense = rentExpenses.getByRole("group", { name: "Despesa 1" });
  await firstExpense
    .getByLabel("Descrição da despesa")
    .fill("Reforma do imóvel");
  await firstExpense.getByLabel("Valor da despesa (R$)").fill("500,00");
  await rentExpenses
    .getByRole("button", { name: "Adicionar outra despesa" })
    .click();
  await rentExpenses.getByRole("button", { name: "Remover despesa 2" }).click();
  await expect(
    rentExpenses.getByRole("group", { name: "Despesa 2" }),
  ).toHaveCount(0);
  await rentExpenses
    .getByRole("button", { name: "Adicionar outra despesa" })
    .click();
  const secondExpense = rentExpenses.getByRole("group", { name: "Despesa 2" });
  await secondExpense
    .getByLabel("Descrição da despesa")
    .fill("Troca de fechadura");
  await secondExpense.getByLabel("Valor da despesa (R$)").fill("35,00");
  await rentExpenses.getByRole("button", { name: "Salvar despesas" }).click();
  await expect(
    page.getByText("2 despesas registradas como pagas.", { exact: true }),
  ).toBeVisible();
  await expect(tenantRow).toContainText(/R\$\s*1\.040,00/);
  await tenantRow.getByText("Ver despesas (2)", { exact: true }).click();
  await expect(
    tenantRow.getByText("Troca de fechadura", { exact: true }),
  ).toBeVisible();
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await tenantRow
    .getByRole("button", { name: "Excluir despesa Troca de fechadura" })
    .click();
  await expect(
    page.getByText("Despesa excluída. Subtotal atualizado.", { exact: true }),
  ).toBeVisible();
  await expect(tenantRow).toContainText(/R\$\s*1\.075,00/);
  const remaining = tenantRow.getByText("Ver despesas (1)", { exact: true });
  const reformText = tenantRow.getByText("Reforma do imóvel", { exact: true });
  if (!(await reformText.isVisible())) await remaining.click();
  await expect(
    tenantRow.getByRole("link", { name: "Reforma do imóvel" }),
  ).toHaveCount(0);
  await tenantRow
    .getByRole("button", {
      name: "Editar despesa Reforma do imóvel",
      exact: true,
    })
    .click();
  const editForm = tenantRow.getByRole("form", {
    name: "Editar Reforma do imóvel",
  });
  await editForm.getByLabel("Descrição da despesa").fill("Reforma revisada");
  await editForm.getByLabel("Valor da despesa (R$)").fill("520,00");
  await editForm.getByRole("button", { name: "Salvar edição" }).click();
  await expect(
    page.getByText("Despesa atualizada.", { exact: true }),
  ).toBeVisible();
  await expect(tenantRow).toContainText(/R\$\s*1\.055,00/);
  await expect(page).toHaveURL(/\/financeiro\/alugueis\//);
  const revised = tenantRow.getByText("Reforma revisada", { exact: true });
  if (!(await revised.isVisible())) await remaining.click();
  await tenantRow
    .getByRole("button", {
      name: "Editar despesa Reforma revisada",
      exact: true,
    })
    .click();
  const correction = tenantRow.getByRole("form", {
    name: "Editar Reforma revisada",
  });
  await correction.getByLabel("Descrição da despesa").fill("Reforma do imóvel");
  await correction.getByLabel("Valor da despesa (R$)").fill("500,00");
  await correction.getByRole("button", { name: "Salvar edição" }).click();
  await expect(tenantRow).toContainText(/R\$\s*1\.075,00/);
  await page.getByRole("button", { name: "Lançar repasse" }).click();
  const payoutDialog = page.getByRole("dialog", { name: "Lançar repasse" });
  await expect(payoutDialog.getByLabel("Valor repassado (R$)")).toHaveValue(
    "1150,00",
  );
  await payoutDialog.getByLabel("Valor repassado (R$)").fill("1140,00");
  await payoutDialog.getByRole("button", { name: "Confirmar repasse" }).click();
  await expect(
    page.getByText("Repasse mensal registrado como pago.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Repasse efetuado · janeiro de 2027", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Repasse registrado" }),
  ).toHaveCount(0);
  await page.goto("/financeiro/repasses?mes=2027-01");
  await expect(
    page
      .getByRole("region", { name: "Repasses mensais" })
      .getByRole("row")
      .filter({ hasText: "Proprietária teste" }),
  ).toContainText(/R\$\s*1\.140,00/);
  await page.goto("/financeiro/alugueis-antecipados?mes=2025-12");
  await expect(
    page.getByRole("link", { name: "CT-E2E", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Ver recebimento" }).click();
  await expect(
    page.getByText("Antecipado · janeiro de 2027").first(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/financeiro\/entradas\?/);
  await expect(
    page.getByText("Registrar repasse ao proprietário", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("#movimento")).toBeVisible();
  await page.goto(ownerRentsUrl);
  await page
    .getByRole("link", { name: "Ver todas as despesas da competência" })
    .click();
  const historyTable = page.getByRole("region", {
    name: "Despesas da competência",
  });
  const expenseRow = historyTable
    .getByRole("row")
    .filter({ hasText: "Reforma do imóvel" });
  await expect(expenseRow).toContainText(/R\$\s*500,00/);
  await expect(expenseRow).toContainText(/R\$\s*0,00/);
  const ownerId = new URL(ownerRentsUrl).pathname.split("/").pop();
  await page.goto(
    "/financeiro/despesas-proprietarios?proprietario=" +
      ownerId +
      "&mes=2027-01",
  );
  await expect(
    page.getByRole("region", { name: "Despesas da competência" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/financeiro\/alugueis\//);
  // Um mês sem repasse pago pode voltar a pendente diretamente pelo status.
  const nextMonthUrl = new URL(ownerRentsUrl);
  nextMonthUrl.searchParams.set("mes", "2027-02");
  await page.goto(nextMonthUrl.toString());
  await tenantRow.getByText("Pendente", { exact: true }).click();
  await tenantRow
    .getByRole("button", { name: "Confirmar recebimento" })
    .click();
  await expect(tenantRow.getByText("Pago", { exact: true })).toHaveClass(
    /finance-status-paid/,
  );
  await tenantRow.getByText("Pago", { exact: true }).click();
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await tenantRow.getByRole("button", { name: "Voltar para pendente" }).click();
  await expect(
    page.getByText("Recebimento estornado. Aluguel pendente.", { exact: true }),
  ).toBeVisible();
  await expect(tenantRow.getByText("Pendente", { exact: true })).toHaveClass(
    /finance-status-pending/,
  );
  await expect(
    tenantRow.getByRole("cell", { name: /^R\$\s*0,00$/ }).last(),
  ).toBeVisible();
  await page.goto(detailUrl);
  await expect(
    page.getByRole("link", { name: "Competência 01/2027" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Editar cadastro" }).click();
  await page.getByLabel("Situação", { exact: true }).selectOption("ended");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(page.getByText("Encerrado", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Competência 01/2027" }),
  ).toBeVisible();

  await page.goto("/cadastros/contratos/novo");
  await page.getByLabel("Código interno", { exact: true }).fill("CT-VENCIDO");
  await page
    .getByLabel("Imóvel", { exact: true })
    .selectOption({ label: "IM-E2E" });
  await page
    .getByLabel("Inquilino", { exact: true })
    .selectOption({ label: "Inquilino teste" });
  await page.getByLabel("Início da vigência").fill("2025-02-01");
  await page.getByLabel("Fim da vigência").fill("2025-02-28");
  await page.getByLabel("Aluguel (R$)", { exact: true }).fill("1750,00");
  await page.getByLabel("Dia de vencimento").fill("31");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "CT-VENCIDO", exact: true }),
  ).toBeVisible();
  await page.goto("/financeiro/alugueis/" + ownerId + "?mes=2025-02");
  await expect(
    tenantRow.getByRole("cell", { name: "28/02/2025", exact: true }),
  ).toBeVisible();
  const overdueStatus = tenantRow.getByText("Vencido", { exact: true });
  await expect(overdueStatus).toHaveClass(/finance-status-overdue/);
  await overdueStatus.click();
  await expect(
    tenantRow.getByRole("button", { name: "Confirmar recebimento" }),
  ).toBeVisible();
});
