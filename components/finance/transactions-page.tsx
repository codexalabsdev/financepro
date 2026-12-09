'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import { formatBRL, summarizeTransactions, TRANSACTION_STATUS_LABELS, TRANSACTION_TYPE_LABELS, type Transaction, type TransactionStatus, type TransactionType } from '@/lib/finance'
import { getPeriodRange } from '@/lib/finance/periods'
import { exportFinancialWorkbook } from '@/lib/finance/export-xlsx'
import type { FinanceProduct } from '@/lib/finance'
import type { FinanceAccount, FinanceCategory, ProductInput } from '@/lib/data/finance-repository'
import { TransactionFormDialog } from './transaction-form-dialog'
import { TransactionEditDialog } from './transaction-edit-dialog'
import { ProductDialog } from './product-dialog'
import { getErrorMessage } from '@/lib/supabase/errors'

const types = Object.keys(TRANSACTION_TYPE_LABELS) as TransactionType[]
const statuses = Object.keys(TRANSACTION_STATUS_LABELS) as TransactionStatus[]
type MovementsTab = 'operations' | 'catalog' | 'investments'

export function TransactionsPage({ rows, products, categories, accounts, onOpenSettings, onSave, onUpdate, onDelete, onSettle, onReverse, onSaveProduct }: {
  rows: Transaction[]
  products: FinanceProduct[]
  categories: FinanceCategory[]
  accounts: FinanceAccount[]
  onOpenSettings: () => void
  onSave: (input: Omit<Transaction, 'id' | 'settlements'>) => Promise<Transaction>
  onUpdate: (transactionId: string, input: Omit<Transaction, 'id' | 'settlements'>) => Promise<Transaction>
  onDelete: (transactionId: string) => Promise<void>
  onSettle: (transactionId: string) => Promise<void>
  onReverse: (transactionId: string) => Promise<void>
  onSaveProduct: (input: ProductInput) => Promise<FinanceProduct>
}) {
  const [query, setQuery] = useState('')
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('all')
  const [sort, setSort] = useState('newest')
  const [category, setCategory] = useState('all')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [activeTab, setActiveTab] = useState<MovementsTab>('operations')
  const [showForm, setShowForm] = useState(false)
  const [productDialogOpen, setProductDialogOpen] = useState(false)
  const [productToEdit, setProductToEdit] = useState<FinanceProduct | null>(null)
  const [stockOnlyDialog, setStockOnlyDialog] = useState(false)
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null)
  const [settlingId, setSettlingId] = useState('')
  const [actionSavingId, setActionSavingId] = useState('')
  const [settlementError, setSettlementError] = useState('')
  const [productSaving, setProductSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const activeCategories = categories.filter((item) => item.isActive)
  const periodRows = useMemo(
    () => rows.filter((row) => (!start || row.date >= start) && (!end || row.date <= end)),
    [rows, start, end],
  )
  const filteredRows = useMemo(() => periodRows.filter((row) => {
    const normalized = query.trim().toLocaleLowerCase('pt-BR')
    const matchesQuery = !normalized || `${row.description} ${row.category} ${row.id}`.toLocaleLowerCase('pt-BR').includes(normalized)
    return matchesQuery && (type === 'all' || row.type === type) && (status === 'all' || row.status === status)
      && (category === 'all' || row.categoryId === category)
  }).sort((left, right) => {
    if (sort === 'oldest') return left.date.localeCompare(right.date)
    if (sort === 'highest') return right.amountCents - left.amountCents
    if (sort === 'lowest') return left.amountCents - right.amountCents
    return right.date.localeCompare(left.date)
  }), [periodRows, query, type, status, category, sort])
  const summary = summarizeTransactions(periodRows, 'cash')
  const investmentSummary = summarizeTransactions(periodRows, 'accrual')
  const investments = periodRows.filter((row) => row.type.startsWith('investment_'))
  async function handleSettle(transactionId: string) {
    setSettlingId(transactionId)
    setSettlementError('')
    try {
      await onSettle(transactionId)
    } catch (error) {
      setSettlementError(getErrorMessage(error, 'Não foi possível liquidar a movimentação.'))
    } finally {
      setSettlingId('')
    }
  }

  async function handleReverse(transaction: Transaction) {
    if (!window.confirm('Estornar todas as liquidações desta movimentação? O saldo das contas será corrigido e o histórico preservado.')) return
    setActionSavingId(transaction.id)
    setSettlementError('')
    try {
      await onReverse(transaction.id)
    } catch (error) {
      setSettlementError(getErrorMessage(error, 'Não foi possível estornar as liquidações.'))
    } finally {
      setActionSavingId('')
    }
  }

  async function handleDelete(transaction: Transaction) {
    const confirmed = window.confirm(`Excluir "${transaction.description}"? A movimentação será removida dos cálculos. Liquidações precisam estar estornadas; vendas e compras também precisam permitir a correção segura do estoque.`)
    if (!confirmed) return
    setActionSavingId(transaction.id)
    setSettlementError('')
    try {
      await onDelete(transaction.id)
    } catch (error) {
      setSettlementError(getErrorMessage(error, 'Não foi possível excluir a movimentação.'))
    } finally {
      setActionSavingId('')
    }
  }

  async function handleUpdate(input: Omit<Transaction, 'id' | 'settlements'>) {
    if (!editingTransaction) return
    setActionSavingId(editingTransaction.id)
    setSettlementError('')
    try {
      await onUpdate(editingTransaction.id, input)
      setEditingTransaction(null)
    } catch (error) {
      setSettlementError(getErrorMessage(error, 'Não foi possível editar a movimentação.'))
      throw error
    } finally {
      setActionSavingId('')
    }
  }

  async function handleSaveProduct(input: ProductInput) {
    setProductSaving(true)
    setSettlementError('')
    try {
      await onSaveProduct(input)
      setProductDialogOpen(false)
      setProductToEdit(null)
      setStockOnlyDialog(false)
    } catch (error) {
      setSettlementError(getErrorMessage(error, 'Não foi possível salvar o item do catálogo.'))
      throw error
    } finally {
      setProductSaving(false)
    }
  }

  async function handleExport() {
    setExporting(true)
    setExportMessage('')
    try {
      const defaultRange = getPeriodRange('monthly')
      const competenceDates = filteredRows.map((row) => row.competenceDate).sort()
      const rangeStart = start || competenceDates[0] || defaultRange.start
      const rangeEnd = end || competenceDates[competenceDates.length - 1] || defaultRange.end
      const workbook = await exportFinancialWorkbook(filteredRows, rangeStart, rangeEnd, 'accrual')
      const url = URL.createObjectURL(workbook)
      const link = document.createElement('a')
      link.href = url
      link.download = `finora-movimentacoes-${rangeStart}-${rangeEnd}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportMessage(getErrorMessage(error, 'Não foi possível gerar a planilha.'))
    } finally {
      setExporting(false)
    }
  }
  return <section aria-labelledby="transactions-title">
    <div className="welcome-row">
      <div><p className="eyebrow">OPERAÇÃO FINANCEIRA</p><h1 id="transactions-title">Movimentações</h1><p className="welcome-copy">Entradas, saídas, compras, vendas, investimentos e transferências em um só lugar.</p></div>
      <div className="page-actions"><button type="button" className="button button-outline" onClick={handleExport} disabled={exporting}><AppIcon name="download" size={15} /> {exporting ? 'Exportando…' : 'Exportar'}</button><button type="button" className="button button-primary" onClick={() => setShowForm(true)}><AppIcon name="plus" size={16} /> Novo lançamento</button></div>
    </div>

    <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Áreas de movimentações">
      <TabButton active={activeTab === 'operations'} onClick={() => setActiveTab('operations')}>Operações</TabButton>
      <TabButton active={activeTab === 'catalog'} onClick={() => setActiveTab('catalog')}>Produtos e serviços</TabButton>
      <TabButton active={activeTab === 'investments'} onClick={() => setActiveTab('investments')}>Investimentos</TabButton>
    </div>

    {activeTab === 'operations' && <>
      <div className="stats-grid mb-5">
        <SummaryTile title="Movimentações" value={String(periodRows.length)} hint="Registros no período selecionado" />
        <SummaryTile title="Entradas realizadas" value={formatBRL(summary.cashInCents)} hint="Após liquidações" />
        <SummaryTile title="Saídas realizadas" value={formatBRL(summary.cashOutCents)} hint="Pagamentos confirmados" />
        <SummaryTile title="Pendentes" value={formatBRL(summary.pendingReceivablesCents + summary.pendingPayablesCents)} hint="A pagar e a receber" />
      </div>
      <section className="panel overflow-hidden" aria-label="Lista de movimentações">
        <div className="flex flex-col gap-4 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
          <div><h2 className="text-sm font-semibold text-foreground">Todas as operações</h2><p className="mt-1 text-xs text-muted-foreground">Pesquise, filtre e ordene as operações da organização.</p></div>
          <div className="flex flex-wrap gap-2">
            <label className="table-search w-full sm:w-52"><AppIcon name="search" size={15} /><span className="sr-only">Buscar movimentações</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar descrição..." /></label>
            <label className="sr-only" htmlFor="transaction-start-filter">Data inicial</label><input id="transaction-start-filter" className="rounded-md border border-border bg-card px-2 text-xs" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
            <label className="sr-only" htmlFor="transaction-end-filter">Data final</label><input id="transaction-end-filter" className="rounded-md border border-border bg-card px-2 text-xs" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
            <label className="sr-only" htmlFor="transaction-category-filter">Categoria</label><select id="transaction-category-filter" className="rounded-md border border-border bg-card px-3 text-xs" value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">Todas as categorias</option>{activeCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
            <label className="sr-only" htmlFor="transaction-type-filter">Tipo</label><select id="transaction-type-filter" className="rounded-md border border-border bg-card px-3 text-xs" value={type} onChange={(event) => setType(event.target.value)}><option value="all">Todos os tipos</option>{types.map((item) => <option key={item} value={item}>{TRANSACTION_TYPE_LABELS[item]}</option>)}</select>
            <label className="sr-only" htmlFor="transaction-status-filter">Status</label><select id="transaction-status-filter" className="rounded-md border border-border bg-card px-3 text-xs" value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">Todos os status</option>{statuses.map((item) => <option key={item} value={item}>{TRANSACTION_STATUS_LABELS[item]}</option>)}</select>
            <label className="sr-only" htmlFor="transaction-sort">Ordenar</label><select id="transaction-sort" className="rounded-md border border-border bg-card px-3 text-xs" value={sort} onChange={(event) => setSort(event.target.value)}><option value="newest">Mais recentes</option><option value="oldest">Mais antigas</option><option value="highest">Maior valor</option><option value="lowest">Menor valor</option></select>
          </div>
        </div>
        {settlementError && <p role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{settlementError}</p>}
        {exportMessage && <p role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{exportMessage}</p>}
        <div className="table-scroll"><table><thead><tr><th>Descrição</th><th>Tipo</th><th>Categoria</th><th>Data</th><th>Status</th><th className="align-right">Valor</th><th>Ações</th></tr></thead><tbody>{filteredRows.map((row) => {
          const transferReceivedCents = row.settlements.filter((settlement) => settlement.kind === 'receipt').reduce((total, settlement) => total + settlement.amountCents, 0)
          const canSettle = ['pending', 'partially_settled', 'overdue'].includes(row.status)
            || (row.type === 'transfer' && transferReceivedCents < row.amountCents)
          const hasOpenSettlement = hasOpenSettlements(row)
          const canEdit = !hasOpenSettlement && !['cancelled', 'reversed'].includes(row.status)
          return <tr key={row.id}>
            <td><div>{row.description}</div>{row.items?.length ? <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">{row.items.map((item) => <p key={item.id ?? `${item.productId}-${item.description}`}>{item.description} · {item.quantity} × {formatBRL(item.unitPriceCents)}{item.discountCents > 0 ? ` · desc. ${formatBRL(item.discountCents)}` : ''}</p>)}{row.type === 'sale' && <p className="font-medium">Custo dos produtos vendidos: {formatBRL(row.costCents)}{row.costCents === 0 ? ' · custo ainda não informado' : ''}</p>}</div> : null}
            {row.replacedByTransactionId && <small className="text-muted-foreground">Substituída por outra movimentação</small>}</td>
            <td>{TRANSACTION_TYPE_LABELS[row.type]}</td><td>{row.category}</td><td>{new Date(`${row.date}T12:00:00`).toLocaleDateString('pt-BR')}</td><td>{TRANSACTION_STATUS_LABELS[row.status]}</td><td className="align-right">{formatBRL(row.amountCents)}</td>
            <td><div className="flex flex-col items-start gap-1">
              {canSettle && <button type="button" className="text-xs font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50" onClick={() => void handleSettle(row.id)} disabled={settlingId !== '' || actionSavingId !== ''}>{settlingId === row.id ? 'Liquidando…' : row.status === 'settled' ? 'Concluir transferência' : 'Liquidar saldo'}</button>}
              {hasOpenSettlement && <button type="button" className="text-xs font-semibold text-rose-700 underline-offset-4 hover:underline disabled:opacity-50" onClick={() => void handleReverse(row)} disabled={actionSavingId !== '' || settlingId !== ''}>{actionSavingId === row.id ? 'Estornando…' : 'Estornar liquidações'}</button>}
              {canEdit && row.type !== 'operating_cost' && <button type="button" className="text-xs font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50" onClick={() => setEditingTransaction(row)} disabled={actionSavingId !== ''}>Editar</button>}
              {!row.replacedByTransactionId && <button type="button" className="text-xs font-semibold text-rose-700 underline-offset-4 hover:underline disabled:opacity-50" onClick={() => void handleDelete(row)} disabled={actionSavingId !== '' || settlingId !== ''}>{actionSavingId === row.id ? 'Excluindo…' : 'Excluir'}</button>}
              {!canSettle && !hasOpenSettlement && !canEdit && row.replacedByTransactionId && <span className="text-xs text-muted-foreground">—</span>}
            </div></td>
          </tr>
        })}</tbody></table>
          {filteredRows.length === 0 && <EmptyResource title={query || type !== 'all' || status !== 'all' || category !== 'all' || start || end ? 'Nenhuma operação corresponde aos filtros' : 'Ainda não há movimentações'} description="Crie um lançamento para começar a acompanhar os dados reais desta organização." onOpenSettings={onOpenSettings} />}
        </div>
        <div className="flex flex-col gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span>{filteredRows.length} resultados</span><div className="flex gap-2"><button type="button" className="button button-outline" disabled>Anterior</button><button type="button" className="button button-outline" disabled>Próxima</button></div></div>
      </section>
    </>}

    {activeTab === 'catalog' && <section className="panel overflow-hidden" aria-labelledby="catalog-title"><div className="panel-heading border-b border-border p-4"><div><h2 id="catalog-title">Produtos e serviços</h2><p>Preços editáveis, custo médio móvel e saldo do estoque.</p></div><button type="button" className="button button-outline" onClick={() => { setProductToEdit(null); setStockOnlyDialog(false); setProductDialogOpen(true) }}><AppIcon name="plus" size={15} /> Adicionar item</button></div>{products.length ? <div className="table-scroll"><table><thead><tr><th>Produto ou serviço</th><th>SKU</th><th>Tipo</th><th>Preço de venda</th><th>Custo médio</th><th>Estoque</th><th>Situação</th><th>Ações</th></tr></thead><tbody>{products.map((product) => <tr key={product.id}><td>{product.name}</td><td>{product.sku || '—'}</td><td>{product.kind === 'product' ? 'Produto' : 'Serviço'}</td><td>{formatBRL(product.salePriceCents)} / {product.unitName}</td><td>{formatBRL(product.averageCostCents)} / {product.unitName}</td><td>{product.trackInventory ? `${product.stockQuantity} ${product.unitName}` : 'Não controlado'}</td><td>{product.isActive ? 'Ativo' : 'Inativo'}</td><td><div className="flex flex-col items-start gap-1">{product.trackInventory && <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => { setProductToEdit(product); setStockOnlyDialog(true); setProductDialogOpen(true) }}>Editar estoque</button>}<button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => { setProductToEdit(product); setStockOnlyDialog(false); setProductDialogOpen(true) }}>Editar</button></div></td></tr>)}</tbody></table></div> : <EmptyResource title="Catálogo vazio" description="Cadastre produtos para controlar estoque e custo das vendas; serviços podem ser vendidos sem controle de estoque." onOpenSettings={onOpenSettings} />}</section>}

    {activeTab === 'investments' && <section className="space-y-4" aria-labelledby="investments-title"><div className="stats-grid"><SummaryTile title="Capital aplicado" value={formatBRL(investmentSummary.investmentApplicationsCents)} hint="Aplicações e aportes" /><SummaryTile title="Total resgatado" value={formatBRL(investmentSummary.investmentRedemptionsCents)} hint="Resgates registrados" /><SummaryTile title="Rendimentos" value={formatBRL(investmentSummary.investmentIncomeCents)} hint="Separados da receita operacional" /><SummaryTile title="Valor atual e ROI" value="—" hint="Requer cadastro de carteira" /></div><section className="panel overflow-hidden"><div className="panel-heading border-b border-border p-4"><div><h2 id="investments-title">Movimentações de investimento</h2><p>Aplicações, aportes, resgates e rendimentos.</p></div><button type="button" className="button button-outline" onClick={() => setShowForm(true)}><AppIcon name="arrowTrendUp" size={15} /> Novo evento</button></div>{settlementError && <p role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{settlementError}</p>}{investments.length ? <div className="table-scroll"><table><thead><tr><th>Descrição</th><th>Tipo</th><th>Data</th><th>Status</th><th className="align-right">Valor</th><th>Ações</th></tr></thead><tbody>{investments.map((row) => <tr key={row.id}><td>{row.description}</td><td>{TRANSACTION_TYPE_LABELS[row.type]}</td><td>{new Date(`${row.date}T12:00:00`).toLocaleDateString('pt-BR')}</td><td>{TRANSACTION_STATUS_LABELS[row.status]}</td><td className="align-right">{formatBRL(row.amountCents)}</td><td>{!row.replacedByTransactionId && <button type="button" className="text-xs font-semibold text-rose-700 hover:underline disabled:opacity-50" onClick={() => void handleDelete(row)} disabled={actionSavingId !== '' || settlingId !== ''}>{actionSavingId === row.id ? 'Excluindo…' : 'Excluir'}</button>}</td></tr>)}</tbody></table></div> : <EmptyResource title="Nenhum investimento registrado" description="Registre uma aplicação, aporte, resgate ou rendimento para acompanhar os valores nesta lista." onOpenSettings={onOpenSettings} />}</section></section>}

    <TransactionFormDialog key={activeTab} open={showForm} onClose={() => setShowForm(false)} onSave={onSave} initialType={activeTab === 'investments' ? 'investment_application' : undefined} products={products} categories={categories} accounts={accounts} />
    {productDialogOpen && <ProductDialog product={productToEdit} saving={productSaving} stockOnly={stockOnlyDialog} onClose={() => { setProductDialogOpen(false); setStockOnlyDialog(false) }} onSave={handleSaveProduct} />}
    {editingTransaction && <TransactionEditDialog transaction={editingTransaction} products={products} categories={categories} accounts={accounts} saving={actionSavingId === editingTransaction.id} onClose={() => setEditingTransaction(null)} onSave={handleUpdate} />}
  </section>
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" role="tab" aria-selected={active} onClick={onClick} className={`rounded-lg border px-3.5 py-2 text-xs transition ${active ? 'border-primary bg-orange-50 font-semibold text-primary' : 'border-border bg-card text-muted-foreground hover:bg-muted'}`}>{children}</button>
}

function EmptyResource({ title, description, onOpenSettings }: { title: string; description: string; onOpenSettings: () => void }) {
  return <div className="flex min-h-52 flex-col items-center justify-center px-5 text-center"><span className="mb-3 grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground"><AppIcon name="box" size={18} /></span><h3 className="text-sm font-semibold text-foreground">{title}</h3><p className="mt-2 max-w-lg text-xs leading-5 text-muted-foreground">{description}</p><button type="button" className="mt-4 text-xs font-semibold text-primary underline-offset-4 hover:underline" onClick={onOpenSettings}>Ver configurações</button></div>
}

function hasOpenSettlements(transaction: Transaction): boolean {
  for (const kind of ['receipt', 'payment', 'refund'] as const) {
    const originalAmount = transaction.settlements
      .filter((settlement) => settlement.kind === kind)
      .reduce((total, settlement) => total + settlement.amountCents, 0)
    const reversedAmount = transaction.settlements
      .filter((settlement) => settlement.kind === 'reversal' && settlement.reversesKind === kind)
      .reduce((total, settlement) => total + settlement.amountCents, 0)
    if (originalAmount > reversedAmount) return true
  }
  return false
}

function SummaryTile({ title, value, hint }: { title: string; value: string; hint: string }) {
  return <article className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{title}</p><p className="mt-3 text-xl font-semibold text-foreground">{value}</p><p className="mt-1 text-[11px] text-muted-foreground">{hint}</p></article>
}
