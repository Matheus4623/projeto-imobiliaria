# Gran Sul Imóveis

Aplicação interna para substituir o fechamento financeiro em planilhas. Trabalhe na fase aprovada em `docs/ROADMAP.md`. Verifique os critérios da fase e aguarde validação antes de avançar.

## Desenvolvimento

- Next.js App Router, React, TypeScript estrito, Tailwind, componentes shadcn/ui e ícones Lucide. Supabase Auth e PostgreSQL com RLS. Vercel para hospedagem.
- Coloque rotas em `src/app`, componentes compartilhados em `src/components`, lógica de módulos em `src/features` e integrações em `src/lib`. Prefira componentes de servidor e coloque interatividade em componentes cliente pequenos.
- Valide entradas no servidor, preserve contratos públicos existentes e use migrations versionadas. Respeite as chaves e restrições de organização ao criar qualquer referência entre tabelas.
- Rode `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e` e `npm run build` antes de fechar a fase. Adicione testes para regras e fluxos novos.

## Segurança e finanças

- Use sessões verificadas, vínculos ativos e autorização no servidor e no banco. Apenas contas convidadas ou provisionadas por administradores. Jamais coloque chaves administrativas na aplicação cliente.
- Use centavos inteiros, transações, chaves de idempotência e auditoria para operações de caixa. Preserve histórico confirmado por estornos e ajustes auditáveis. Conte cada movimentação uma única vez. Separe competência, efetivação, valores de terceiros e receitas próprias.
- Registre decisões em `docs/BUSINESS_RULES.md`. Aguarde a validação das regras ambíguas antes de implementar cálculos dependentes.
- Mantenha o banco inicial vazio de registros operacionais. Use a planilha como referência estrutural. Importação e dados pessoais da planilha estão fora do escopo. Arquivos financeiros serão privados e acessados com URLs temporárias.

## Interface

- Português do Brasil, BRL, datas de dia/mês/ano e fuso America/Sao_Paulo. Use tokens semânticos com a base institucional #13202d e a marca original.
- Use foco visível, elementos nativos quando adequados, rótulos de formulário, navegação por teclado, contraste suficiente e respeito ao movimento reduzido.
- Paginação e agregações financeiras no servidor. Carregue dados apenas para a organização ativa e impeça cache compartilhado de respostas autenticadas.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
