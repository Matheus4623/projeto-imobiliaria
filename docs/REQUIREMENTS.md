# Desenvolvimento de SaaS — Gestão Financeira e Administrativa Gran Sul Imobiliária (GSI)

Escopo fornecido para o produto. Consulte [o roteiro](ROADMAP.md) para o estado de cada fase, [as regras](BUSINESS_RULES.md) para as decisões e [a modelagem](DATABASE.md) para a arquitetura dos dados.

## 1. Contexto e objetivo do projeto

Desenvolver uma aplicação SaaS completa para gerenciamento financeiro e administrativo da imobiliária Gran Sul (GSI).

Atualmente, todo o controle financeiro da imobiliária é realizado manualmente por meio de uma planilha Excel.

Essa planilha é utilizada para controlar:

- Aluguéis recebidos.
- Entradas financeiras.
- Saídas financeiras.
- Despesas fixas.
- Despesas variáveis.
- Proprietários.
- Inquilinos.
- Taxas administrativas.
- Repasses aos proprietários.
- Acordos financeiros.
- Aluguéis antecipados.
- Primeiro aluguel.
- Corretagens e comissões.
- IPTU.
- Taxas bancárias.
- Boletos.
- Despesas jurídicas.
- Reembolsos.
- Saldos bancários.
- Fechamento financeiro mensal.

O objetivo é substituir completamente a utilização da planilha por uma aplicação web moderna, segura, intuitiva, escalável e automatizada.

O sistema deverá centralizar todas as informações, reduzir processos manuais, evitar erros de cálculo e permitir que o responsável pelo financeiro acompanhe os resultados da imobiliária.

O principal objetivo da aplicação é permitir que, ao final de cada mês, seja possível identificar automaticamente:

- Quanto dinheiro entrou.
- Quanto dinheiro saiu.
- Quanto foi repassado aos proprietários.
- Quanto a imobiliária recebeu de receita própria.
- Quais foram as despesas.
- Quais são as pendências financeiras.
- Qual foi a sobra financeira do mês.
- Qual é o saldo disponível.

## 2. Arquivos de referência

Serão disponibilizados dois arquivos:

- Planilha atual: FECHAMENTO GSI - CÓPIA.xlsx.
- Logo oficial da Gran Sul Imobiliária.

A planilha deverá ser utilizada exclusivamente como referência para compreender os processos atuais, campos, categorias, fórmulas e regras de negócio.

A logo deverá ser utilizada na construção da identidade visual da aplicação.

**Não implementar importação, migração ou sincronização de dados da planilha.**

O sistema deverá iniciar com um banco de dados novo, e todos os registros serão cadastrados diretamente na plataforma.

Antes de iniciar o desenvolvimento, analisar a planilha e identificar possíveis funcionalidades que ainda não foram contempladas neste documento.

Não utilizar dados pessoais reais presentes na planilha como dados de demonstração.

## 3. Stack tecnológica

Utilizar preferencialmente as seguintes tecnologias:

### Front-end

- Next.js com App Router.
- React.
- TypeScript.
- Tailwind CSS.
- shadcn/ui.
- Lucide Icons.
- React Hook Form.
- Zod.
- TanStack Table.
- Recharts.

### Back-end e banco de dados

- Next.js Route Handlers e Server Actions, quando apropriado.
- Supabase.
- PostgreSQL.
- Supabase Auth.
- Supabase Storage.
- Row Level Security (RLS).

### Infraestrutura

- Vercel para hospedagem.
- GitHub para versionamento.
- ESLint.
- Prettier.
- Vitest para testes unitários.
- Playwright para testes de integração de fluxos do usuário.

Utilizar versões estáveis e compatíveis entre si.

Priorizar tecnologias de baixo custo inicialmente, considerando que a aplicação será utilizada comercialmente.

A arquitetura deverá permitir crescimento futuro sem a necessidade de reconstrução completa do sistema.

Evitar complexidade desnecessária, microserviços e dependências que não agreguem valor ao projeto.

## 4. Identidade visual

Utilizar a identidade visual oficial da Gran Sul Imobiliária.

### Logo

A logo oficial será anexada junto com este documento.

Utilizar a logo nos seguintes locais:

- Tela de login.
- Menu lateral.
- Cabeçalho, quando necessário.
- Relatórios financeiros.
- Documentos exportados em PDF.
- Favicon, utilizando uma adaptação adequada da marca.
- Tela de carregamento, quando aplicável.

Não redesenhar, distorcer ou alterar desnecessariamente a logo original.

Preservar suas proporções e garantir contraste adequado com o fundo.

### Paleta de cores

Utilizar a seguinte paleta inicial:

- Cor principal: #13202d.
- Cor secundária: #243648.
- Background principal: #F5F7FA.
- Background dos cards: #FFFFFF.
- Bordas: #E2E8F0.
- Textos principais: #13202D.
- Textos secundários: #64748B.
- Entradas e valores positivos: #16A34A.
- Saídas e valores negativos: #DC2626.
- Alertas e pendências: #D97706.
- Informações: #2563EB.

A cor #13202d deverá ser a principal referência visual da aplicação.

Utilizá-la principalmente no menu lateral, botões principais, elementos de destaque e componentes institucionais.

As cores complementares poderão ser ajustadas após a análise da logo oficial.

Centralizar todas as cores em design tokens e variáveis CSS, evitando valores espalhados pelo código.

### Tipografia

Utilizar uma fonte moderna, profissional e de fácil leitura, preferencialmente Inter ou Geist.

Priorizar legibilidade em tabelas, valores financeiros e relatórios.

## 5. Layout e experiência do usuário

Desenvolver uma interface com aparência de um SaaS financeiro premium, moderno e profissional.

O layout não deverá parecer uma planilha adaptada para a web ou um painel administrativo genérico.

Características:

- Menu lateral fixo e recolhível.
- Menu lateral com background #13202d.
- Logo oficial no topo do menu.
- Ícones modernos e consistentes.
- Cabeçalho com informações do usuário.
- Seletor global de mês e ano.
- Breadcrumbs.
- Cards financeiros.
- Gráficos interativos.
- Tabelas organizadas.
- Filtros avançados.
- Campos de pesquisa.
- Paginação.
- Ordenação de colunas.
- Formulários padronizados.
- Modais e drawers.
- Tooltips.
- Notificações de sucesso e erro.
- Skeleton loading.
- Estados vazios.
- Estados de carregamento.
- Confirmações para ações críticas.
- Animações suaves.
- Layout responsivo.
- Tema claro e escuro.

Priorizar a experiência desktop, considerando que a operação financeira será realizada principalmente em computadores, mas garantir funcionamento adequado em tablets e celulares.

Utilizar espaçamentos consistentes, hierarquia visual clara e componentes reutilizáveis.

