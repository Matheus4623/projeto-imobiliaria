# Conferência de dezembro de 2026

A base de demonstração usa dados fictícios. Para testar as 96 fórmulas da folha DEZEMBRO 2026, usei os mesmos valores de exemplo nos dois cálculos. Os valores estão em reais.

| Célula | Linha | Fórmula original | Sistema |
| --- | --- | ---: | ---: |
| Y5 | Aluguéis recebidos | 4.870,00 | 4.870,00 |
| Y6 | Acordos recebidos | 2.500,00 | 2.500,00 |
| Y7 | Primeiros aluguéis | 5.800,00 | 5.800,00 |
| Y8 | Entradas avulsas | 350,00 | 350,00 |
| Y9 | Boletos compensados | 55,00 | 55,00 |
| Y10 | Antecipados | 1.300,00 | 1.300,00 |
| Y11 | Entradas brutas | 14.875,00 | 14.875,00 |
| Y16 | Despesas fixas | 600,00 | 2.080,00 |
| Y17 | Despesas avulsas | 120,00 | 120,00 |
| Y18 | Despesas Vanilson | 150,00 | 150,00 |
| Y19 | IPTU líquido | 25,00 | 25,00 |
| Y20 | Taxas bancárias | 29,50 | 29,50 |
| Y21 | Guias líquidas | 450,00 | 450,00 |
| Y22 | Saídas avulsas líquidas | 120,00 | 120,00 |
| Y23 | Repasses atuais | 4.673,00 | 4.673,00 |
| Y24 + Y25 | Corretagens pagas | 1.950,00 | 1.950,00 |
| Y26 | Repasses anteriores | 900,00 | 900,00 |
| Y27 | Saídas brutas | 9.017,50 | 10.497,50 |
| Y37 | Saldo final | 7.857,50 | 6.377,50 |
| AF9 | Com despesas pessoais | 5.857,50 | 4.377,50 |
| AF10 | Só a imobiliária | 6.007,50 | 4.527,50 |

## Como conferir o caixa

- Entraram R$ 15.505,00 e saíram R$ 11.127,50 em dezembro. A diferença foi R$ 4.377,50.
- O fechamento apresenta os reembolsos de guias (R$ 450,00), de IPTU (R$ 150,00) e de outras saídas (R$ 30,00) como deduções das despesas. Por isso as entradas e saídas do resumo ficam R$ 630,00 abaixo dos movimentos brutos em cada direção.
- A planilha concentra as duas participações do primeiro aluguel em C139, vinculado a L49. Com os ajustes, E150 fica em R$ 1.950,00 e E163 em zero. No sistema, cada corretor recebe a sua parte. R$ 850,00 para o primeiro e R$ 1.100,00 para a segunda. O total coincide.
- O saldo anterior de R$ 500,00 e os saldos informados de R$ 1.000,00, R$ 200,00 e R$ 300,00 somam R$ 2.000,00 ao resultado com as despesas pessoais. São saldos de exemplo.
- Em aberto ficam R$ 800,00 de aluguel e duas contas de R$ 30,00 e R$ 20,00. Um aluguel de janeiro de R$ 1.300,00 entrou em dezembro. O repasse de R$ 900,00 pertence a novembro e saiu em dezembro.

## Conferências por operação

- Acordo de 8% (linha 6). R$ 1.500,00 menos R$ 350,00 de deduções, com administração de R$ 92,00 e repasse de R$ 1.058,00.
- Acordo de 10% (linha 8). R$ 1.000,00 menos R$ 200,00 de deduções, com administração de R$ 80,00 e repasse de R$ 720,00.
- Primeiro aluguel. A imobiliária recebe R$ 1.600,00 na locação exclusiva. As duas compartilhadas distribuem R$ 800,00 e R$ 1.100,00 para cada parte. O primeiro corretor recebeu também R$ 100,00 de comissão e teve um adiantamento de R$ 50,00.
- Boletos. 12 gerados a R$ 5,50 dão R$ 66,00. Os 10 compensados geram R$ 55,00 de entrada. Diferença de R$ 11,00.
- Guias. R$ 300,00 integralmente reembolsados, R$ 450,00 com devolução de R$ 150,00 e R$ 150,00 sem devolução. Total pago de R$ 900,00 e custo líquido de R$ 450,00.
- IPTU. Pagamento de R$ 175,00 menos duas parcelas recebidas de R$ 75,00. Saída líquida de R$ 25,00.
- Repasses do mês. Dois aluguéis de R$ 1.890,00 e R$ 1.005,00 líquidos, somados aos dois acordos de R$ 1.058,00 e R$ 720,00. Total de R$ 4.673,00.

## Diferenças da planilha

A fórmula D98 subtrai D77 e D79. Seguindo a decisão de incluir todas as fixas pagas, o sistema soma R$ 280,00 de água, luz e IPTU e R$ 1.200,00 de aluguel da sede. Essa é a diferença de R$ 1.480,00 no saldo final. Os gastos com refeições entram uma vez nas fixas.

A fórmula C69 inicia em C7, D123 termina em D116 e a linha 43 do primeiro aluguel tem apenas a metade da imobiliária. O exemplo usa linhas completas dentro das faixas. O sistema considera todos os registros elegíveis, independentemente do número de linhas.
