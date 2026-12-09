'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import { calculateCommercialTotals, categoryDirectionForTransaction, formatBRL, parseMoneyToCents, type FinanceProduct, type Transaction } from '@/lib/finance'
import type { FinanceAccount, FinanceCategory } from '@/lib/data/finance-repository'
import { getErrorMessage } from '@/lib/supabase/errors'

type LineDraft = { key: number; productId: string; quantity: string; unitPrice: string; discount: string; tax: string; optionPriceCents?: number }

function moneyInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}

export function TransactionEditDialog({ transaction, products, categories, accounts, saving, onClose, onSave }: {
  transaction: Transaction
  products: FinanceProduct[]
  categories: FinanceCategory[]
  accounts: FinanceAccount[]
  saving: boolean
  onClose: () => void
  onSave: (input: Omit<Transaction, 'id' | 'settlements'>) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [lines, setLines] = useState<LineDraft[]>(() => (transaction.items ?? []).map((item, index) => ({
    key: index + 1,
    productId: item.productId,
    quantity: String(item.quantity),
    unitPrice: moneyInput(item.unitPriceCents),
    discount: moneyInput(item.discountCents),
    tax: moneyInput(item.taxCents),
  })))
  const [saleFee, setSaleFee] = useState(moneyInput(transaction.feeCents))
  const [message, setMessage] = useState('')
  const isCommercial = transaction.type === 'sale' || transaction.type === 'purchase'
  const availableProducts = useMemo(
    () => products.filter((product) => product.isActive && (transaction.type !== 'purchase' || product.kind === 'product')),
    [products, transaction.type],
  )
  const availableCategories = categories.filter((category) => category.isActive
    && (category.direction === 'both' || category.direction === categoryDirectionForTransaction(transaction.type)))
  const availableAccounts = accounts.filter((account) => account.isActive)
  const commercialTotal = lines.reduce((total, line) => {
    const quantity = Number(line.quantity)
    const price = parseMoneyToCents(line.unitPrice) ?? 0
    const discount = parseMoneyToCents(line.discount) ?? 0
    const tax = parseMoneyToCents(line.tax) ?? 0
    const gross = line.optionPriceCents ?? (Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity * price) : 0)
    return total + (Number.isFinite(quantity) && quantity > 0 ? Math.max(0, gross - discount + tax) : 0)
  }, 0) + (transaction.type === 'sale' ? parseMoneyToCents(saleFee) ?? 0 : 0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  function updateLine(key: number, patch: Partial<LineDraft>) {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const description = String(data.get('description') ?? '').trim()
    const categoryId = String(data.get('categoryId') ?? '')
    const selectedCategory = categories.find((category) => category.id === categoryId)
    let grossAmountCents = transaction.grossAmountCents
    let discountCents = transaction.discountCents
    let taxCents = transaction.taxCents
    let feeCents = transaction.feeCents
    let amountCents = transaction.amountCents
    let items = transaction.items

    if (isCommercial) {
      if (!lines.length || lines.some((line) => !line.productId)) {
        setMessage('Selecione um produto ou serviço para cada item.')
        return
      }
      grossAmountCents = 0
      discountCents = 0
      taxCents = 0
      items = []
      for (const line of lines) {
        const quantity = Number(line.quantity)
        const unitPriceCents = parseMoneyToCents(line.unitPrice)
        const itemDiscount = parseMoneyToCents(line.discount || '0')
        const itemTax = parseMoneyToCents(line.tax || '0')
        const product = products.find((candidate) => candidate.id === line.productId)
        if (!product || !Number.isFinite(quantity) || quantity <= 0 || unitPriceCents === null
          || itemDiscount === null || itemTax === null) {
          setMessage('Confira produto, quantidade, preço, desconto e imposto.')
          return
        }
        const itemGross = line.optionPriceCents ?? Math.round(quantity * unitPriceCents)
        if (itemDiscount > itemGross) {
          setMessage(`O desconto do item "${product.name}" não pode superar o valor bruto.`)
          return
        }
        items.push({
          productId: product.id,
          description: product.name,
          quantity,
          unitPriceCents,
          discountCents: itemDiscount,
          taxCents: itemTax,
          unitCostCents: 0,
          lineTotalCents: Math.max(0, itemGross - itemDiscount + itemTax),
        })
      }
      if (transaction.type === 'sale') {
        const additionalFee = parseMoneyToCents(String(data.get('fee') ?? ''))
        if (additionalFee === null) {
          setMessage('Informe uma taxa adicional válida.')
          return
        }
        feeCents = additionalFee
      }
      const totals = calculateCommercialTotals(items, transaction.type === 'sale' ? feeCents : 0)
      grossAmountCents = totals.grossAmountCents
      discountCents = totals.discountCents
      taxCents = totals.taxCents
      amountCents = totals.totalAmountCents
    } else {
      const readMoney = (name: string) => parseMoneyToCents(String(data.get(name) ?? ''))
      const gross = readMoney('gross')
      const discount = readMoney('discount')
      const tax = readMoney('tax')
      const fee = readMoney('fee')
      if (gross === null || discount === null || tax === null || fee === null || gross <= 0 || discount > gross) {
        setMessage('Confira o valor bruto, desconto, imposto e taxas.')
        return
      }
      grossAmountCents = gross
      discountCents = discount
      taxCents = tax
      feeCents = fee
      amountCents = gross - discount - tax - fee
      if (amountCents <= 0) {
        setMessage('O valor líquido precisa ser maior que zero.')
        return
      }
    }

    if (!description || amountCents <= 0) {
      setMessage('Informe uma descrição e um valor maior que zero.')
      return
    }
    setMessage('')
    try {
      await onSave({
        description,
        category: selectedCategory?.name ?? '',
        categoryId: selectedCategory?.id,
        account: String(data.get('account') ?? '').trim(),
        sourceAccount: transaction.sourceAccount ?? '',
        destinationAccount: transaction.destinationAccount ?? '',
        type: transaction.type,
        status: transaction.status,
        amountCents,
        grossAmountCents,
        discountCents,
        taxCents,
        feeCents,
        costCents: transaction.costCents,
        date: String(data.get('date') ?? ''),
        competenceDate: String(data.get('competenceDate') ?? ''),
        dueDate: String(data.get('dueDate') ?? '') || undefined,
        counterpartyName: String(data.get('counterpartyName') ?? '').trim() || undefined,
        documentNumber: String(data.get('documentNumber') ?? '').trim() || undefined,
        items,
        notes: String(data.get('notes') ?? '').trim() || undefined,
      })
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar as alterações.'))
    }
  }

  return <dialog ref={dialogRef} className="transaction-dialog" aria-labelledby="edit-transaction-title" onClose={onClose} onCancel={(event) => { event.preventDefault(); onClose() }}>
    <section className="transaction-modal">
      <div className="modal-head"><div><p className="eyebrow">MOVIMENTAÇÕES</p><h2 id="edit-transaction-title">Editar lançamento</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><AppIcon name="close" size={17} /></button></div>
      <p className="mb-4 rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs leading-5 text-orange-950">O status continua automático. Se já houve liquidação, estorne-a antes de editar. Alterações em compras e vendas substituem o registro anterior e preservam o histórico.</p>
      <form className="transaction-form" onSubmit={(event) => void submit(event)}>
        <label>Tipo de operação<input value={transaction.type === 'sale' ? 'Venda' : transaction.type === 'purchase' ? 'Compra' : transaction.type} readOnly /></label>
        <label>Descrição<input name="description" defaultValue={transaction.description} maxLength={240} required /></label>
        {isCommercial ? <div className="rounded-lg border border-border p-3">
          <div className="mb-3 flex items-center justify-between"><strong className="text-xs">Itens</strong><button type="button" className="button button-outline" onClick={() => setLines((current) => [...current, {
            key: Math.max(0, ...current.map((line) => line.key)) + 1,
            productId: availableProducts[0]?.id ?? '',
            quantity: '1',
            unitPrice: availableProducts[0] ? moneyInput(transaction.type === 'purchase' ? availableProducts[0].purchaseCostCents : availableProducts[0].salePriceCents) : '',
            discount: '',
            tax: '',
          }])} disabled={!availableProducts.length}><AppIcon name="plus" size={14} /> Adicionar</button></div>
          <div className="space-y-4">{lines.map((line) => {
            const product = products.find((candidate) => candidate.id === line.productId)
            return <div key={line.key} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
            <div className="flex items-end gap-2"><label className="min-w-0 flex-1">Produto/serviço<select value={line.productId} onChange={(event) => {
              const product = products.find((candidate) => candidate.id === event.target.value)
              updateLine(line.key, {
                productId: event.target.value,
                unitPrice: moneyInput(transaction.type === 'purchase' ? product?.purchaseCostCents ?? 0 : product?.salePriceCents ?? 0),
                optionPriceCents: undefined,
              })
            }} required><option value="">Selecione</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label><button type="button" className="icon-button" aria-label="Remover item" onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== line.key))} disabled={lines.length === 1}><AppIcon name="trash" size={14} /></button></div>
            {transaction.type === 'sale' && product?.saleOptions.length ? <label>Quantidade com preço definido<select value="" onChange={(event) => {
              const option = product.saleOptions.find((candidate) => candidate.id === event.target.value)
              if (option) updateLine(line.key, {
                quantity: String(option.quantity).replace('.', ','),
                unitPrice: moneyInput(option.quantity > 0 ? Math.round(option.priceCents / option.quantity) : 0),
                optionPriceCents: option.priceCents,
              })
            }}><option value="">Selecione uma opção</option>{product.saleOptions.map((option) => <option key={option.id ?? `${option.quantity}-${option.priceCents}`} value={option.id}>{option.quantity} {product.unitName} — {formatBRL(option.priceCents)}</option>)}</select></label> : null}
            <div className="form-row"><label>Quantidade{product ? ` (${product.unitName})` : ''}<input type="number" min="0.0001" step="0.0001" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value, optionPriceCents: undefined })} required /></label><label>Preço unitário{product ? ` (R$ / ${product.unitName})` : ' (R$)'}<input inputMode="decimal" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value, optionPriceCents: undefined })} required /></label></div>
            <div className="form-row"><label>Desconto<input inputMode="decimal" value={line.discount} onChange={(event) => updateLine(line.key, { discount: event.target.value })} /></label><label>Imposto<input inputMode="decimal" value={line.tax} onChange={(event) => updateLine(line.key, { tax: event.target.value })} /></label></div>
          </div>
          })}</div>
          {transaction.type === 'sale' && <label className="mt-3">Taxa adicional (R$)<input name="fee" inputMode="decimal" value={saleFee} onChange={(event) => setSaleFee(event.target.value)} placeholder="0,00" /></label>}
          <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-xs">Novo total{transaction.type === 'sale' ? ' incluindo taxa adicional' : ''}: <strong>{formatBRL(commercialTotal)}</strong></p>
          <div className="form-row mt-3"><label>Cliente/fornecedor<input name="counterpartyName" defaultValue={transaction.counterpartyName} maxLength={180} /></label><label>Nº do documento<input name="documentNumber" defaultValue={transaction.documentNumber} maxLength={80} /></label></div>
        </div> : <div className="rounded-lg border border-border p-3">
          <p className="mb-3 text-xs font-semibold">Valores da operação</p>
          <div className="form-row"><MoneyField name="gross" label="Valor bruto (R$)" initial={transaction.grossAmountCents} /><MoneyField name="discount" label="Desconto (R$)" initial={transaction.discountCents} /></div>
          <div className="form-row"><MoneyField name="tax" label="Impostos (R$)" initial={transaction.taxCents} /><MoneyField name="fee" label="Taxas (R$)" initial={transaction.feeCents} /></div>
          <p className="text-right text-xs text-muted-foreground">Valor líquido atual: <strong className="text-foreground">{formatBRL(transaction.amountCents)}</strong></p>
        </div>}
        <label>Conta financeira<select name="account" defaultValue={transaction.account ?? ''}><option value="">Não vinculada</option>{transaction.account && !availableAccounts.some((account) => account.name === transaction.account) && <option value={transaction.account}>{transaction.account} (arquivada)</option>}{availableAccounts.map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label>
        <div className="form-row"><label>Data da operação<input name="date" type="date" defaultValue={transaction.date} required /></label><label>Competência<input name="competenceDate" type="date" defaultValue={transaction.competenceDate} required /></label></div>
        <label>Vencimento<input name="dueDate" type="date" defaultValue={transaction.dueDate} /></label>
        <label>Categoria<select name="categoryId" defaultValue={transaction.categoryId ?? ''}><option value="">Sem categoria</option>{transaction.categoryId && !availableCategories.some((category) => category.id === transaction.categoryId) && <option value={transaction.categoryId}>{transaction.category || 'Categoria'} (arquivada)</option>}{availableCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label>Observações<textarea name="notes" rows={3} defaultValue={transaction.notes} maxLength={2000} /></label>
        {message && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">{message}</p>}
        <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar alterações'}</button></div>
      </form>
    </section>
  </dialog>
}

function MoneyField({ name, label, initial }: { name: string; label: string; initial: number }) {
  return <label>{label}<input name={name} inputMode="decimal" defaultValue={moneyInput(initial)} required /></label>
}
