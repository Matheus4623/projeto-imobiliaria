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

1. Crie um `.env.local` a partir de `.env.example`. Defina `NEXT_PUBLIC_APP_URL` com a URL base da aplicação e copie a URL e a chave **Publishable** do Supabase. Em produção, use o endereço HTTPS final. Para cadastrar usuários, defina também `SUPABASE_SECRET_KEY` exclusivamente no servidor.
2. Para usar a CLI localmente, execute `supabase start` e use a URL da API e a chave publicada. A configuração local mantém o cadastro público fechado e aplica as migrations. Em um projeto hospedado, aplique as migrations versionadas com `supabase link` seguido de `supabase db push`. Para um banco recém-criado, execute os arquivos em ordem cronológica.
3. Em **Authentication**, desabilite a criação pública de usuários, habilite login por e-mail e senha e configure senha de no mínimo 12 caracteres. Configure **Site URL** e permita o endereço exato `<NEXT_PUBLIC_APP_URL>/redefinir-senha` em **Redirect URLs**. Em um projeto hospedado, aplique [o template de recuperação](supabase/templates/recovery.html) em **Email Templates** e configure o SMTP adequado para a equipe. O link usa o token e é consumido quando o usuário confirma a senha no formulário.
4. Crie a conta principal **gransulmkt@gmail.com** em **Authentication → Users** com senha inicial e confirme a titularidade do e-mail.
5. No SQL Editor do Supabase, execute [o script do primeiro administrador](supabase/primeiro-administrador.sql). Ele exige uma conta confirmada e verifica se a Gran Sul já tem administrador ativo.

Depois do primeiro administrador, use **Configurações → Usuários** para cadastrar contas com e-mail, senha inicial e perfil. O acesso é imediato, sem envio automático de e-mail. Oriente o usuário a definir sua própria senha pelo link de recuperação na tela de login. Mantenha o cadastro público desativado no Supabase. Para atualizar uma instalação existente, aplique a migration de usuários antes de habilitar a chave administrativa.

Depois do primeiro acesso, o administrador pode cadastrar a conta operacional em **Financeiro → Contas bancárias**. Categorias, formas de pagamento e centros de custo iniciais são disponibilizados pela migration e gerenciados em **Configurações**.

| Variável                               | Finalidade                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------- |
| `NEXT_PUBLIC_APP_URL`                  | Origem confiável para links de recuperação e política de cookies em HTTPS. |
| `NEXT_PUBLIC_SUPABASE_URL`             | Endpoint da API do projeto.                                                |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave pública do projeto usada com RLS e sessão do usuário.                |
| `SUPABASE_SECRET_KEY` | Chave Secret do Supabase, privada e exclusiva do servidor para criar contas. |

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

## Envio direto dos relatórios de aluguéis

Aplique as migrations do Supabase antes de habilitar os envios. A prévia e o download funcionam independentemente das credenciais. As opções de envio ficam disponíveis quando a integração e o respectivo contato do proprietário estão configurados.

### E-mail (Resend)

1. Crie a conta em https://resend.com e verifique o domínio de e-mail da Gran Sul com os registros DNS solicitados pelo serviço.
2. Crie uma chave de API com permissão de envio para esse domínio.
3. Configure no ambiente do servidor RESEND_API_KEY e OWNER_REPORT_FROM_EMAIL (por exemplo, Gran Sul Imóveis <financeiro@seu-dominio.com.br>).

### WhatsApp Business

1. Configure a plataforma WhatsApp Business da Meta em https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/ com o número autorizado da Gran Sul e obtenha o ID do número, token com permissão de mensagens e a versão da API Graph usada.
2. Crie um modelo utilitário de mensagem com idioma pt_BR, cabeçalho do tipo Documento (PDF) e corpo com dois parâmetros posicionais. Exemplo de corpo: Olá, {{1}}! Segue o demonstrativo de aluguéis referente a {{2}}. Atenciosamente, Gran Sul Imóveis.
3. Após aprovação do modelo pela Meta, configure WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_GRAPH_API_VERSION (formato vNN.N), WHATSAPP_REPORT_TEMPLATE e WHATSAPP_REPORT_LANGUAGE no servidor. Confirme que os proprietários autorizaram o recebimento das mensagens.

Mantenha as credenciais em .env.local ou nas variáveis privadas do ambiente de hospedagem. O envio é iniciado pelo usuário autorizado dentro da prévia e o histórico registra a resposta de aceitação do serviço, falha ou ausência de confirmação. A confirmação de entrega ao destinatário depende de webhooks dos provedores.
