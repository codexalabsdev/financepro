'use client'

import { useState, type FormEvent } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import type {
  FinanceAccount,
  FinanceAccountInput,
  FinanceCategory,
  FinanceCategoryDirection,
  FinanceCategoryInput,
  FinanceRepository,
} from '@/lib/data/finance-repository'
import { getErrorMessage } from '@/lib/supabase/errors'

type SettingsSection = 'accounts' | 'categories'

const directions: Array<{ value: FinanceCategoryDirection; label: string }> = [
  { value: 'income', label: 'Receitas' },
  { value: 'expense', label: 'Despesas e custos' },
  { value: 'both', label: 'Receitas e despesas' },
  { value: 'investment', label: 'Investimentos' },
  { value: 'transfer', label: 'Transferências' },
]

const accountKinds: Array<{ value: FinanceAccountInput['kind']; label: string }> = [
  { value: 'checking', label: 'Conta corrente' },
  { value: 'savings', label: 'Poupança' },
  { value: 'cash', label: 'Dinheiro' },
  { value: 'credit_card', label: 'Cartão de crédito' },
  { value: 'investment', label: 'Investimento' },
  { value: 'other', label: 'Outra' },
]

function findCategoryDirection(value: string): FinanceCategoryDirection | undefined {
  return directions.find((direction) => direction.value === value)?.value
}

function findAccountKind(value: string): FinanceAccountInput['kind'] | undefined {
  return accountKinds.find((kind) => kind.value === value)?.value
}

