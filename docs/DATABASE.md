# Banco de dados

## Fundação entregue

A migration `20261212000100_foundation.sql` inicia o esquema sem registros operacionais ou contas. O Supabase Auth gerencia `auth.users`; o vínculo com uma organização é a unidade de autorização.

| Entidade                 | Relacionamentos e restrições                                                                                                                                                                                                                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organizations`          | UUID, nome obrigatório e slug único.                                                                                                                                                                                                                                                                              |
| `organization_members`   | Chave composta de organização e usuário; FKs para organização e Auth; enum `admin`, `finance`, `viewer`; vínculo ativo e timestamps. Índice parcial para vínculos ativos por usuário.                                                                                                                             |
| `cash_movements`         | Eventos de caixa efetivos. UUID, organização, direção, dia civil de confirmação, descrição, centavos inteiros positivos, chave idempotente única na organização e data de criação. Índice composto por organização e data.                                                                                        |
| `dashboard_cash_summary` | Consulta invocadora, protegida por RLS. Valida o mês e o vínculo e agrega seis competências de caixa com base na data de confirmação. Devolve até cinco movimentos do mês selecionado. Centavos são transmitidos como texto para preservar inteiros grandes no transporte JSON e são interpretados como `bigint`. |

Visitantes anônimos ficam sem acesso às tabelas e à função. Usuários autenticados leem os próprios vínculos ativos e os dados das organizações desses vínculos. O papel de leitura é suficiente para consultar o painel. Alterações diretas estão revogadas para os três papéis, incluindo promoções de usuário e exclusão de movimentos. O provisionamento inicial usa o console administrativo do projeto. A aplicação verifica sessão, vínculo ativo e capacidade requerida no servidor. A seleção de organização por cookie é revalidada contra os vínculos em cada requisição.

## Financeiro básico

A migration `20261212000200_finance.sql` adiciona os cadastros operacionais e a escrita transacional.

| Entidade            | Relacionamentos e restrições                                                                                                                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `finance_options`   | Categorias por direção, centros de custo, contas e formas de pagamento. Nome único por organização e tipo, com desativação e preservação dos vínculos existentes. Categorias, centros de custo e formas de pagamento iniciais são provisionados para organizações existentes e novas. Contas ficam a cargo do administrador. |
| `finance_entries`   | Uma obrigação com direção, valor previsto, valor confirmado líquido, vencimento, competência, classificação e versão. Contas a pagar e a receber são consultas sobre obrigações abertas. O saldo confirmado é mantido na mesma transação dos movimentos vinculados.                                                          |
| `finance_recurring` | Modelo de despesa com intervalo em meses, dia do vencimento, vigência e opções padrão. A unicidade de organização, modelo e competência impede gerar a mesma ocorrência duas vezes.                                                                                                                                          |
| `finance_commands`  | Diário privado da ação, usuário, chave de requisição, dados validados, instante e resultado. Uma repetição com o mesmo usuário e conteúdo recupera o resultado original. Reutilização da chave com conteúdo diferente é recusada.                                                                                            |
| `cash_movements`    | Movimentos novos apontam para obrigação, conta, forma de pagamento, autor e classificação na data da confirmação. Cada estorno é um novo evento inverso, vinculado a uma única confirmação original. A migration preserva eventos anteriores à introdução do vínculo.                                                        |

O RPC `finance_write` é o ponto de escrita para a aplicação. Ele confere a associação ativa e o papel de quem chama, trava a obrigação antes de validar o saldo, registra a ação e executa todas as mudanças em uma transação. FKs compostas protegem os vínculos de organização. A RLS controla a leitura, a escrita direta continua revogada e o diário é restrito ao operador do banco. Financeiro e administrador operam lançamentos. Administradores gerenciam classificações e contas. Somente leitura consulta e exporta.

## Cadastros e previsão por contrato

A migration `20261213000100_registry.sql` cria `registry_records` para partes, imóveis e contratos e `lease_forecasts` para a origem das previsões de aluguel. As FKs compostas incluem a organização. A criação de contrato trava o imóvel para impedir vigências ativas sobrepostas, e a edição confere a versão do cadastro.

As RPCs cadastrais verificam vínculo ativo e perfil. A leitura do perfil Somente leitura omite documento, contatos e dados bancários. A previsão por contrato reutiliza a escrita do financeiro na mesma transação do vínculo e tem chave única por contrato e competência. Uma previsão aparece em contas a receber e o caixa muda na confirmação do recebimento.

## Antecipações e repasses

A migration `20261213000200_lease_cash.sql` consulta antecipações a partir dos recebimentos já confirmados. A relação `lease_payouts` vincula cada previsão de saída ao evento que recebeu o aluguel e mantém a ligação com o contrato por meio da previsão original. A criação do repasse trava a entrada de aluguel, valida autorização e duplicidade, e grava o vínculo na mesma transação da previsão.

O gatilho de movimentações impede o estorno de um recebimento com repasse ativo e vincula a data mínima de pagamento à data da entrada. O histórico de repasses cancelados permanece disponível. A função de listagem filtra e totaliza por organização no banco.

## Despesas de proprietários

A migration `20261213000300_owner_expenses.sql` vincula as despesas de proprietários aos lançamentos financeiros existentes. Cada desconto registra a despesa, o repasse, o valor em centavos e a data dos pagamentos que disponibilizaram o saldo. Ao criar um repasse, a função trava as despesas selecionadas, confere o saldo já pago e deduz as reservas de repasses ativos.

O repasse gera saída pelo valor líquido pago. A compensação integral usa um lançamento de valor zero identificado por `fully_offset`. Nenhuma movimentação de caixa é criada na compensação. O cancelamento mantém os vínculos históricos e libera a reserva. Gatilhos protegem os valores vinculados e impedem estornos em ordem incompatível com o histórico.

## Extensões previstas

- Cadastros imobiliários de proprietários, inquilinos, imóveis, contratos e profissionais. As condições usadas em uma operação financeira precisam ficar registradas para consulta futura.
- Repasses e reembolsos ligados à origem, comissões por participante, acordos por parcela e aluguel por contrato e competência.
- Conciliações, transferências com duas pontas, versões do fechamento, bloqueio de período e anexos privados. Categorias, eventos e relatórios compartilharão a fonte de movimentações.

Comprovantes serão guardados em bucket privado, organizados por organização e acessados via autorização por vínculo e URL temporária. Backup, teste de restauração, retenção e operação de incidentes fazem parte da homologação com o ambiente escolhido.

## Recebimentos por proprietário

- `owner_rent_receive` confere a organização, o proprietário e a versão da previsão. Quando ainda não existe uma previsão, a função chama `lease_forecast_create` e `finance_write` na mesma transação. A confirmação e os estornos continuam em `cash_movements`, com trilha em `finance_commands`.
- `lease_forecasts.administration_bps` guarda a taxa do imóvel para a competência lançada. A consulta usa a taxa atual do imóvel enquanto a previsão ainda não existe. A migration preenche previsões anteriores com a taxa disponível no momento da atualização.
- `owner_rent_expense_allocations` registra o histórico de atribuições manuais de despesas já pagas. A consulta usa a última escolha válida e associa automaticamente despesas de imóveis com uma única locação elegível na competência. O cálculo do demonstrativo reutiliza os valores confirmados e não gera movimentação de caixa.