Todos os textos deverão estar em português do Brasil.

Utilizar:

- Moeda BRL (R$).
- Datas no formato DD/MM/AAAA.
- Fuso horário America/Sao_Paulo.
- Formatação monetária brasileira.

A experiência deverá ser simples o suficiente para pessoas que atualmente utilizam apenas planilhas.

## 6. Estrutura de navegação

Criar um menu lateral organizado por módulos.

### Visão geral

- Dashboard.

### Financeiro

- Entradas.
- Saídas.
- Despesas fixas.
- Contas a receber.
- Contas a pagar.
- Repasses.
- Corretagens e comissões.
- Contas bancárias.

### Cadastros

- Proprietários.
- Inquilinos.
- Imóveis.
- Contratos.
- Corretores e parceiros.

### Gerenciamento

- Relatórios.
- Fechamento mensal.
- Configurações.

### Conta

- Meu perfil.
- Sair.

Utilizar abas internas nas páginas para organizar diferentes categorias e tipos de operações.

Evitar criar uma página individual para cada bloco existente na planilha quando uma aba ou filtro for suficiente.

## 7. Dashboard

Criar um dashboard com uma visão geral financeira e administrativa da imobiliária.

O usuário deverá conseguir selecionar o mês e o ano de referência.

Ao alterar o período, todos os indicadores e gráficos deverão ser atualizados.

### Indicadores principais

- Total de entradas brutas.
- Total de saídas brutas.
- Resultado financeiro do mês.
- Receita efetiva da imobiliária.
- Saldo disponível.
- Total de repasses pendentes.

### Indicadores complementares

- Aluguéis recebidos.
- Aluguéis pendentes.
- Aluguéis atrasados.
- Taxas administrativas recebidas.
- Despesas fixas.
- Despesas variáveis.
- Repasses realizados.
- Valores a receber.
- Valores a pagar.
- Reembolsos pendentes.
- Comissões pendentes.
- Quantidade de proprietários.
- Quantidade de inquilinos.
- Quantidade de imóveis.
- Quantidade de imóveis alugados.

### Gráficos

- Entradas versus saídas.
- Evolução financeira mensal.
- Resultado financeiro dos últimos 12 meses.
- Receitas por categoria.
- Despesas por categoria.
- Despesas fixas versus variáveis.
- Comparativo entre meses.

### Informações adicionais

- Últimas movimentações financeiras.
- Próximos vencimentos.
- Aluguéis em atraso.
- Repasses pendentes.
- Despesas pendentes.
- Resumo das contas bancárias.

Criar atalhos para:

- Nova entrada.
- Nova saída.
- Registrar aluguel.
- Registrar repasse.
- Cadastrar proprietário.
- Cadastrar inquilino.

Todos os indicadores deverão ser calculados utilizando dados reais do banco de dados.

Não utilizar valores fixos no dashboard de produção.

## 8. Módulo de entradas

Criar uma página centralizada para gerenciamento de todas as entradas financeiras.

Organizar os registros por categorias e abas.

### Categorias iniciais

- Aluguéis recebidos.
- Acordos recebidos.
- Primeiro aluguel.
- Entradas avulsas.
- Aluguéis antecipados.
- Taxas de boletos compensados.
- Taxas administrativas.
- Comissões recebidas.
- Reembolsos recebidos.
- Outras receitas.

As categorias deverão ser configuráveis.

### Campos gerais

- Descrição.
- Categoria.
- Valor previsto.
- Valor recebido.
- Data de vencimento.
- Data de recebimento.
- Mês de referência.
- Forma de pagamento.
- Conta bancária.
- Proprietário vinculado, quando aplicável.
- Inquilino vinculado, quando aplicável.
- Imóvel vinculado, quando aplicável.
- Contrato vinculado, quando aplicável.
- Observações.
- Comprovante.
- Status.

### Status

- Pendente.
- Recebido.
- Parcialmente recebido.
- Atrasado.
- Cancelado.

### Funcionalidades

- Cadastrar entrada.
- Editar entrada.
- Confirmar recebimento.
- Registrar recebimento parcial.
- Estornar recebimento.
- Consultar detalhes.
- Pesquisar.
- Filtrar por período.
- Filtrar por categoria.
- Filtrar por status.
- Filtrar por proprietário ou inquilino.
- Exportar registros.

Uma entrada prevista não deverá ser contabilizada no fluxo de caixa até que o recebimento seja confirmado.

## 9. Controle de aluguéis recebidos

Criar uma funcionalidade específica para registrar os recebimentos de aluguéis.

Campos:

- Proprietário.
- Inquilino.
- Imóvel.
- Contrato.
- Mês de referência.
- Valor original do aluguel.
- Valor recebido.
- Data de vencimento.
- Data de recebimento.
- Multa.
- Juros.
- Descontos.
- Forma de pagamento.
- Conta bancária.
- Percentual da taxa administrativa.
- Valor da taxa administrativa.
- Informações relacionadas ao IPTU.
- Observações.
- Status.

### Regras

- Calcular automaticamente a taxa administrativa.
- Calcular automaticamente o valor previsto de repasse.
- Permitir taxas diferentes por contrato.
- Permitir pagamentos parciais.
- Controlar aluguéis atrasados.
- Controlar descontos autorizados.
- Relacionar cada recebimento ao respectivo proprietário, imóvel e inquilino.
- Atualizar automaticamente os relatórios financeiros.
- Evitar lançamentos duplicados.

Exemplo:

- Aluguel recebido: R$ 2.000,00.
- Taxa administrativa: 10%.
- Receita da imobiliária: R$ 200,00.
- Repasse previsto: R$ 1.800,00.

O valor total do aluguel representa uma entrada de caixa, mas apenas a parcela pertencente à imobiliária deverá ser considerada receita própria.

A base de cálculo da taxa administrativa deverá respeitar as condições do contrato.

Não contabilizar novamente a taxa administrativa como uma entrada de dinheiro independente quando ela já estiver incluída no aluguel recebido.

## 10. Controle de acordos financeiros

A planilha atual possui um controle específico de acordos recebidos.

Criar uma área para gerenciamento desses acordos.

Campos:

- Proprietário.
- Inquilino.
- Imóvel.
- Contrato.
- Descrição do acordo.
- Valor total do acordo.
- Quantidade de parcelas.
- Parcela atual.
- Data de vencimento.
- Data de recebimento.
- Situação.
- Valor pago.
- Honorários.
- Serasa ou outros descontos.
- Despesas.
- Subtotal.
- Percentual da taxa administrativa.
- Valor da taxa administrativa.
- Valor previsto para repasse.
- Observações.

### Regras identificadas na planilha

Subtotal = valor pago - honorários - descontos - despesas.

Taxa administrativa = subtotal × percentual administrativo.

Repasse = subtotal - taxa administrativa.

