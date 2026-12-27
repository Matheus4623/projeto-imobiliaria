import { expect, test, type Page } from "@playwright/test";

async function signIn(
  page: Page,
  email = "equipe@example.test",
  password = "senha-ficticia-123",
) {
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
}

test("protege o painel e apresenta feedback de credenciais inválidas", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Acesse sua conta" }),
  ).toBeVisible();
  await signIn(page, "equipe@example.test", "senha-incorreta");
  await expect(
    page.getByRole("alert").filter({ hasText: "Confira suas credenciais" }),
  ).toBeVisible();
});

test("consulta o caixa por mês, alterna tema e sai da conta", async ({
  page,
}) => {
  await page.goto("/login");
  await signIn(page);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard?mes=2023-12");
  await expect(
    page.getByRole("heading", { name: "Visão geral financeira" }),
  ).toBeVisible();
  await expect(page.getByText(/R\$\s975,00/)).toHaveCount(0);
  await expect(page.getByText("Recebimento de teste")).toHaveCount(0);
  await expect(page.getByText("Resultados ocultos")).toBeVisible();
  await page.getByRole("button", { name: "Mostrar dados financeiros" }).click();
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(0)).toContainText(/R\$\s*1\.250,00/);
  await expect(cards.nth(1)).toContainText(/R\$\s*275,00/);
  await expect(cards.nth(2)).toContainText(/R\$\s*975,00/);
  await expect(cards.nth(3)).toContainText(/R\$\s*975,00/);
  const history = page.getByRole("region", {
    name: "Histórico dos resultados",
  });
  await expect(history.getByRole("link")).toHaveCount(6);
  await expect(history.getByRole("link").first()).toHaveAttribute(
    "href",
    "/financeiro/resumo?mes=2023-07",
  );
  await expect(history.getByRole("link").last()).toHaveAttribute(
    "href",
    "/financeiro/resumo?mes=2023-12",
  );
  await expect(history.getByRole("link").last()).toContainText(/975,00/);
  await expect(
    page.getByRole("link", { name: "Ver resumo completo" }),
  ).toHaveAttribute("href", "/financeiro/resumo?mes=2023-12");
  await page.getByRole("button", { name: "Ocultar dados financeiros" }).click();
  await expect(page.getByText(/R\$\s975,00/)).toHaveCount(0);
  await page.getByRole("link", { name: "Mês anterior" }).click();
  await expect(page).toHaveURL(/mes=2023-11/);
  await expect(
    page.getByRole("button", { name: "Mostrar dados financeiros" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mostrar dados financeiros" }).click();
  await expect(page.getByText("Resultados zerados no período.")).toBeVisible();

  await page
    .getByRole("button", { name: "Alternar tema claro ou escuro" })
    .click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Recolher menu lateral" }).click();
  await expect(
    page.getByRole("button", { name: "Expandir menu lateral" }),
  ).toBeVisible();

  await page.locator(".account-link").click();
  await expect(page.getByRole("heading", { name: "Meu perfil" })).toBeVisible();
  await expect(page.locator("dd").getByText("Somente leitura")).toBeVisible();
  await page.getByRole("button", { name: "Sair da conta" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/perfil");
  await expect(page).toHaveURL(/\/login$/);
});

test("restringe usuários sem vínculo ativo", async ({ page }) => {
  await page.goto("/login");
  await signIn(page, "sem-vinculo@example.test");
  await expect(page).toHaveURL(/\/sem-acesso$/);
  await expect(
    page.getByRole("heading", { name: "Acesso restrito" }),
  ).toBeVisible();
});

test("solicita recuperação e verifica o token ao enviar a nova senha", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await expect(
    page.getByRole("heading", { name: "Recuperar senha" }),
  ).toBeVisible();
  await page.getByLabel("E-mail").fill("equipe@example.test");
  await page
    .getByRole("button", { name: "Enviar link de recuperação" })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Se este e-mail estiver cadastrado" }),
  ).toBeVisible();

  await page.goto("/redefinir-senha?token_hash=token-de-recuperacao-ficticio");
  await page
    .getByLabel("Nova senha", { exact: true })
    .fill("nova-senha-ficticia-123");
  await page
    .getByLabel("Confirmar nova senha", { exact: true })
    .fill("nova-senha-ficticia-123");
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page).toHaveURL(/\/login\?senha=alterada$/);
  await expect(
    page.getByRole("status").filter({ hasText: "Senha alterada" }),
  ).toBeVisible();
});

test("abre e fecha o menu no celular", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await expect(
    page.getByRole("button", { name: "Entrar na plataforma" }),
  ).toBeVisible();
  await signIn(page);
  await page.getByRole("button", { name: "Abrir menu principal" }).click();
  await expect(
    page.getByRole("dialog", { name: "Menu principal" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Menu principal" }),
  ).toBeHidden();
});
