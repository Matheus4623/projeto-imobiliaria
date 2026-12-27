import { expect, test, type Page } from "@playwright/test";

async function login(
  page: Page,
  email: string,
  password = "senha-ficticia-123",
) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar na plataforma" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test("administrador cadastra usuário e altera seu nível de acesso", async ({
  page,
  browser,
}) => {
  await login(page, "admin@example.test");
  await page.goto("/configuracoes");
  await page.getByRole("link", { name: "Usuários", exact: true }).click();
  const email = "novo-" + Date.now() + "@example.test";
  const password = "outra-senha-teste-123";
  const create = async () => {
    await page.getByLabel("E-mail", { exact: true }).fill(email);
    await page.getByLabel("Senha inicial").fill(password);
    await page.getByLabel("Confirmar senha").fill(password);
    await page.getByRole("button", { name: "Cadastrar usuário" }).click();
  };
  await expect(page.getByLabel("Nível de acesso")).toHaveValue("viewer");
  await create();
  await expect(page.getByText(/Usuário cadastrado/)).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await create();
  await expect(page.getByText("Este e-mail já está cadastrado.")).toBeVisible();
  const colleague = await browser.newPage();
  try {
    await login(colleague, email, password);
    await colleague.goto("/configuracoes/usuarios");
    await expect(colleague).toHaveURL(/\/sem-acesso$/);
    await page
      .getByLabel("Acesso de " + email, { exact: true })
      .selectOption("finance");
    await page
      .getByRole("button", { name: "Salvar acesso de " + email })
      .click();
    await expect(
      page.getByLabel("Acesso de " + email, { exact: true }),
    ).toHaveValue("finance");
    await colleague.goto("/perfil");
    await expect(colleague.locator("dd").getByText("Financeiro")).toBeVisible();
    await colleague.goto("/configuracoes");
    await expect(
      colleague.getByRole("link", { name: "Usuários", exact: true }),
    ).toHaveCount(0);
    await colleague.goto("/configuracoes/usuarios");
    await expect(colleague).toHaveURL(/\/sem-acesso$/);
  } finally {
    await colleague.close();
  }
});