A planilha possui exemplos de taxas administrativas de 8% e 10%.

Esses valores deverão ser configuráveis e nunca fixos no código.

Permitir visualizar:

- Acordos ativos.
- Acordos quitados.
- Parcelas recebidas.
- Parcelas pendentes.
- Parcelas atrasadas.
- Saldo restante do acordo.

Validar a natureza de cada desconto antes de gerar movimentações financeiras.

## 11. Controle de primeiro aluguel

Criar uma funcionalidade específica para o recebimento do primeiro aluguel de novos contratos.

Campos:

- Proprietário.
- Inquilino.
- Imóvel.
- Endereço.
- Contrato.
- Data de recebimento.
- Forma de pagamento.
- Conta bancária.
- Valor recebido.
- Despesas relacionadas.
- Comissão da Gran Sul.
- Comissão do corretor.
- Outros participantes.
- Observações.

A planilha apresenta situações em que:

- A imobiliária recebe integralmente o valor líquido.
- O valor líquido é dividido entre a imobiliária e o corretor.

Permitir configurar a divisão por percentual ou valor fixo.

Exemplo:

- Primeiro aluguel: R$ 2.000,00.
- Despesas: R$ 200,00.
- Valor líquido: R$ 1.800,00.
- Comissão Gran Sul: R$ 900,00.
- Comissão corretor: R$ 900,00.

Os percentuais deverão ser configuráveis por operação.

## 12. Controle de aluguéis antecipados

Criar uma funcionalidade para registrar aluguéis recebidos antecipadamente.

Campos:

- Proprietário.
- Inquilino.
- Imóvel.
- Contrato.
- Data de recebimento.
- Data de vencimento original.
- Mês de referência.
- Forma de pagamento.
- Conta bancária.
- Valor recebido.
- Observações.

O sistema deverá diferenciar:

- Mês em que o dinheiro foi recebido.
- Mês ao qual o aluguel pertence.

Garantir que o recebimento antecipado não seja contabilizado novamente quando chegar o mês de referência.

Permitir acompanhar os valores antecipados e sua utilização nos respectivos períodos.

## 13. Controle de boletos

Criar uma área simplificada para controle financeiro de boletos.

Campos:

- Mês de referência.
- Quantidade de boletos gerados.
- Quantidade de boletos compensados.
- Taxa unitária.
- Total de taxas dos boletos gerados.
- Total de taxas dos boletos compensados.
- Diferença entre os valores.
- Observações.

A planilha utiliza uma taxa unitária de R$ 5,50.

Essa taxa deverá ser configurável.

Inicialmente, não é necessário implementar integração com bancos ou emissão real de boletos.

O objetivo é controlar os valores financeiros relacionados aos boletos.

Validar se cada taxa representa uma receita da imobiliária, uma despesa bancária ou um valor reembolsável antes de contabilizá-la no fechamento mensal.

## 14. Módulo de saídas

Criar uma página centralizada para gerenciamento de todas as despesas e pagamentos.

### Categorias iniciais

- Despesas fixas Gran Sul.
- Despesas variáveis.
- Despesas avulsas.
- Despesas Vanilson.
- Taxas bancárias.
- Guias jurídicas.
- IPTU.
- Corretagens.
- Comissões.
- Repasses aos proprietários.
- Outras despesas.

### Campos

- Descrição.
- Categoria.
- Centro de custo.
- Valor previsto.
- Valor pago.
- Data de lançamento.
- Data de vencimento.
- Data de pagamento.
- Forma de pagamento.
- Conta bancária.
- Fornecedor ou beneficiário.
- Proprietário vinculado, quando aplicável.
- Inquilino vinculado, quando aplicável.
- Imóvel vinculado, quando aplicável.
- Despesa reembolsável ou não.
- Observações.
- Comprovante.
- Status.

### Status

- Pendente.
- Pago.
- Parcialmente pago.
- Atrasado.
- Cancelado.

### Funcionalidades

- Cadastrar despesa.
- Editar despesa.
- Confirmar pagamento.
- Registrar pagamento parcial.
- Estornar pagamento.
- Consultar detalhes.
- Pesquisar.
- Filtrar.
- Exportar registros.

Os pagamentos confirmados deverão atualizar automaticamente os saldos e relatórios.

## 15. Despesas fixas e recorrentes

Criar uma página específica para gerenciamento das despesas recorrentes da imobiliária.

A planilha atual possui despesas relacionadas a:

- Salários.
- Férias.
- Décimo terceiro.
- Bonificações.
- Vale-transporte.
- Vale-refeição.
- Adiantamentos salariais.
- Almoço de funcionários.
- Água.
- Energia.
- IPTU.
- Aluguel comercial.
- Telefonia.
- Internet.
- Contabilidade.
- CRECI pessoa física.
- CRECI pessoa jurídica.
- FGTS.
- GPS.
- Jurídico.
- Simples Nacional.
- Sistemas e site.
- Serviços de consulta.
- Faxina.

Essas categorias deverão ser cadastráveis e personalizáveis.

### Campos

- Nome da despesa.
- Categoria.
- Centro de custo.
- Beneficiário.
- Valor previsto.
- Dia de vencimento.
- Frequência.
- Data de início.
- Data de término, quando aplicável.
- Conta bancária padrão.
- Forma de pagamento.
- Observações.
- Status ativo ou inativo.

### Funcionalidades

- Criar despesas recorrentes.
- Editar despesas recorrentes.
- Pausar despesas.
- Desativar despesas.
- Definir recorrência mensal.
- Definir recorrência anual.
- Definir recorrência personalizada.
- Gerar automaticamente lançamentos futuros.
- Alterar o valor de um lançamento específico sem modificar o histórico.
- Consultar pagamentos anteriores.
- Acompanhar vencimentos.

Não gerar lançamentos duplicados.

A geração automática de uma despesa não significa que ela foi paga.

O pagamento deverá ser confirmado pelo usuário.

## 16. Contas a pagar e contas a receber

Criar páginas específicas para facilitar o controle das pendências financeiras.

### Contas a pagar

Apresentar:

- Despesas pendentes.
- Despesas atrasadas.
- Despesas recorrentes.
- Repasses pendentes.
- Comissões a pagar.
- Próximos vencimentos.
- Total a pagar no período.

### Contas a receber

Apresentar:

- Aluguéis pendentes.
- Acordos pendentes.
- Comissões a receber.
- Reembolsos pendentes.
- Outras receitas previstas.
- Próximos recebimentos.
- Total a receber no período.

Permitir confirmar pagamentos e recebimentos diretamente nessas telas.

Essas páginas deverão consultar os registros financeiros existentes, sem criar fontes de dados duplicadas.

## 17. Centros de custo

A planilha atual possui uma separação entre despesas Gran Sul e despesas Vanilson.

