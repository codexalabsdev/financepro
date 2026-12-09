'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import {
  calculateCommercialTotals,
  categoryDirectionForTransaction,
  formatBRL,
  parseMoneyToCents,
  type FinanceProduct,
  type Transaction,
  type TransactionType,
  TRANSACTION_TYPE_LABELS,
} from '@/lib/finance'
import type { FinanceAccount, FinanceCategory } from '@/lib/data/finance-repository'
import { getErrorMessage } from '@/lib/supabase/errors'

const options: TransactionType[] = [
  'income', 'expense', 'purchase', 'sale', 'operating_cost', 'tax',
  'investment_application', 'investment_contribution', 'capital_contribution',
  'investment_redemption', 'investment_income', 'transfer', 'adjustment',
]
type LineDraft = { key: number; productId: string; quantity: string; unitPrice: string; discount: string; tax: string; optionPriceCents?: number }

function moneyInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}

function createLine(key: number, product?: FinanceProduct, type: TransactionType = 'sale'): LineDraft {
  const price = type === 'purchase' ? product?.purchaseCostCents : product?.salePriceCents
  return {
    key,
    productId: product?.id ?? '',
    quantity: '1',
    unitPrice: price ? moneyInput(price) : '',
    discount: '',
    tax: '',
  }
}