export function SettingsPage({ organizationId, repository, accounts, categories, onDataChanged }: {
  organizationId: string
  repository: FinanceRepository
  accounts: FinanceAccount[]
  categories: FinanceCategory[]
  onDataChanged: () => void
}) {
  const [active, setActive] = useState<SettingsSection>('categories')
  const [categoryToEdit, setCategoryToEdit] = useState<FinanceCategory | null>(null)
  const [accountToEdit, setAccountToEdit] = useState<FinanceAccount | null>(null)
  const [categoryFormOpen, setCategoryFormOpen] = useState(false)
  const [accountFormOpen, setAccountFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const direction = findCategoryDirection(String(formData.get('direction') ?? ''))
    if (!direction) {
      setMessage('Selecione uma direção válida para a categoria.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      await repository.saveCategory(organizationId, {
        id: categoryToEdit?.id,
        name: String(formData.get('name') ?? ''),
        direction,
        isActive: formData.get('isActive') === 'on',
      })
      setCategoryToEdit(null)
      setCategoryFormOpen(false)
      onDataChanged()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar a categoria.'))
    } finally {
      setSaving(false)
    }
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const kind = findAccountKind(String(formData.get('kind') ?? ''))
    if (!kind) {
      setMessage('Selecione um tipo válido para a conta.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      await repository.saveAccount(organizationId, {
        id: accountToEdit?.id,
        name: String(formData.get('name') ?? ''),
        kind,
        isActive: formData.get('isActive') === 'on',
      })
      setAccountToEdit(null)
      setAccountFormOpen(false)
      onDataChanged()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar a conta financeira.'))
    } finally {
      setSaving(false)
    }
  }

  async function toggleCategory(category: FinanceCategory) {
    setSaving(true)
    setMessage('')
    try {
      await repository.saveCategory(organizationId, { ...category, isActive: !category.isActive })
      onDataChanged()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível atualizar a categoria.'))
    } finally {
      setSaving(false)
    }
  }

  async function toggleAccount(account: FinanceAccount) {
    setSaving(true)
    setMessage('')
    try {
      await repository.saveAccount(organizationId, { ...account, isActive: !account.isActive })
      onDataChanged()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível atualizar a conta financeira.'))
    } finally {
      setSaving(false)
    }
  }

  const isCategories = active === 'categories'

  return <section aria-labelledby="settings-title">
    <div className="welcome-row">
      <div><p className="eyebrow">ADMINISTRAÇÃO</p><h1 id="settings-title">Configurações</h1><p className="welcome-copy">Cadastros compartilhados com movimentações, folha e relatórios.</p></div>
    </div>
    <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Cadastros financeiros">
      <button type="button" role="tab" aria-selected={active === 'categories'} className={`button ${active === 'categories' ? 'button-primary' : 'button-outline'}`} onClick={() => { setActive('categories'); setMessage('') }}><AppIcon name="folder" size={15} /> Categorias</button>
      <button type="button" role="tab" aria-selected={active === 'accounts'} className={`button ${active === 'accounts' ? 'button-primary' : 'button-outline'}`} onClick={() => { setActive('accounts'); setMessage('') }}><AppIcon name="wallet" size={15} /> Contas financeiras</button>
    </div>
    <section className="panel overflow-hidden" role="tabpanel">
      <div className="panel-heading border-b border-border p-4">
        <div><h2>{isCategories ? 'Categorias' : 'Contas financeiras'}</h2><p>{isCategories ? 'As categorias ficam disponíveis nos lançamentos e organizam os relatórios.' : 'As contas cadastradas podem ser associadas aos lançamentos e liquidações.'}</p></div>
        <button type="button" className="button button-outline" onClick={() => {
          setMessage('')
          if (isCategories) {
            setCategoryToEdit(null)
            setCategoryFormOpen((open) => !open)
          } else {
            setAccountToEdit(null)
            setAccountFormOpen((open) => !open)
          }
        }}><AppIcon name="plus" size={15} /> {isCategories ? 'Nova categoria' : 'Nova conta'}</button>
      </div>
      {message && <p role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{message}</p>}

      {isCategories && (categoryFormOpen || categoryToEdit) && <form className="grid gap-3 border-b border-border bg-muted/30 p-4 sm:grid-cols-[1fr_1fr_auto_auto]" onSubmit={(event) => void saveCategory(event)}>
        <label className="text-xs font-medium">Nome<input name="name" defaultValue={categoryToEdit?.name} maxLength={100} required className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm" /></label>
        <label className="text-xs font-medium">Direção<select name="direction" defaultValue={categoryToEdit?.direction ?? 'expense'} className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm">{directions.map((direction) => <option key={direction.value} value={direction.value}>{direction.label}</option>)}</select></label>
        <label className="flex items-center gap-2 self-end pb-2 text-xs"><input name="isActive" type="checkbox" defaultChecked={categoryToEdit?.isActive ?? true} /> Ativa</label>
        <div className="flex gap-2 self-end"><button type="button" className="button button-outline" onClick={() => { setCategoryFormOpen(false); setCategoryToEdit(null) }}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</button></div>
      </form>}

      {!isCategories && (accountFormOpen || accountToEdit) && <form className="grid gap-3 border-b border-border bg-muted/30 p-4 sm:grid-cols-[1fr_1fr_auto_auto]" onSubmit={(event) => void saveAccount(event)}>
        <label className="text-xs font-medium">Nome<input name="name" defaultValue={accountToEdit?.name} maxLength={120} required className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm" /></label>
        <label className="text-xs font-medium">Tipo<select name="kind" defaultValue={accountToEdit?.kind ?? 'checking'} className="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm">{accountKinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}</select></label>
        <label className="flex items-center gap-2 self-end pb-2 text-xs"><input name="isActive" type="checkbox" defaultChecked={accountToEdit?.isActive ?? true} /> Ativa</label>
        <div className="flex gap-2 self-end"><button type="button" className="button button-outline" onClick={() => { setAccountFormOpen(false); setAccountToEdit(null) }}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</button></div>
      </form>}

      {isCategories ? <div className="table-scroll"><table><thead><tr><th>Categoria</th><th>Direção</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
        {categories.map((category) => <tr key={category.id}><td>{category.name}</td><td>{directions.find((direction) => direction.value === category.direction)?.label ?? category.direction}</td><td>{category.isActive ? 'Ativa' : 'Arquivada'}</td><td><div className="flex gap-3"><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => { setCategoryToEdit(category); setCategoryFormOpen(false); setMessage('') }}>Editar</button><button type="button" className="text-xs font-semibold text-primary hover:underline disabled:opacity-50" onClick={() => void toggleCategory(category)} disabled={saving}>{category.isActive ? 'Arquivar' : 'Reativar'}</button></div></td></tr>)}
      </tbody></table>{categories.length === 0 && <p className="p-5 text-sm text-muted-foreground">Cadastre uma categoria para usá-la nas movimentações.</p>}</div> : <div className="table-scroll"><table><thead><tr><th>Conta</th><th>Tipo</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
        {accounts.map((account) => <tr key={account.id}><td>{account.name}</td><td>{accountKinds.find((kind) => kind.value === account.kind)?.label ?? account.kind}</td><td>{account.isActive ? 'Ativa' : 'Arquivada'}</td><td><div className="flex gap-3"><button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => { setAccountToEdit(account); setAccountFormOpen(false); setMessage('') }}>Editar</button><button type="button" className="text-xs font-semibold text-primary hover:underline disabled:opacity-50" onClick={() => void toggleAccount(account)} disabled={saving}>{account.isActive ? 'Arquivar' : 'Reativar'}</button></div></td></tr>)}
      </tbody></table>{accounts.length === 0 && <p className="p-5 text-sm text-muted-foreground">Cadastre uma conta financeira para associá-la aos lançamentos e pagamentos.</p>}</div>}
    </section>
  </section>
}