Implementar centros de custo configuráveis.

Inicialmente, disponibilizar:

- Gran Sul.
- Vanilson.

Permitir adicionar, editar e desativar centros de custo.

Cada despesa poderá ser vinculada a um centro de custo.

O sistema deverá apresentar:

- Resultado financeiro consolidado.
- Resultado considerando Vanilson.
- Resultado considerando somente Gran Sul.
- Despesas por centro de custo.
- Comparativo mensal por centro de custo.

Validar com o responsável pela imobiliária quais despesas deverão compor cada resultado.

## 18. Controle de IPTU

Criar uma área específica para gerenciamento de pagamentos e reembolsos de IPTU.

Campos:

- Data.
- Proprietário.
- Inquilino.
- Imóvel.
- Endereço.
- Mês de referência.
- Valor pago pela Gran Sul.
- Valor pago diretamente pelo proprietário ou inquilino.
- Valor reembolsado à imobiliária.
- Valor pendente de reembolso.
- Data prevista para reembolso.
- Status.
- Observações.

Calcular automaticamente os valores pendentes.

Diferenciar pagamentos realizados diretamente por terceiros de valores efetivamente pagos ou recebidos pela imobiliária.

Não gerar movimentações financeiras fictícias para pagamentos que não passaram pelo caixa da Gran Sul.

## 19. Guias jurídicas e despesas reembolsáveis

Criar uma funcionalidade para gerenciar despesas jurídicas e outras despesas que possam ser reembolsadas.

Campos:

- Data.
- Descrição.
- Categoria.
- Proprietário.
- Inquilino.
- Imóvel.
- Valor pago.
- Valor reembolsado.
- Valor pendente.
- Data prevista de reembolso.
- Status.
- Observações.
- Comprovante.

### Regra

Valor pendente = valor pago - valor reembolsado.

### Status

- Aguardando reembolso.
- Parcialmente reembolsado.
- Totalmente reembolsado.
- Sem previsão de reembolso.
- Não reembolsável.

Permitir utilizar essa mesma lógica em outras despesas avulsas.

Ao registrar um reembolso recebido, relacioná-lo à despesa original.

Evitar duplicidade no fechamento financeiro.

## 20. Corretagens e comissões

Criar uma página para gerenciamento das comissões de corretores e parceiros.

A planilha possui controles específicos de corretagem para Martins e Thais.

Entretanto, o sistema deverá permitir cadastrar qualquer corretor ou parceiro.

### Campos

- Corretor.
- Parceiro.
- Descrição.
- Imóvel.
- Contrato.
- Tipo de comissão.
- Valor total.
- Percentual da comissão.
- Valor a receber.
- Valor a pagar.
- Valor recebido.
- Valor pago.
- Data de referência.
- Data de vencimento.
- Data de pagamento.
- Status.
- Observações.

### Funcionalidades

- Registrar comissão.
- Dividir comissão entre participantes.
- Controlar valores a receber.
- Controlar valores a pagar.
- Confirmar recebimentos.
- Confirmar pagamentos.
- Consultar histórico por corretor.
- Gerar relatórios individuais.
- Consultar valores pendentes.

As regras específicas de compensação de corretagens presentes na planilha deverão ser analisadas e validadas antes da implementação.

## 21. Cadastro de proprietários

Criar uma página completa para gerenciamento dos proprietários.

### Dados cadastrais

- Nome completo ou razão social.
- CPF ou CNPJ.
- Telefone.
- WhatsApp.
- E-mail.
- Endereço.
- Banco.
- Agência.
- Conta.
- Tipo de conta.
- Chave Pix.
- Taxa administrativa padrão.
- Observações.
- Status.

### Funcionalidades

- Cadastrar proprietário.
- Editar proprietário.
- Consultar proprietário.
- Ativar ou desativar cadastro.
- Pesquisar por nome.
- Pesquisar por CPF ou CNPJ.
- Vincular imóveis.
- Consultar histórico financeiro.

### Página de detalhes

Ao acessar um proprietário, disponibilizar abas com:

- Dados gerais.
- Imóveis vinculados.
- Inquilinos relacionados.
- Contratos.
- Aluguéis recebidos.
- Taxas administrativas.
- Repasses realizados.
- Repasses pendentes.
- Despesas relacionadas.
- IPTU.
- Acordos.
- Reembolsos.
- Extrato financeiro.

Um proprietário poderá possuir vários imóveis.

Não excluir definitivamente proprietários que possuam histórico financeiro.

## 22. Cadastro de inquilinos

Criar uma página completa para gerenciamento dos inquilinos.

### Dados cadastrais

- Nome completo ou razão social.
- CPF ou CNPJ.
- Telefone.
- WhatsApp.
- E-mail.
- Endereço.
- Observações.
- Status.

### Funcionalidades

- Cadastrar inquilino.
- Editar inquilino.
- Consultar inquilino.
- Ativar ou desativar cadastro.
- Vincular contratos.
- Pesquisar.
- Filtrar.

### Página de detalhes

Disponibilizar:

- Dados gerais.
- Imóveis vinculados por contrato.
- Proprietários relacionados.
- Contratos ativos e encerrados.
- Histórico de aluguéis.
- Pagamentos realizados.
- Pagamentos pendentes.
- Aluguéis atrasados.
- Aluguéis antecipados.
- Acordos financeiros.
- Histórico de despesas.
- Extrato financeiro.

Preservar o histórico quando um inquilino mudar de imóvel.

## 23. Cadastro de imóveis

Criar uma página para gerenciamento dos imóveis administrados pela Gran Sul.

### Campos

- Código interno.
- Proprietário.
- Tipo de imóvel.
- CEP.
- Endereço.
- Número.
- Complemento.
- Bairro.
- Cidade.
- Estado.
- Valor do aluguel.
- Valor do condomínio.
- Valor do IPTU.
- Taxa administrativa padrão.
- Observações.
- Status.

### Status

- Disponível.
- Alugado.
- Vendido.
- Inativo.

### Página de detalhes

Apresentar:

- Informações do imóvel.
- Proprietário.
- Inquilino atual.
- Contratos.
- Histórico de inquilinos.
- Histórico de aluguéis.
- Despesas relacionadas.
- Repasses.
- IPTU.
- Reembolsos.

Os registros financeiros deverão permanecer vinculados ao imóvel mesmo após o encerramento de um contrato.

## 24. Contratos de locação

Criar um módulo simplificado para gerenciamento dos contratos de locação.

### Campos

- Proprietário.
- Inquilino.
- Imóvel.
- Data de início.
- Data de término.
- Valor do aluguel.
- Taxa administrativa.
- Dia de vencimento.
- Data prevista de repasse.
- Forma de pagamento.
- Índice de reajuste.
- Informações sobre descontos.
- Observações.
- Anexo do contrato.
- Status.

