# Migrations financeiras

Ordem de dependência: 001 extensões/tipos; 002 organizações e membros; 003 contas; 004 categorias/formas de pagamento; 005 movimentações; 006 liquidações; 007 catálogo e histórico de preços; 008 compras/vendas; 009 estoque; 010 investimentos; 011 recorrências; 012 funções; 013 views; 014 RLS/permissões; 015 índices; 016 custo médio móvel, compras/vendas atômicas e folha simples; 017 gestão de movimentações e pagamento flexível da folha; 022 ajustes retroativos de estoque; 023 serialização de movimentações de estoque e liquidações; 024 data de ajuste de estoque no servidor.

Requisitos Supabase: Auth ativo (referência a `auth.users`), PostgreSQL compatível com views `security_invoker` (PostgreSQL 15+) e execução autenticada como administrador do schema. Antes de aplicar em produção, revisar as migrations em ambiente controlado e fazer backup. Aplique as migrations `022_historical_inventory_adjustments.sql`, `023_serialize_inventory_and_settlements.sql` e `024_server_timestamp_for_stock_adjustments.sql` após as migrations já instaladas para habilitar contagens retroativas, serializar gravações concorrentes de estoque/liquidações e ordenar corretamente ajustes de estoque feitos hoje. Não há dados-semente incluídos.

## Conexão da aplicação

Configure `.env.local` na raiz do projeto:

```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<publishable-key>
```

Use somente a chave pública `publishable`/`anon` do projeto; nunca coloque a `service_role` ou outra chave secreta em uma variável `NEXT_PUBLIC_*`. Reinicie `pnpm dev` depois de alterar o arquivo.

A aplicação usa Supabase Auth com e-mail e senha. No primeiro acesso, crie uma conta e confirme o e-mail caso a confirmação esteja habilitada no painel Supabase. Depois, crie uma organização; o app chama a função `create_organization` e usa as políticas RLS para isolar os dados. O app não executa migrations automaticamente. Aplique as migrations `016_commercial_costing_and_payroll.sql` e `017_transaction_management_and_flexible_payroll.sql` em ordem antes de usar catálogo, compras/vendas, folha e exclusão de movimentações; as migrations anteriores aplicadas não devem ser editadas ou reaplicadas.

Movimentações novas ficam pendentes e o status é calculado pelo vencimento e pelas liquidações. Em **Movimentações**, use **Liquidar saldo** para registrar o recebimento ou pagamento completo; é necessário ter informado uma conta financeira. **Estornar liquidações** corrige o saldo da conta mantendo o histórico; depois do estorno, a movimentação pode ser editada. Transferências registram as pernas de saída e entrada nas contas selecionadas.

O catálogo permite cadastrar produtos e serviços, preços, unidade de medida (incluindo gramas, `g`) e controle opcional de estoque. A unidade não pode ser alterada após registrar movimentações, para preservar o histórico. Ao editar o estoque, é possível informar a data da contagem: para hoje, vale a partir do momento do ajuste; para uma data passada, vale no fechamento daquele dia e as movimentações posteriores continuam no saldo. O banco bloqueia um ajuste retroativo que deixaria o estoque negativo em uma movimentação posterior. Compras e vendas aceitam vários itens, quantidades, preços unitários, descontos e impostos; o banco registra o custo dos itens vendidos pelo custo médio ponderado móvel e impede vendas que deixariam negativo o estoque controlado. A correção de uma compra/venda substitui o lançamento original por um novo e mantém o original cancelado para auditoria; se houver movimentações posteriores dos mesmos produtos, o app bloqueia a substituição e orienta revisar o histórico para evitar recalcular incorretamente o custo.

A área **Funcionários** mantém cadastro editável e lançamentos de salário por competência, com adicionais/descontos e sem cálculo de encargos legais. O funcionário pode ter um dia fixo ou uma data de pagamento variável por competência. O lançamento cria uma despesa operacional pendente e não permite duplicar o funcionário no mesmo mês. Categorias e contas são gerenciadas em **Configurações** e compartilhadas pelos formulários, pela folha e pelos filtros.

Excluir uma movimentação é uma exclusão lógica, preservando o histórico no banco e removendo-a dos cálculos. Liquidações em aberto precisam ser estornadas primeiro; vendas e compras só podem ser excluídas quando a reversão não invalida movimentações posteriores nem deixa o estoque negativo. A exclusão de um salário também libera a competência para um novo lançamento.

Autenticação, organizações, movimentações, liquidações, catálogo, compras/vendas, folha, categorias, contas, dashboard e relatórios usam dados reais. Recorrências e formas de pagamento ainda não estão conectadas à interface.
