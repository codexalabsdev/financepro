'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import { parseMoneyToCents, type FinanceProduct, type FinanceProductSaleOption } from '@/lib/finance'
import type { ProductInput } from '@/lib/data/finance-repository'
import { getErrorMessage } from '@/lib/supabase/errors'

const unitOptions = [
  { value: 'un', label: 'Unidade (un)' },
  { value: 'g', label: 'Gramas (g)' },
  { value: 'kg', label: 'Quilogramas (kg)' },
  { value: 'ml', label: 'Mililitros (ml)' },
  { value: 'L', label: 'Litros (L)' },
  { value: 'm', label: 'Metros (m)' },
]

export function ProductDialog({ product, saving, onClose, onSave, stockOnly = false }: {
  product: FinanceProduct | null
  saving: boolean
  onClose: () => void
  onSave: (input: ProductInput) => Promise<void>
  stockOnly?: boolean
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState<FinanceProduct['kind']>(product?.kind ?? 'product')
  const [trackInventory, setTrackInventory] = useState(product?.trackInventory ?? true)
  const [unitName, setUnitName] = useState(product?.unitName ?? 'un')
  const [saleOptions, setSaleOptions] = useState(() => (product?.saleOptions ?? []).map((option, index) => ({
    key: index + 1,
    quantity: String(option.quantity).replace('.', ','),
    price: (option.priceCents / 100).toFixed(2).replace('.', ','),
  })))
  const [nextOptionKey, setNextOptionKey] = useState(saleOptions.length + 1)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    if (stockOnly && product) {
      const rawStock = String(formData.get('stockQuantity') ?? '').trim().replace(',', '.')
      const stockQuantity = Number(rawStock)
      if (!Number.isFinite(stockQuantity) || stockQuantity < 0) {
        setMessage('Informe uma quantidade de estoque válida e não negativa.')
        return
      }
      const stockAdjustmentDate = String(formData.get('stockAdjustmentDate') ?? '')
      try {
        await onSave({
          id: product.id,
          name: product.name,
          sku: product.sku ?? '',
          kind: product.kind,
          description: product.description ?? '',
          unitName: product.unitName,
          salePriceCents: product.salePriceCents,
          purchaseCostCents: product.purchaseCostCents,
          trackInventory: product.trackInventory,
          isActive: product.isActive,
          stockQuantity,
          stockAdjustmentDate,
        })
      } catch (error) {
        setMessage(getErrorMessage(error, 'Não foi possível ajustar o estoque.'))
      }
      return
    }
    const salePriceCents = parseMoneyToCents(String(formData.get('salePrice') ?? ''))
    const purchaseCostCents = parseMoneyToCents(String(formData.get('purchaseCost') ?? ''))
    const kind = String(formData.get('kind')) as FinanceProduct['kind']
    if (salePriceCents === null || purchaseCostCents === null) {
      setMessage('Informe preços e custos com até duas casas decimais.')
      return
    }
    const parsedSaleOptions: FinanceProductSaleOption[] = []
    for (const option of saleOptions) {
      const quantity = Number(String(option.quantity).trim().replace(',', '.'))
      const priceCents = parseMoneyToCents(option.price.trim())
      if (!Number.isFinite(quantity) || quantity <= 0 || priceCents === null) {
        setMessage('Preencha quantidade e preço válidos em todas as opções.')
        return
      }
      parsedSaleOptions.push({ quantity, priceCents })
    }
    try {
      await onSave({
        id: product?.id,
        name: String(formData.get('name') ?? ''),
        sku: String(formData.get('sku') ?? ''),
        kind,
        description: String(formData.get('description') ?? ''),
        unitName: String(formData.get('unitName') ?? 'un'),
        salePriceCents,
        purchaseCostCents,
        trackInventory: kind === 'product' && trackInventory,
        isActive: formData.get('isActive') === 'on',
        saleOptions: parsedSaleOptions,
      })
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar o item.'))
    }
  }

  return <dialog ref={dialogRef} className="transaction-dialog" aria-labelledby="product-dialog-title" onClose={onClose} onCancel={(event) => { event.preventDefault(); onClose() }}>
    <section className="transaction-modal">
      <div className="modal-head"><div><p className="eyebrow">ESTOQUE</p><h2 id="product-dialog-title">{stockOnly ? `Ajustar estoque — ${product?.name ?? ''}` : product ? 'Editar item' : 'Novo produto ou serviço'}</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><AppIcon name="close" size={17} /></button></div>
      <form className="transaction-form" onSubmit={(event) => void submit(event)}>
        {stockOnly && product && <>
          <label>Quantidade em estoque ({product.unitName})<input name="stockQuantity" inputMode="decimal" defaultValue={String(product.stockQuantity).replace('.', ',')} required /></label>
          <label>Data da contagem<input name="stockAdjustmentDate" type="date" defaultValue={new Date().toLocaleDateString('en-CA')} max={new Date().toLocaleDateString('en-CA')} required /></label>
          <p className="text-xs leading-5 text-muted-foreground">Para hoje, o saldo vale a partir deste momento. Em uma data passada, ele vale no fechamento do dia; compras e vendas posteriores continuam sendo consideradas. Nenhuma movimentação financeira será criada.</p>
        </>}
        {!stockOnly && <>
        <label>Nome<input name="name" defaultValue={product?.name} maxLength={180} required /></label>
        <div className="form-row"><label>Tipo<select name="kind" value={kind} onChange={(event) => {
          const nextKind = event.target.value as FinanceProduct['kind']
          setKind(nextKind)
          if (nextKind === 'service') setTrackInventory(false)
        }}><option value="product">Produto</option><option value="service">Serviço</option></select></label><label>SKU<input name="sku" defaultValue={product?.sku} maxLength={80} /></label></div>
        <div className="form-row"><label>Unidade de estoque<select name="unitName" value={unitName} onChange={(event) => setUnitName(event.target.value)}>{!unitOptions.some((unit) => unit.value === unitName) && <option value={unitName}>{unitName} (atual)</option>}{unitOptions.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label><label>Preço de venda (R$ / {unitName})<input name="salePrice" inputMode="decimal" defaultValue={product ? (product.salePriceCents / 100).toFixed(2).replace('.', ',') : '0,00'} required /></label></div>
        <label>Custo padrão de compra (R$ / {unitName})<input name="purchaseCost" inputMode="decimal" defaultValue={product ? (product.purchaseCostCents / 100).toFixed(2).replace('.', ',') : '0,00'} required /></label>
        <div className="rounded-lg border border-border p-3">
          <div className="mb-3 flex items-center justify-between gap-3"><strong className="text-xs">Opções de quantidade e preço</strong><button type="button" className="button button-outline" onClick={() => { setSaleOptions((current) => [...current, { key: nextOptionKey, quantity: '1', price: '0,00' }]); setNextOptionKey((current) => current + 1) }}><AppIcon name="plus" size={14} /> Adicionar opção</button></div>
          {saleOptions.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma opção cadastrada. O preço padrão continuará sendo usado.</p>}
          <div className="space-y-2">{saleOptions.map((option) => <div key={option.key} className="form-row items-end"><label>Quantidade ({unitName})<input inputMode="decimal" value={option.quantity} onChange={(event) => setSaleOptions((current) => current.map((item) => item.key === option.key ? { ...item, quantity: event.target.value } : item))} /></label><label>Preço total da opção (R$)<input inputMode="decimal" value={option.price} onChange={(event) => setSaleOptions((current) => current.map((item) => item.key === option.key ? { ...item, price: event.target.value } : item))} /></label><button type="button" className="icon-button" aria-label="Remover opção" onClick={() => setSaleOptions((current) => current.filter((item) => item.key !== option.key))}><AppIcon name="trash" size={15} /></button></div>)}</div>
        </div>
        <label>Descrição<textarea name="description" rows={2} defaultValue={product?.description} maxLength={2000} /></label>
        <label className="inline-flex items-center gap-2"><input name="trackInventory" type="checkbox" disabled={kind === 'service'} checked={kind === 'product' && trackInventory} onChange={(event) => setTrackInventory(event.target.checked)} /> Controlar estoque e custo médio ponderado</label>
        <label className="inline-flex items-center gap-2"><input name="isActive" type="checkbox" defaultChecked={product?.isActive ?? true} /> Ativo para novas compras e vendas</label>
        </>}
        {message && <p role="alert" className="text-xs text-rose-800">{message}</p>}
        <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar item'}</button></div>
      </form>
    </section>
  </dialog>
}