### Status

- Ativo.
- Encerrado.
- Cancelado.

### Funcionalidades

- Cadastrar contrato.
- Editar contrato.
- Encerrar contrato.
- Consultar histórico.
- Gerar cobranças mensais.
- Controlar vencimentos.
- Identificar contratos próximos do término.

Permitir que as condições financeiras sejam configuradas individualmente.

Alterações futuras em um contrato não deverão modificar retroativamente movimentações financeiras já realizadas.

Inicialmente, não é necessário implementar assinatura digital ou geração jurídica de contratos.

## 25. Cadastro de corretores e parceiros

Criar uma área para gerenciamento dos profissionais relacionados às operações imobiliárias.

Campos:

- Nome completo.
- CPF ou CNPJ.
- CRECI, quando aplicável.
- Telefone.
- E-mail.
- Dados bancários.
- Chave Pix.
- Percentual padrão de comissão.
- Observações.
- Status.

Disponibilizar histórico de comissões, pagamentos, recebimentos e valores pendentes.

## 26. Repasses aos proprietários

Criar uma página específica para gerenciamento dos repasses financeiros.

Este é um dos módulos mais importantes da aplicação.

A planilha atual possui uma separação entre repasses do mês atual e repasses do mês anterior.

O sistema deverá permitir controlar repasses de qualquer período.

### Campos

- Proprietário.
- Inquilino.
- Imóvel.
- Contrato.
- Mês de referência.
- Valor recebido.
- Taxa administrativa.
- Descontos autorizados.
- Despesas relacionadas.
- Valor previsto para repasse.
- Valor efetivamente repassado.
- Data prevista.
- Data do pagamento.
- Conta bancária.
- Forma de pagamento.
- Observações.
- Comprovante.
- Status.

### Status

- Pendente.
- Parcialmente repassado.
- Repassado.
- Atrasado.
- Cancelado.

### Funcionalidades

- Gerar previsão de repasse após o recebimento do aluguel.
- Calcular automaticamente o valor do repasse.
- Confirmar pagamento.
- Registrar repasse parcial.
- Agrupar repasses de vários imóveis do mesmo proprietário.
- Consultar histórico.
- Consultar repasses pendentes.
- Filtrar por proprietário.
- Filtrar por período.
- Filtrar por status.
- Gerar comprovantes e demonstrativos.

Criar abas para:

- Todos.
- Mês atual.
- Meses anteriores.
- Pendentes.
- Realizados.
- Atrasados.

Ao confirmar um repasse, gerar automaticamente a movimentação financeira correspondente.

Não permitir que o mesmo recebimento gere repasses duplicados.

Separar obrigatoriamente o dinheiro pertencente aos proprietários das receitas efetivas da imobiliária.

## 27. Contas bancárias

Criar um módulo de gerenciamento de contas bancárias.

A planilha atual possui referências a:

- Bradesco.
- Banco do Brasil.
- Santander.

Esses bancos poderão ser cadastrados inicialmente como opções, sem utilizar dados bancários reais.

Permitir adicionar outras contas.

### Campos

- Nome do banco.
- Nome de identificação da conta.
- Agência.
- Conta.
- Saldo inicial.
- Data de referência do saldo inicial.
- Status.
- Observações.

### Informações financeiras

- Total de entradas.
- Total de saídas.
- Saldo calculado.
- Saldo informado para conferência.
- Diferença de conciliação.
- Histórico de movimentações.

### Funcionalidades

- Cadastrar conta.
- Editar conta.
- Consultar extrato.
- Registrar saldo inicial.
- Realizar transferências internas.
- Conferir saldo bancário manualmente.
- Realizar conciliação financeira.

Transferências entre contas da própria imobiliária não deverão ser consideradas novas receitas ou despesas no fechamento consolidado.

Inicialmente, não é necessário implementar integração com APIs bancárias, Open Finance ou Pix automático.

## 28. Fechamento mensal

Este deverá ser um dos principais módulos da aplicação.

Criar uma página que substitua integralmente o processo manual de fechamento financeiro existente na planilha.

O usuário deverá selecionar um mês e visualizar automaticamente todos os resultados financeiros daquele período.

### Entradas brutas

Apresentar os valores agrupados por categoria:

- Aluguéis recebidos.
- Acordos recebidos.
- Primeiros aluguéis recebidos.
- Entradas avulsas.
- Taxas de boletos compensados, conforme regra validada.
- Aluguéis antecipados.
- Reembolsos recebidos.
- Outras entradas.
- Total de entradas brutas.

### Saídas brutas

Apresentar os valores agrupados por categoria:

- Despesas fixas Gran Sul.
- Despesas variáveis.
- Despesas avulsas.
- Despesas Vanilson.
- IPTU.
- Taxas bancárias.
- Guias jurídicas.
- Corretagens.
- Comissões.
- Repasses aos proprietários do mês atual.
- Repasses aos proprietários de meses anteriores.
- Outras saídas.
- Total de saídas brutas.

Apresentar separadamente os valores sem reembolso relacionados a IPTU, guias jurídicas e despesas avulsas.

Não contabilizar novamente esses valores quando já estiverem incluídos nas saídas.

### Resumo financeiro

Apresentar:

- Saldo inicial do mês.
- Total de entradas.
- Total de saídas.
- Total de taxas administrativas.
- Total de receitas próprias da imobiliária.
- Total de despesas operacionais.
- Total de repasses realizados.
- Total de repasses pendentes.
- Total de valores pertencentes a terceiros.
- Resultado financeiro de caixa.
- Resultado operacional.
- Resultado considerando Vanilson.
- Resultado considerando somente Gran Sul.
- Saldo final do mês.
- Saldo por conta bancária.
- Saldo disponível da imobiliária.
- Valores a receber.
- Valores a pagar.
- Reembolsos pendentes.

### Regras financeiras fundamentais

Resultado financeiro de caixa = entradas efetivamente recebidas - saídas efetivamente pagas.

Saldo final = saldo inicial + resultado financeiro de caixa.

Resultado operacional gerencial = receitas próprias reconhecidas - despesas operacionais reconhecidas, conforme o regime financeiro definido.

Diferenciar claramente:

- Fluxo de caixa.
- Receita da imobiliária.
- Despesas operacionais.
- Resultado operacional.
- Saldo bancário.
- Valores pertencentes aos proprietários.
- Valores antecipados.
- Valores pendentes.

O saldo bancário total não deverá ser apresentado automaticamente como dinheiro disponível para utilização da imobiliária.

O sistema deverá identificar as obrigações com terceiros antes de apresentar o saldo livre.

### Processo de fechamento

Permitir:

- Visualizar o fechamento em tempo real.
- Conferir os lançamentos.
- Consultar pendências.
- Comparar com meses anteriores.
- Exportar o fechamento.
- Imprimir o fechamento.
- Fechar o mês.
- Consultar meses encerrados.
- Reabrir o mês mediante autorização.

