# Gran Sul Financeiro

Aplicação interna para a gestão financeira e administrativa da Gran Sul Imóveis. Inclui autenticação, organizações e perfis, painel de caixa, entradas, saídas, contas a pagar e a receber, despesas recorrentes e configurações financeiras.

## Desenvolvimento local

Requer Node.js 22.12 ou superior e npm. Use um projeto Supabase novo ou uma instância Supabase CLI com Docker.

```sh
npm ci
npm run dev
```

Acesse [localhost:3000](http://localhost:3000). A interface de entrada abre antes da configuração do Supabase; o acesso à sessão exige um projeto configurado.

## Supabase e primeiro acesso

1. Crie um `.env.local` a partir de `.env.example`. Defina `NEXT_PUBLIC_APP_URL` com a URL base da aplicação e copie a URL e a chave **Publishable** do Supabase. Em produção, use o endereço HTTPS final. Nenhuma chave administrativa é necessária para executar o app.
2. Para usar a CLI localmente, execute `supabase start` e use a URL da API e a chave publicada. A configuração local mantém o cadastro público fechado e aplica as migrations. Em um projeto hospedado, aplique as migrations versionadas com `supabase link` seguido de `supabase db push`. Para um banco recém-criado, execute os arquivos em ordem cronológica.
3. Em **Authentication**, desabilite a criação pública de usuários, habilite login por e-mail e senha e configure senha de no mínimo 12 caracteres. Configure **Site URL** e permita o endereço exato `<NEXT_PUBLIC_APP_URL>/redefinir-senha` em **Redirect URLs**. Em um projeto hospedado, aplique [o template de recuperação](supabase/templates/recovery.html) em **Email Templates** e configure o SMTP adequado para a equipe. O link usa o token e é consumido quando o usuário confirma a senha no formulário.
4. Crie o primeiro usuário autorizado em **Authentication → Users**, com e-mail confirmado e senha inicial, ou pela operação administrativa equivalente da CLI. Use o ID real dessa conta no SQL do próximo passo. No Supabase local, a caixa de entrada de desenvolvimento pode ser aberta pela URL informada por `supabase status`.
5. No SQL Editor autenticado como operador do projeto, cadastre a organização e o vínculo inicial.

```sql
with org as (
  insert into public.organizations (slug, name)
  values ('gran-sul', 'Gran Sul Imóveis')
  on conflict (slug) do update set name = excluded.name
  returning id
)
insert into public.organization_members (organization_id, user_id, role, active)
select id, 'SUBSTITUA-PELO-UUID-DO-USUARIO'::uuid, 'admin', true from org
on conflict (organization_id, user_id) do update set role = excluded.role, active = true, updated_at = now();
```

Use o mesmo processo administrativo para criar e vincular contas autorizadas com os papéis `finance` e `viewer`. A administração de usuários pela aplicação está prevista para as fases posteriores. O login redireciona contas sem vínculo ativo para a tela de acesso restrito.

Depois do primeiro acesso, o administrador pode cadastrar a conta operacional em **Financeiro → Contas bancárias**. Categorias, formas de pagamento e centros de custo iniciais são disponibilizados pela migration e gerenciados em **Configurações**.

| Variável                               | Finalidade                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                  | Origem confiável para links de recuperação e política de cookies em HTTPS. |
| `NEXT_PUBLIC_SUPABASE_URL`             | Endpoint da API do projeto.                                                |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave pública do projeto usada com RLS e sessão do usuário.                |

## Verificações

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

Para rodar Playwright em um navegador instalado, configure `PLAYWRIGHT_CHANNEL=msedge` ou `chrome`. O servidor de teste em loopback usa autenticação e dados fictícios. A suíte executa as migrations reais em PostgreSQL embarcado com PGlite e verifica as operações financeiras e o isolamento. A homologação com um projeto Supabase deve verificar login, recuperação por e-mail, HTTPS, perfis e operações financeiras naquele ambiente.

## Publicação

Na fase de publicação, conecte o repositório à Vercel, configure as três variáveis para o ambiente escolhido e aplique as migrations ao projeto Supabase correspondente. Ajuste Site URL, redirect e template do Supabase para esse ambiente. Use projetos e credenciais separados para homologação e produção.

## Documentação

- [Requisitos](docs/REQUIREMENTS.md)
- [Regras de negócio e análise da planilha](docs/BUSINESS_RULES.md)
- [Banco de dados](docs/DATABASE.md)
- [Roteiro, escopo e aceite](docs/ROADMAP.md)
- [Convenções do projeto](AGENTS.md)