export function TransactionFormDialog({
  open,
  onClose,
  onSave,
  initialType,
  products,
  categories,
  accounts,
}: {
  open: boolean
  onClose: () => void
  onSave: (input: Omit<Transaction, 'id' | 'settlements'>) => Promise<Transaction>
  initialType?: TransactionType
  products: FinanceProduct[]
  categories: FinanceCategory[]
  accounts: FinanceAccount[]
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [type, setType] = useState<TransactionType>(initialType ?? 'income')
  const [lines, setLines] = useState<LineDraft[]>([])
  const [nextLineKey, setNextLineKey] = useState(1)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<Transaction['recurrenceFrequency']>(undefined)
  const [saleFee, setSaleFee] = useState('')
  const availableProducts = useMemo(
    () => products.filter((product) => product.isActive && (type !== 'purchase' || product.kind === 'product')),
    [products, type],
  )
  const availableCategories = categories.filter((category) => category.isActive
    && (category.direction === 'both' || category.direction === categoryDirectionForTransaction(type)))
  const availableAccounts = accounts.filter((account) => account.isActive)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (!open) return
    const nextType = initialType ?? 'income'
    setType(nextType)
    setLines(nextType === 'sale' || nextType === 'purchase'
      ? [createLine(1, products.find((product) => product.isActive && (nextType !== 'purchase' || product.kind === 'product')), nextType)]
      : [])
    setNextLineKey(2)
    setRecurrenceFrequency(undefined)
    setSaleFee('')
    setMessage('')
  }, [open, initialType, products])

  const itemTotalCents = useMemo(() => lines.reduce((total, line) => {
    const unitPriceCents = parseMoneyToCents(line.unitPrice) ?? 0
    const discountCents = parseMoneyToCents(line.discount) ?? 0
    const taxCents = parseMoneyToCents(line.tax) ?? 0
    const quantity = Number(line.quantity)
    if (!Number.isFinite(quantity) || quantity <= 0) return total
    const grossCents = line.optionPriceCents ?? Math.round(unitPriceCents * quantity)
    return total + Math.max(0, grossCents - discountCents + taxCents)
  }, 0), [lines])
  const saleFeeCents = type === 'sale' ? parseMoneyToCents(saleFee) ?? 0 : 0
  const totalCents = itemTotalCents + saleFeeCents

  function changeType(nextType: TransactionType) {
    setType(nextType)
    setMessage('')
    if (nextType !== 'sale') setSaleFee('')
    if (nextType === 'sale' || nextType === 'purchase') {
      const firstProduct = products.find((product) => product.isActive && (nextType !== 'purchase' || product.kind === 'product'))
      setLines([createLine(nextLineKey, firstProduct, nextType)])
      setNextLineKey((key) => key + 1)
    } else {
      setLines([])
    }
  }

  function updateLine(key: number, patch: Partial<LineDraft>) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))
  }

  function addLine() {
    const product = products.find((candidate) => candidate.isActive && (type !== 'purchase' || candidate.kind === 'product'))
    setLines((current) => [...current, createLine(nextLineKey, product, type)])
    setNextLineKey((key) => key + 1)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const description = String(formData.get('description') ?? '').trim()
    const categoryId = String(formData.get('categoryId') ?? '')
    const category = categories.find((item) => item.id === categoryId)
    const commercial = type === 'sale' || type === 'purchase'
    const readOptionalMoney = (value: string) => value.trim() ? parseMoneyToCents(value) : 0
    const rawAmount = String(formData.get('amount') ?? '')
    let amount = commercial ? totalCents : parseMoneyToCents(rawAmount)
    if (!description || amount === null || amount <= 0) {
      setMessage('Informe uma descrição e um valor maior que zero.')
      return
    }

    let items: NonNullable<Transaction['items']> | undefined
    let grossAmountCents = commercial ? 0 : amount
    let discountCents = 0
    let taxCents = 0
    let feeCents = 0
    if (commercial) {
      if (lines.length === 0 || lines.some((line) => !line.productId)) {
        setMessage('Selecione um produto ou serviço em cada linha.')
        return
      }
      const additionalFee = type === 'sale'
        ? readOptionalMoney(String(formData.get('fee') ?? ''))
        : 0
      if (additionalFee === null) {
        setMessage('Informe uma taxa adicional válida.')
        return
      }
      items = []
      for (const line of lines) {
        const quantity = Number(line.quantity)
        const unitPriceCents = parseMoneyToCents(line.unitPrice)
        const lineDiscountCents = readOptionalMoney(line.discount)
        const lineTaxCents = readOptionalMoney(line.tax)
        const product = products.find((candidate) => candidate.id === line.productId)
        if (!product || !Number.isFinite(quantity) || quantity <= 0 || unitPriceCents === null
          || lineDiscountCents === null || lineTaxCents === null) {
          setMessage('Confira produto, quantidade, preço, desconto e imposto de cada item.')
          return
        }
        const lineGrossCents = line.optionPriceCents ?? Math.round(unitPriceCents * quantity)
        if (lineDiscountCents > lineGrossCents) {
          setMessage(`O desconto do item "${product.name}" não pode superar o valor bruto.`)
          return
        }
        items.push({
          productId: product.id,
          description: product.name,
          quantity,
          unitPriceCents,
          discountCents: lineDiscountCents,
          taxCents: lineTaxCents,
          unitCostCents: 0,
          lineTotalCents: Math.max(0, lineGrossCents - lineDiscountCents + lineTaxCents),
        })
      }
      const totals = calculateCommercialTotals(items, additionalFee)
      grossAmountCents = totals.grossAmountCents
      discountCents = totals.discountCents
      taxCents = totals.taxCents
      amount = totals.totalAmountCents
      feeCents = additionalFee
    }

    const operationDate = String(formData.get('date') ?? '')
    setSaving(true)
    setMessage('')
    try {
      await onSave({
        description,
        category: category?.name ?? '',
        categoryId: category?.id,
        account: String(formData.get('account') ?? '').trim(),
        sourceAccount: String(formData.get('sourceAccount') ?? '').trim(),
        destinationAccount: String(formData.get('destinationAccount') ?? '').trim(),
        type,
        status: 'pending',
        amountCents: amount,
        grossAmountCents,
        discountCents,
        taxCents,
        feeCents,
        costCents: 0,
        date: operationDate,
        competenceDate: String(formData.get('competenceDate') ?? operationDate),
        dueDate: String(formData.get('dueDate') ?? '') || undefined,
        counterpartyName: String(formData.get('counterpartyName') ?? '').trim() || undefined,
        documentNumber: String(formData.get('documentNumber') ?? '').trim() || undefined,
        items,
        notes: String(formData.get('notes') ?? '').trim() || undefined,
        recurrenceFrequency,
      })
      onClose()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar a movimentação.'))
    } finally {
      setSaving(false)
    }
  }

  return <dialog ref={dialogRef} className="transaction-dialog" aria-labelledby="transaction-dialog-title" onClose={onClose} onCancel={(event) => { event.preventDefault(); dialogRef.current?.close(); onClose() }}>
    <section className="transaction-modal">
      <div className="modal-head"><div><p className="eyebrow">MOVIMENTAÇÕES</p><h2 id="transaction-dialog-title">Novo lançamento</h2></div><button type="button" className="icon-button" aria-label="Fechar formulário" onClick={() => dialogRef.current?.close()}><AppIcon name="close" size={18} /></button></div>
      <div className="my-4 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs leading-5 text-orange-950">O status é calculado automaticamente pelo vencimento e pelas liquidações.</div>
      <form className="transaction-form" onSubmit={handleSubmit}>
        <label>Tipo de operação<select name="type" value={type} onChange={(event) => changeType(event.target.value as TransactionType)}>{options.map((item) => <option key={item} value={item}>{TRANSACTION_TYPE_LABELS[item]}</option>)}</select></label>
        <label>Repetição<select name="recurrenceFrequency" value={recurrenceFrequency ?? ''} onChange={(event) => setRecurrenceFrequency(event.target.value ? event.target.value as NonNullable<Transaction['recurrenceFrequency']> : undefined)}><option value="">Não repetir</option><option value="daily">Diária</option><option value="weekly">Semanal</option><option value="biweekly">Quinzenal</option><option value="monthly">Mensal</option><option value="bimonthly">Bimestral</option><option value="quarterly">Trimestral</option><option value="semiannual">Semestral</option><option value="annual">Anual</option></select></label>
        {type === 'sale' ? <div className="form-row"><label>Descrição<input name="description" required maxLength={240} placeholder="Venda ou pedido" /></label><label>Taxa adicional (R$)<input name="fee" inputMode="decimal" value={saleFee} onChange={(event) => setSaleFee(event.target.value)} placeholder="0,00" /></label></div> : <label>Descrição<input name="description" required maxLength={240} placeholder={type === 'purchase' ? 'Compra ou fornecedor' : 'Ex.: pagamento de fornecedor'} /></label>}
        {(type === 'sale' || type === 'purchase') && <>
          <div className="rounded-lg border border-border p-3">
            <div className="mb-3 flex items-center justify-between gap-3"><strong className="text-xs">Itens da operação</strong><button type="button" className="button button-outline" onClick={addLine} disabled={!availableProducts.length}><AppIcon name="plus" size={14} /> Adicionar item</button></div>
            {availableProducts.length === 0 && <p className="text-xs text-muted-foreground">Cadastre primeiro um {type === 'purchase' ? 'produto' : 'produto ou serviço'} no catálogo.</p>}
            <div className="space-y-4">
              {lines.map((line) => {
                const product = products.find((candidate) => candidate.id === line.productId)
                const quantity = Number(line.quantity)
                const unitPriceCents = parseMoneyToCents(line.unitPrice) ?? 0
                const lineAmount = line.optionPriceCents ?? (Number.isFinite(quantity) ? Math.round(unitPriceCents * quantity) : 0)
                return <div key={line.key} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <div className="flex items-end gap-2"><label className="min-w-0 flex-1">Produto ou serviço<select value={line.productId} onChange={(event) => {
                    const selected = products.find((candidate) => candidate.id === event.target.value)
                    updateLine(line.key, {
                      productId: event.target.value,
                      unitPrice: moneyInput(type === 'purchase' ? selected?.purchaseCostCents ?? 0 : selected?.salePriceCents ?? 0),
                      optionPriceCents: undefined,
                    })
                  }} required><option value="">Selecione</option>{availableProducts.map((item) => <option key={item.id} value={item.id}>{item.name}{item.trackInventory ? ` · estoque ${item.stockQuantity} ${item.unitName}` : ''}</option>)}</select></label><button type="button" className="icon-button" aria-label="Remover item" onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== line.key))} disabled={lines.length === 1}><AppIcon name="trash" size={15} /></button></div>
                  {type === 'sale' && product?.saleOptions.length ? <label>Quantidade com preço definido<select value="" onChange={(event) => {
                    const option = product.saleOptions.find((candidate) => candidate.id === event.target.value)
                    if (option) updateLine(line.key, {
                      quantity: String(option.quantity).replace('.', ','),
                      unitPrice: moneyInput(option.quantity > 0 ? Math.round(option.priceCents / option.quantity) : 0),
                      optionPriceCents: option.priceCents,
                    })
                  }}><option value="">Selecione uma opção</option>{product.saleOptions.map((option) => <option key={option.id ?? `${option.quantity}-${option.priceCents}`} value={option.id}>{option.quantity} {product.unitName} — {formatBRL(option.priceCents)}</option>)}</select></label> : null}
                  <div className="form-row"><label>Quantidade{product ? ` (${product.unitName})` : ''}<input type="number" min="0.0001" step="0.0001" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value, optionPriceCents: undefined })} required /></label><label>Preço unitário{product ? ` (R$ / ${product.unitName})` : ' (R$)'}<input inputMode="decimal" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value, optionPriceCents: undefined })} placeholder="0,00" required /></label></div>
                  <div className="form-row"><label>Desconto (R$)<input inputMode="decimal" value={line.discount} onChange={(event) => updateLine(line.key, { discount: event.target.value })} placeholder="0,00" /></label><label>Imposto (R$)<input inputMode="decimal" value={line.tax} onChange={(event) => updateLine(line.key, { tax: event.target.value })} placeholder="0,00" /></label></div>
                  <p className="text-right text-xs text-muted-foreground">Subtotal bruto: <strong className="text-foreground">{formatBRL(lineAmount)}</strong></p>
                  {type === 'sale' && product?.trackInventory && <p className="text-xs text-muted-foreground">Custo médio atual: {formatBRL(product.averageCostCents)} por {product.unitName}; o custo final será registrado pelo banco no momento da venda.</p>}
                </div>
              })}
            </div>
            {lines.length > 0 && <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">Total calculado após descontos e impostos{type === 'sale' ? ' e taxa adicional' : ''}: <strong className="text-foreground">{formatBRL(totalCents)}</strong></p>}
          </div>
          <div className="form-row"><label>Cliente/fornecedor<input name="counterpartyName" maxLength={180} placeholder="Opcional" /></label><label>Nº do documento<input name="documentNumber" maxLength={80} placeholder="Opcional" /></label></div>
        </>}
        {!['sale', 'purchase'].includes(type) && <label>Valor (R$)<input name="amount" inputMode="decimal" placeholder="0,00" required /></label>}
        {type !== 'transfer' && <label>Conta financeira<select name="account" defaultValue=""><option value="">Não vinculada</option>{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label>}
        {(type === 'investment_application' || type === 'investment_contribution') && <label>Conta de origem<select name="sourceAccount" defaultValue="" required><option value="">Selecione</option>{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label>}
        {(type === 'investment_redemption' || type === 'investment_income' || type === 'capital_contribution') && <label>Conta de destino<select name="destinationAccount" defaultValue="" required><option value="">Selecione</option>{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label>}
        <div className="form-row"><label>Data da operação<input name="date" type="date" defaultValue={new Date().toLocaleDateString('en-CA')} required /></label><label>Competência<input name="competenceDate" type="date" defaultValue={new Date().toLocaleDateString('en-CA')} required /></label></div>
        <label>Vencimento<input name="dueDate" type="date" /></label>
        <label>Categoria<select name="categoryId" defaultValue=""><option value="">Sem categoria</option>{availableCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {type === 'transfer' && <div className="form-row"><label>Conta de origem<select name="sourceAccount" defaultValue="" required><option value="">Selecione</option>{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label><label>Conta de destino<select name="destinationAccount" defaultValue="" required><option value="">Selecione</option>{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label></div>}
        <label>Observações<textarea name="notes" rows={3} maxLength={2000} placeholder="Detalhes adicionais (opcional)" /></label>
        {message && <p role="alert" className="rounded-lg border border-border bg-muted/60 p-3 text-xs leading-5 text-foreground">{message}</p>}
        <div className="modal-actions"><button type="button" className="button button-outline" onClick={() => dialogRef.current?.close()} disabled={saving}>Fechar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar lançamento'}</button></div>
        <p className="inline-flex items-center gap-2 self-start text-xs text-muted-foreground"><AppIcon name="circleAlert" size={14} /> Cadastre ou ajuste contas e categorias em Configurações; salários mensais são lançados em Funcionários.</p>
      </form>
    </section>
  </dialog>
}