Após o fechamento, bloquear alterações financeiras comuns naquele período.

A reabertura deverá exigir permissão administrativa e registro do motivo.

Preservar o histórico dos fechamentos realizados.

## 29. Relatórios

Criar uma página completa de relatórios financeiros e administrativos.

### Relatórios disponíveis

- Fechamento mensal.
- Fluxo de caixa.
- Entradas.
- Saídas.
- Receitas da imobiliária.
- Despesas fixas.
- Despesas variáveis.
- Centros de custo.
- Proprietários.
- Inquilinos.
- Imóveis.
- Contratos.
- Aluguéis recebidos.
- Aluguéis atrasados.
- Aluguéis antecipados.
- Repasses.
- Acordos.
- Corretagens.
- Comissões.
- IPTU.
- Reembolsos.
- Taxas bancárias.
- Contas a pagar.
- Contas a receber.
- Comparativo mensal.
- Comparativo anual.

### Filtros

- Mês.
- Ano.
- Período personalizado.
- Categoria.
- Status.
- Proprietário.
- Inquilino.
- Imóvel.
- Contrato.
- Corretor.
- Centro de custo.
- Conta bancária.

### Exportação

Permitir:

- Exportação em PDF.
- Exportação em Excel.
- Impressão.

Os relatórios em PDF deverão possuir:

- Logo oficial da Gran Sul.
- Nome da imobiliária.
- Identidade visual baseada na cor #13202d.
- Título do relatório.
- Período de referência.
- Data de geração.
- Resumo financeiro.
- Dados detalhados.
- Totais.
- Numeração de páginas.

Os relatórios deverão utilizar a mesma fonte de dados do fechamento mensal e do dashboard.

## 30. Configurações

Criar uma página de configurações dividida em abas.

### Configurações da imobiliária

- Nome.
- Razão social.
- CNPJ.
- Endereço.
- Telefone.
- E-mail.
- Logo.
- Identidade visual.

### Configurações financeiras

- Categorias de entradas.
- Categorias de saídas.
- Centros de custo.
- Taxas administrativas.
- Taxas de boletos.
- Formas de pagamento.
- Regras de recorrência.
- Contas bancárias.
- Regras financeiras validadas.

### Configurações de usuários

- Gerenciamento de usuários.
- Perfis de acesso.
- Permissões.
- Ativação e desativação.
- Histórico de atividades.

Evitar manter valores financeiros, percentuais e categorias fixos no código quando puderem ser configurados.

## 31. Autenticação

Criar uma tela de login personalizada com a identidade visual oficial da Gran Sul.

Utilizar a cor #13202d e a logo anexada.

Implementar:

- Login com e-mail e senha.
- Recuperação de senha.
- Sessão segura.
- Logout.
- Proteção de rotas.
- Redirecionamento para o dashboard após autenticação.

Não disponibilizar cadastro público de usuários inicialmente.

Novos usuários deverão ser cadastrados ou convidados por administradores autorizados.

## 32. Usuários e permissões

Criar inicialmente três perfis.

### Administrador

- Acesso completo.
- Gerenciamento de usuários.
- Gerenciamento de configurações.
- Fechamento mensal.
- Reabertura de períodos.
- Acesso aos relatórios.
- Controle das permissões.

### Financeiro

- Cadastro de entradas e saídas.
- Cadastro de despesas.
- Cadastro de proprietários e inquilinos.
- Registro de pagamentos.
- Registro de recebimentos.
- Registro de repasses.
- Consulta de relatórios.

### Somente leitura

- Consulta de informações autorizadas.
- Visualização de dashboards.
- Visualização de relatórios.
- Sem permissão para alterar registros.

Todas as permissões deverão ser validadas no servidor e no banco de dados, não apenas na interface.

## 33. Banco de dados

Utilizar PostgreSQL através do Supabase.

Criar uma modelagem relacional normalizada, organizada e escalável.

Entidades iniciais sugeridas:

- Organizações.
- Usuários.
- Vínculos de usuários com organizações.
- Perfis de acesso.
- Permissões.
- Proprietários.
- Inquilinos.
- Imóveis.
- Contratos.
- Corretores.
- Categorias financeiras.
- Centros de custo.
- Contas bancárias.
- Formas de pagamento.
- Contas a pagar.
- Contas a receber.
- Movimentações financeiras.
- Recebimentos de aluguéis.
- Acordos.
- Parcelas de acordos.
- Despesas recorrentes.
- Repasses.
- Comissões.
- Reembolsos.
- Controles de boletos.
- Transferências bancárias.
- Fechamentos mensais.
- Anexos.
- Registros de auditoria.

Essa estrutura é uma sugestão inicial e deverá ser refinada durante a modelagem.

Definir corretamente:

- Chaves primárias.
- Chaves estrangeiras.
- Relacionamentos.
- Constraints.
- Índices.
- Campos obrigatórios.
- Regras de unicidade.
- Datas de criação e atualização.
- Usuários responsáveis pelas operações.
- Identificação da organização.

Implementar migrations versionadas.

Não criar tabelas financeiras independentes que possam gerar duplicidade de valores.

## 34. Arquitetura financeira

Criar uma estrutura financeira centralizada.

Todos os recebimentos, pagamentos, repasses, comissões, reembolsos e transferências deverão estar relacionados a uma fonte única de movimentações financeiras.

Exemplo:

Ao registrar o recebimento de um aluguel:

1. Confirmar o recebimento.
2. Registrar a entrada financeira.
3. Calcular a taxa administrativa.
4. Identificar a receita própria da imobiliária.
5. Gerar a obrigação de repasse ao proprietário.
6. Atualizar o saldo da conta bancária.
7. Atualizar o dashboard.
8. Atualizar o fechamento mensal.

Ao confirmar um repasse:

1. Identificar a obrigação existente.
2. Registrar a saída financeira.
3. Atualizar o status do repasse.
4. Atualizar o saldo bancário.
5. Atualizar os relatórios.

Essas operações deverão ser realizadas de forma transacional, garantindo consistência em caso de falhas.

Implementar mecanismos de idempotência para evitar duplicidade em requisições repetidas.

Utilizar centavos inteiros ou tipos decimais apropriados para valores monetários.

Não utilizar cálculos financeiros baseados em ponto flutuante sem tratamento adequado.

Separar as regras de negócio da interface.

## 35. Estrutura de pastas

Criar uma estrutura organizada e orientada a funcionalidades.

Sugestão:

