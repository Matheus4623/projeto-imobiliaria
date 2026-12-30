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
  await expect(
    tenantRow.getByRole("cell", { name: /^R\$\s*0,00$/ }).first(),
  ).toBeVisible();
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
    page.getByRole("columnheader", { name: "Aluguel", exact: true }),
  ).toBeVisible();
  await expect(
    tenantRow.getByRole("cell", { name: /^R\$\s*885,00$/ }),
  ).toBeVisible();
  await expect(
    tenantRow.getByRole("link", { name: "Ver lançamento", exact: true }),
  ).toHaveCount(0);
  await expect(pendingStatus).toHaveClass(/finance-status-pending/);
  await expect(
    page.getByRole("button", { name: "Lançar repasse", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Lançar repasse", exact: true })
    .click();
  const firstPayoutDialog = page.getByRole("dialog", {
    name: "Lançar repasse",
    exact: true,
  });
  await expect(
    firstPayoutDialog.getByLabel("Valor repassado (R$)"),
  ).toHaveValue("885,00");
  await firstPayoutDialog.getByLabel("Valor repassado (R$)").fill("500,00");
  await firstPayoutDialog
    .getByRole("button", { name: "Confirmar repasse" })
    .click();
  await expect(
    page.getByText("Repasse mensal registrado como pago.", { exact: true }),
  ).toBeVisible();
  await expect(pendingStatus).toBeVisible();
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
    tenantRow.getByRole("cell", { name: /^R\$\s*1\.650,00$/ }),
  ).toBeVisible();
  await expect(pendingStatus).toHaveCount(0);
  await expect(tenantRow).toContainText("Guia paga pelo proprietário");
  await expect(tenantRow).not.toContainText(/IPTU recebido R\$/);
  await expect(tenantRow).toContainText(/R\$\s*75,00/);
  const totals = page.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Total", exact: true }),
  });
  await expect(totals).toContainText(/1\.650,00/);
  await expect(tenantRow).toContainText(/R\$\s*1\.650,00/);
  for (const name of [
    "Valor recebido até o momento",
    "Taxa adm",
    "Valor a repassar",
  ]) {
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(
      0,
    );
  }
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
  await expect(tenantRow).toContainText(/R\$\s*1\.115,00/);
  await expect(totals.getByRole("cell")).toHaveText([
    /1\.750,00/,
    /0,00/,
    /1\.750,00/,
    /75,00/,
    /0,00/,
    /535,00/,
    /175,00/,
    /1\.115,00/,
    "",
  ]);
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
  await expect(tenantRow).toContainText(/R\$\s*1\.150,00/);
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
  await expect(tenantRow).toContainText(/R\$\s*1\.130,00/);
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
  await expect(tenantRow).toContainText(/R\$\s*1\.150,00/);
  await page.getByRole("button", { name: "Lançar novo repasse" }).click();
  const payoutDialog = page.getByRole("dialog", {
    name: "Lançar novo repasse",
  });
  await expect(payoutDialog.getByLabel("Valor repassado (R$)")).toHaveValue(
    "650,00",
  );
  await payoutDialog.getByLabel("Valor repassado (R$)").fill("650,00");
  const effectivePayoutMonth = (
    await payoutDialog.getByLabel("Data do repasse").inputValue()
  ).slice(0, 7);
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
  const payoutPage = await page.goto(
    "/financeiro/repasses?mes=" + effectivePayoutMonth,
  );
  await expect(page.getByLabel("Proprietário", { exact: true })).toBeVisible();
  // O filtro precisa vir no HTML mesmo antes da hidratação.
  expect(await payoutPage?.text()).toContain(
    'aria-label="Filtrar repasses mensais"',
  );
  await expect(
    page.getByRole("columnheader", { name: "Competência de origem" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Repasses mensais" })
      .getByRole("row")
      .filter({ hasText: "Proprietária teste" })
      .filter({ hasText: /650,00/ }),
  ).toContainText(/R\$\s*650,00/);
  await page.goto("/financeiro/alugueis-antecipados?mes=2025-12");
  const advances = page.getByRole("region", {
    name: "Aluguéis recebidos antecipadamente",
  });
  await expect(advances.getByRole("columnheader")).toHaveText([
    "Vencimento",
    "Inquilino",
    "Proprietário",
    "Forma de pagamento",
    "Valor",
    "Status",
  ]);
  const advance = advances
    .getByRole("row")
    .filter({ hasText: "Inquilino teste" })
    .filter({ hasText: "Pago" })
    .first();
  await expect(advance).toContainText("10/01/2027");
  await expect(advance).toContainText("Proprietária teste");
  await expect(advance).toContainText("Não informada");
  await expect(advance.getByText("Pago", { exact: true })).toHaveClass(
    /finance-status-paid/,
  );
  await expect(
    advances.getByRole("rowheader", { name: "Total" }),
  ).toBeVisible();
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
  await page.goto("/cadastros/imoveis");
  await page.getByRole("link", { name: "IM-E2E", exact: true }).click();
  await page.getByRole("link", { name: "Editar cadastro" }).click();
  await page.getByLabel("Condomínio (R$)", { exact: true }).fill("200,00");
  await page
    .getByLabel("Quem paga a guia do condomínio?")
    .selectOption("agency");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await page.goto("/financeiro/alugueis/" + ownerId + "?mes=2025-02");
  await overdueStatus.click();
  await tenantRow
    .getByLabel("Multa/Juros recebidos (R$)", { exact: true })
    .fill("50,00");
  await expect(
    tenantRow.getByLabel("Condomínio recebido (R$)", { exact: true }),
  ).toHaveValue("200,00");
  await tenantRow
    .getByLabel("Data da movimentação", { exact: true })
    .fill("2025-02-28");
  await tenantRow
    .getByRole("button", { name: "Confirmar recebimento" })
    .click();
  await expect(totals.getByRole("cell")).toHaveText([
    /1\.750,00/,
    /50,00/,
    /1\.800,00/,
    /75,00/,
    /200,00/,
    /0,00/,
    /180,00/,
    /1\.695,00/,
    "",
  ]);
  const discounts = page.locator("section").filter({
    has: page.getByRole("heading", {
      name: "Adiantamentos",
      exact: true,
    }),
  });
  await discounts
    .getByRole("button", { name: "Adicionar adiantamento" })
    .click();
  await discounts.getByLabel("Descrição", { exact: true }).fill("Seguro");
  await discounts.getByLabel("Valor (R$)", { exact: true }).fill("100,00");
  await discounts.getByRole("button", { name: "Salvar adiantamento" }).click();
  await expect(discounts).toContainText(/1\.595,00/);
  await discounts
    .getByRole("button", { name: "Editar adiantamento Seguro", exact: true })
    .click();
  await discounts.getByLabel("Valor (R$)", { exact: true }).fill("120,00");
  await discounts.getByRole("button", { name: "Salvar adiantamento" }).click();
  await expect(discounts).toContainText(/1\.575,00/);
  page.once("dialog", (dialog) => void dialog.accept());
  await discounts
    .getByRole("button", { name: "Excluir adiantamento Seguro", exact: true })
    .click();
  await expect(discounts).toContainText(/1\.695,00/);
  await tenantRow.getByText("Pago", { exact: true }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await tenantRow.getByRole("button", { name: "Voltar para pendente" }).click();
  await expect(totals.getByRole("cell").nth(7)).toHaveText(/0,00/);
  await expect(overdueStatus).toBeVisible();

  await page.goto("/financeiro/alugueis?mes=2025-03");
  const overdueOwner = page
    .getByRole("row")
    .filter({ hasText: "Proprietária teste" });
  await overdueOwner
    .getByRole("link", { name: "1 vencido", exact: true })
    .click();
  const pastDue = page.getByRole("complementary", {
    name: "Aluguéis vencidos de competências anteriores",
  });
  await expect(pastDue).toContainText("1 aluguel vencido");
  await expect(pastDue).toContainText("Inquilino teste");
  await expect(pastDue).toContainText(/2\.025,00/);
  await pastDue
    .getByRole("link", { name: "fevereiro de 2025 (1)", exact: true })
    .click();
  await expect(page).toHaveURL(/mes=2025-02/);
  await overdueStatus.click();
  await tenantRow
    .getByLabel("Data da movimentação", { exact: true })
    .fill("2025-03-15");
  await tenantRow
    .getByRole("button", { name: "Confirmar recebimento" })
    .click();
  await expect(tenantRow.getByText("Pago", { exact: true })).toBeVisible();
  await page.goto("/financeiro/alugueis/" + ownerId + "?mes=2025-03");
  await expect(pastDue).toHaveCount(0);
  const late = page.getByRole("region", {
    name: "Recebimentos de meses anteriores",
  });
  await expect(late).toContainText("Inquilino teste");
  await expect(late).toContainText("Rua do teste");
  await expect(late).toContainText("fevereiro de 2025");
  await expect(late).toContainText(/1\.650,00/);
  const latePayout = page.getByRole("button", {
    name: "Lançar repasse",
    exact: true,
  });
  await expect(latePayout).toBeEnabled();
  await latePayout.click();
  const dialog = page.getByRole("dialog", {
    name: "Lançar repasse",
    exact: true,
  });
  await expect(dialog.getByLabel("Valor repassado (R$)")).toHaveValue(
    "1650,00",
  );
  await dialog.getByRole("button", { name: "Confirmar repasse" }).click();
  await expect(
    page.getByText("Repasse mensal registrado como pago.", { exact: true }),
  ).toBeVisible();
  await page.goto("/financeiro/alugueis/" + ownerId + "?mes=2025-02");
  await expect(
    page.getByText("Recebimentos destinados a repasses de meses posteriores", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Lançar repasse", exact: true }),
  ).toBeDisabled();
});

test("cadastros simples vinculam o inquilino diretamente ao imóvel", async ({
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

  await page.goto("/cadastros/proprietarios/novo");
  await page
    .getByLabel("Nome ou razão social")
    .fill("Proprietário simplificado E2E");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Proprietário simplificado E2E" }),
  ).toBeVisible();
  const ownerUrl = page.url();
  await expect(page.getByText("Vínculos e contratos")).toHaveCount(0);

  await page.goto("/cadastros/inquilinos/novo");
  await page
    .getByLabel("Nome ou razão social")
    .fill("Inquilina simplificada E2E");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Inquilina simplificada E2E" }),
  ).toBeVisible();

  await page.goto(ownerUrl);
  await page.getByRole("link", { name: "Cadastrar imóvel" }).click();
  await expect(
    page.getByLabel("Proprietário", { exact: true }).locator("option:checked"),
  ).toHaveText("Proprietário simplificado E2E");
  await page
    .getByLabel("Endereço", { exact: true })
    .fill("Rua Cadastro Simplificado E2E");
  await page.getByLabel("Número", { exact: true }).fill("99");
  await page.getByLabel("Aluguel (R$)", { exact: true }).fill("1200,00");
  await page.getByLabel("Taxa administrativa (%)").fill("10");
  await page
    .getByLabel("Inquilino", { exact: true })
    .selectOption({ label: "Inquilina simplificada E2E" });
  await page.getByLabel("Início do aluguel").fill("2025-12-01");
  await page.getByLabel("Dia de vencimento").fill("14");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Rua Cadastro Simplificado E2E, 99" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Inquilina simplificada E2E" }),
  ).toBeVisible();
  await expect(page.getByText("Vínculos e contratos")).toHaveCount(0);
  await page.getByRole("link", { name: "Inquilina simplificada E2E" }).click();
  await expect(
    page.getByRole("link", { name: "Rua Cadastro Simplificado E2E, 99" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", {
      name: "Proprietário: Proprietário simplificado E2E",
    }),
  ).toBeVisible();

  await page.goto("/financeiro/alugueis?mes=2027-01");
  await page
    .getByRole("link", { name: "Proprietário simplificado E2E" })
    .click();
  const row = page
    .getByRole("row")
    .filter({ hasText: "Inquilina simplificada E2E" });
  await expect(row).toContainText("14/01/2027");
  await expect(row).toContainText("10%");
  await page.goto("/cadastros/inquilinos/novo");
  const newName = page.getByLabel("Nome ou razão social");
  await newName.fill("Segundo inquilino E2E");
  const propertySelect = page.getByLabel("Imóvel", { exact: true });
  const property = propertySelect
    .locator("option")
    .filter({ hasText: "Rua Cadastro Simplificado E2E, 99" });
  await propertySelect.selectOption(
    (await property.getAttribute("value")) as string,
  );
  await page.getByLabel("Início do aluguel").fill("2025-12-01");
  await page.getByLabel("Valor do aluguel (R$)").fill("875,00");
  await page.getByLabel("Dia de vencimento").fill("21");
  await page.getByRole("button", { name: "Salvar cadastro" }).click();
  await expect(
    page.getByRole("heading", { name: "Segundo inquilino E2E" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Rua Cadastro Simplificado E2E, 99" }),
  ).toBeVisible();
  await page.goto(ownerUrl);
  const sharedRow = page
    .getByRole("row")
    .filter({ hasText: "Rua Cadastro Simplificado E2E, 99" });
  await expect(sharedRow).toContainText("Inquilina simplificada E2E");
  await expect(sharedRow).toContainText("Segundo inquilino E2E");
  await page.goto("/financeiro/alugueis?mes=2027-01");
  await page
    .getByRole("link", { name: "Proprietário simplificado E2E" })
    .click();
  const second = page
    .getByRole("row")
    .filter({ hasText: "Segundo inquilino E2E" });
  await expect(second).toContainText("21/01/2027");
  await expect(row).toContainText("14/01/2027");
  await second.getByText("Pendente", { exact: true }).click();
  const secondRent = second.locator('input[name="amount_cents"]');
  await expect(secondRent).toHaveValue("875,00");
  await second.getByRole("button", { name: "Confirmar recebimento" }).click();
  await expect(second.getByText("Pago", { exact: true })).toBeVisible();
  await expect(second).toContainText("875,00");
  await expect(row.getByText("Pendente", { exact: true })).toBeVisible();
  await row.getByText("Pendente", { exact: true }).click();
  await expect(row.locator('input[name="amount_cents"]')).toHaveValue(
    "1200,00",
  );
});