- src/app — rotas e layouts.
- src/components — componentes reutilizáveis.
- src/components/ui — componentes do design system.
- src/features — módulos de negócio.
- src/services — serviços.
- src/repositories — acesso aos dados.
- src/lib — configurações e integrações.
- src/hooks — hooks reutilizáveis.
- src/types — tipagens.
- src/schemas — validações.
- src/utils — funções utilitárias.
- src/config — configurações globais.
- src/constants — constantes.
- src/styles — estilos globais.
- src/tests — testes.
- supabase/migrations — migrations do banco.
- public — arquivos públicos e identidade visual.
- docs — documentação técnica.

Dentro de cada feature, organizar componentes, schemas, services, types e regras específicas quando necessário.

Evitar componentes excessivamente grandes e duplicação de código.

Utilizar Server Components por padrão quando adequado e Client Components quando houver necessidade de interação.

## 36. Componentes reutilizáveis

Criar um design system consistente.

Componentes iniciais:

- Sidebar.
- Header.
- Logo.
- Breadcrumb.
- PageHeader.
- FinancialCard.
- StatCard.
- DataTable.
- TablePagination.
- SearchInput.
- DateRangeFilter.
- MonthSelector.
- CurrencyInput.
- StatusBadge.
- EmptyState.
- LoadingSkeleton.
- ConfirmDialog.
- FormField.
- SelectField.
- FileUpload.
- FinancialChart.
- TransactionForm.
- DetailDrawer.
- ExportButton.

Evitar criar componentes duplicados para telas semelhantes.

Todos os componentes deverão possuir tipagem adequada e seguir padrões de acessibilidade.

## 37. Segurança e LGPD

Como o sistema armazenará dados pessoais, financeiros e bancários, a segurança deverá ser considerada desde o início.

Implementar:

- Autenticação segura.
- Row Level Security no Supabase.
- Validação de permissões.
- Isolamento de dados por organização.
- Validação no cliente e servidor.
- Proteção das variáveis de ambiente.
- Controle de acesso aos documentos.
- Armazenamento privado de comprovantes.
- URLs temporárias para arquivos privados.
- Histórico de alterações.
- Auditoria de operações financeiras.
- Proteção contra acessos indevidos.
- Tratamento seguro de erros.
- Mascaramento de informações sensíveis quando necessário.
- Política de retenção de dados.
- Estratégia de backup e recuperação.

Nunca expor credenciais privadas ou chaves administrativas no front-end.

Não permitir exclusão definitiva de movimentações financeiras confirmadas por operações comuns.

Utilizar cancelamentos, estornos ou ajustes auditáveis, preservando o histórico.

## 38. Preparação para múltiplas imobiliárias

Inicialmente, o sistema será utilizado pela Gran Sul Imobiliária.

Entretanto, a arquitetura deverá estar preparada para que futuramente outras imobiliárias possam utilizar a mesma plataforma.

Implementar uma estrutura de organizações desde o início.

Cada organização deverá possuir seus próprios:

- Usuários.
- Proprietários.
- Inquilinos.
- Imóveis.
- Contratos.
- Movimentações financeiras.
- Categorias.
- Contas bancárias.
- Relatórios.
- Configurações.
- Identidade visual.

Garantir isolamento dos dados entre organizações.

Não implementar inicialmente:

- Planos de assinatura.
- Cobrança de mensalidades.
- Landing page comercial.
- Integração com gateways de pagamento.
- Cadastro público de imobiliárias.

Essas funcionalidades poderão ser adicionadas posteriormente.

## 39. Análise e validação da planilha existente

Analisar o arquivo FECHAMENTO GSI - CÓPIA.xlsx antes de implementar as regras financeiras.

Utilizar a aba DEZEMBRO 2026 como documentação do processo atual.

Foram identificados os seguintes pontos que precisam de atenção:

- Células C69 e D69: os intervalos de soma começam na linha 7, deixando a linha 6 de fora.
- Célula D98: a fórmula exclui determinadas despesas, incluindo água, luz, IPTU e aluguel comercial.
- Célula D123: o intervalo de soma não contempla todas as linhas disponíveis para despesas avulsas.
- Células P40 e P41: a taxa de boleto de R$ 5,50 está fixa na fórmula.
- Célula Y37: existe uma soma entre saldo anterior e saldos bancários que precisa ser validada para evitar duplicidade.
- Células E150 e E163: as regras de compensação de corretagens precisam ser compreendidas.
- A consolidação do primeiro aluguel utiliza valores cuja natureza precisa ser validada antes de serem classificados como entradas brutas.
- Os valores sem reembolso precisam ser conciliados com os pagamentos e recebimentos reais.

Não reproduzir automaticamente fórmulas que possam estar incorretas.

Identificar todas as divergências e apresentar as regras que necessitam de confirmação.

A planilha possui valores financeiros zerados no modelo fornecido. Portanto, utilizar exemplos fictícios para testar os cálculos até que as regras sejam validadas com o responsável financeiro.

Não implementar nenhuma funcionalidade de importação da planilha.

## 40. Testes e critérios de aceitação

Implementar testes para os principais fluxos e regras financeiras.

Validar obrigatoriamente:

- Cadastro de proprietário.
- Cadastro de inquilino.
- Cadastro de imóvel.
- Cadastro de contrato.
- Registro de aluguel.
- Cálculo da taxa administrativa.
- Cálculo do repasse.
- Pagamento parcial.
- Recebimento parcial.
- Aluguel antecipado.
- Acordos parcelados.
- Divisão de comissões.
- Geração de despesas recorrentes.
- Reembolso parcial.
- Reembolso integral.
- Transferência entre contas.
- Estorno de movimentações.
- Fechamento mensal.
- Reabertura de período.
- Controle de permissões.
- Isolamento entre organizações.
- Prevenção de registros duplicados.

### Cenário financeiro de teste

Considerar os seguintes valores fictícios:

- Aluguéis recebidos: R$ 50.000,00.
- Outras receitas próprias: R$ 15.000,00.
- Taxas administrativas incluídas nos aluguéis: R$ 5.000,00.
- Repasses aos proprietários: R$ 45.000,00.
- Despesas fixas: R$ 8.000,00.
- Despesas variáveis: R$ 2.000,00.

O sistema deverá apresentar:

- Entradas brutas: R$ 65.000,00.
- Saídas brutas: R$ 55.000,00.
- Receita própria da imobiliária: R$ 20.000,00.
- Despesas operacionais: R$ 10.000,00.
- Resultado operacional: R$ 10.000,00.
- Resultado mensal de caixa: R$ 10.000,00.

Esse cenário considera todos os recebimentos e pagamentos realizados no mesmo período, sem outras obrigações ou ajustes.

As taxas administrativas não deverão ser somadas duas vezes às entradas brutas.

Criar também cenários com repasses pendentes e aluguéis antecipados, nos quais o saldo em caixa poderá ser diferente do resultado operacional.

## 41. Performance e qualidade

Seguir boas práticas de desenvolvimento.

Requisitos:

- Componentização.
- Código limpo.
- TypeScript com tipagem adequada.
- Evitar utilização desnecessária de any.
- Separação de responsabilidades.
- Paginação no servidor para tabelas extensas.
- Consultas eficientes ao banco.
- Índices apropriados.
- Cache com invalidação correta.
- Evitar requisições desnecessárias.
- Carregamento otimizado.
- Acessibilidade.
- Responsividade.
- Tratamento de erros.
- Validação de formulários.
- Feedback ao usuário.
- Consistência visual.
- Documentação técnica.

Não utilizar localStorage como armazenamento principal das informações financeiras.

Não utilizar dados mockados como implementação final.

Os mocks poderão ser utilizados exclusivamente durante a construção inicial do layout.

## 42. Etapas de desenvolvimento

O projeto deverá ser desenvolvido de forma incremental.

### Fase 1 — Planejamento e fundação

- Análise da planilha.
- Análise da logo.
- Levantamento de requisitos.
- Validação das regras financeiras.
- Definição da arquitetura.
- Configuração do Next.js.
- Configuração do TypeScript.
- Configuração do Tailwind CSS.
- Configuração do shadcn/ui.
- Design system.
- Identidade visual.
- Layout global.
- Menu lateral.
- Tela de login.
- Dashboard inicial.
- Configuração do Supabase.
- Modelagem inicial do banco.
- Autenticação.
- Controle de permissões.

### Fase 2 — Cadastros

- Proprietários.
- Inquilinos.
- Imóveis.
- Contratos.
- Corretores.
- Categorias.
- Centros de custo.
- Contas bancárias.

### Fase 3 — Financeiro básico

- Estrutura centralizada de movimentações.
- Entradas.
- Saídas.
- Despesas fixas.
- Recorrências.
- Contas a pagar.
- Contas a receber.
- Confirmação de pagamentos e recebimentos.

### Fase 4 — Operações imobiliárias

- Aluguéis recebidos.
- Aluguéis antecipados.
- Acordos.
- Primeiro aluguel.
- Taxas administrativas.
- Repasses.
- Comissões.

### Fase 5 — Controles complementares

- IPTU.
- Guias jurídicas.
- Reembolsos.
- Boletos.
- Taxas bancárias.
- Transferências.
- Conciliação bancária.

### Fase 6 — Dashboard e fechamento financeiro

- Indicadores reais.
- Gráficos.
- Relatórios.
- Fechamento mensal.
- Comparativo mensal.
- Exportação em PDF.
- Exportação em Excel.

### Fase 7 — Validação e publicação

- Testes unitários.
- Testes de integração.
- Testes financeiros.
- Testes de segurança.
- Validação das regras de negócio.
- Revisão de acessibilidade.
- Revisão de performance.
- Documentação.
- Configuração de produção.
- Deploy na Vercel.

## 43. Documentação do projeto

Criar os seguintes arquivos:

### AGENTS.md

Deverá conter:

- Contexto do projeto.
- Objetivos.
- Stack tecnológica.
- Padrões de desenvolvimento.
- Convenções de código.
- Regras de componentização.
- Regras de segurança.
- Regras financeiras.
- Identidade visual.
- Padrões de acessibilidade.
- Padrões de performance.
- Instruções para agentes de IA.
- Restrições do projeto.

### README.md

Deverá conter:

- Apresentação do projeto.
- Tecnologias utilizadas.
- Instruções de instalação.
- Configuração do ambiente.
- Configuração do Supabase.
- Variáveis de ambiente.
- Execução local.
- Execução de testes.
- Deploy.

### docs/REQUIREMENTS.md

Documentar todos os requisitos funcionais e não funcionais.

### docs/BUSINESS_RULES.md

Documentar todas as regras de negócio e regras financeiras.

Separar regras confirmadas de regras que ainda necessitam de validação.

### docs/DATABASE.md

Documentar:

- Modelagem do banco.
- Entidades.
- Relacionamentos.
- Constraints.
- Políticas de segurança.

### docs/ROADMAP.md

Documentar todas as fases de desenvolvimento.

Cada funcionalidade deverá possuir um status de implementação.

### .env.example

Documentar todas as variáveis de ambiente necessárias, sem incluir credenciais reais.

Manter a documentação atualizada conforme o desenvolvimento evoluir.

## 44. Escopo inicial e restrições

Não implementar inicialmente:

- Importação da planilha Excel.
- Migração de dados antigos.
- Sincronização com planilhas.
- Emissão automática de boletos.
- Integração bancária.
- Pix automático.
- Assinatura digital de contratos.
- Portal do proprietário.
- Portal do inquilino.
- Aplicativo mobile nativo.
- Marketplace imobiliário.
- Planos de assinatura.
- Landing page comercial.
- Inteligência artificial sem uma necessidade de negócio definida.

O foco inicial deverá ser a gestão financeira e administrativa interna da Gran Sul.

## 45. Instruções para iniciar o desenvolvimento

Você deverá atuar como um engenheiro de software Full Stack sênior, especialista em desenvolvimento de aplicações SaaS, arquitetura de software, segurança e sistemas financeiros.

Antes de iniciar qualquer implementação:

1. Analise todos os requisitos deste documento.
2. Analise a planilha Excel disponibilizada.
3. Analise a logo oficial disponibilizada.
4. Identifique possíveis requisitos adicionais.
5. Identifique inconsistências nas regras financeiras.
6. Identifique regras que precisam ser validadas.
7. Defina a arquitetura do sistema.
8. Defina a estrutura de pastas.
9. Modele o banco de dados.
10. Defina as rotas da aplicação.
11. Defina os componentes reutilizáveis.
12. Defina o design system utilizando a cor principal #13202d.
13. Crie o planejamento detalhado de desenvolvimento.
14. Crie o arquivo AGENTS.md.
15. Crie o arquivo README.md.
16. Crie a documentação inicial.
17. Defina os critérios de aceitação de cada fase.

Apresente o planejamento antes de iniciar a implementação.

Após apresentar o planejamento, inicie a Fase 1.

Não implemente todas as funcionalidades de uma única vez.

Ao finalizar cada fase:

- Execute os testes relacionados.
- Verifique erros de TypeScript.
- Execute o lint.
- Valide o funcionamento.
- Atualize a documentação.
- Apresente um resumo do que foi implementado.
- Informe eventuais pendências.
- Aguarde a validação antes de avançar para a próxima fase.

Não tome decisões definitivas sobre regras financeiras ambíguas sem validação.

Não avance para a implementação de cálculos financeiros que dependam de informações ainda não confirmadas.

O objetivo final é entregar uma aplicação funcional, profissional, segura, escalável e pronta para utilização real pela Gran Sul Imobiliária, substituindo completamente os processos financeiros atualmente realizados em Excel.
