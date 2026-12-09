'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { AppIcon } from '@/components/ui/app-icon'
import { ThemeToggle } from '@/components/theme-toggle'
import { AuthScreen } from './auth-screen'
import { FinanceDashboard } from './finance-dashboard'
import { FinanceSidebar, type FinancePage } from './finance-sidebar'
import { TransactionsPage } from './transactions-page'
import { ReportsPage } from './reports-page'
import { SettingsPage } from './settings-page'
import { createFinanceRepository } from '@/lib/data/finance-repository'
import type { FinanceAccount, FinanceCategory, ProductInput } from '@/lib/data/finance-repository'
import type { FinanceProduct, Transaction } from '@/lib/finance'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'
import type { Database } from '@/lib/supabase/database.types'
import { EmployeesPage } from './employees-page'
import { getErrorMessage } from '@/lib/supabase/errors'

type Organization = { id: string; name: string }

export function FinanceApplication() {
  const [activePage, setActivePage] = useState<FinancePage>('Dashboard')
  const [visitedPages, setVisitedPages] = useState<FinancePage[]>(['Dashboard'])
  const [client, setClient] = useState<SupabaseClient<Database> | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const authUserIdRef = useRef<string | null>(null)
  const [organization, setOrganization] = useState<Organization | null>(null)
  const [rows, setRows] = useState<Transaction[]>([])
  const [products, setProducts] = useState<FinanceProduct[]>([])
  const [categories, setCategories] = useState<FinanceCategory[]>([])
  const [accounts, setAccounts] = useState<FinanceAccount[]>([])
  const [configurationError, setConfigurationError] = useState('')
  const [organizationError, setOrganizationError] = useState('')
  const [dataError, setDataError] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [organizationSaving, setOrganizationSaving] = useState(false)
  const [authLoading, setAuthLoading] = useState(true)
  const [organizationLoading, setOrganizationLoading] = useState(false)
  const [dataLoading, setDataLoading] = useState(false)
  const [organizationCheck, setOrganizationCheck] = useState(0)
  const [dataRefresh, setDataRefresh] = useState(0)
  const financeRepository = useMemo(() => client ? createFinanceRepository(client) : null, [client])
  const userId = session?.user.id

  function navigateToPage(page: FinancePage) {
    setActivePage(page)
    setVisitedPages((current) => current.includes(page) ? current : [...current, page])
  }

  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | undefined

    try {
      const supabase = getSupabaseBrowserClient()
      setClient(supabase)
      const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
        if (!active) return
        const nextUserId = nextSession?.user.id ?? null
        const userChanged = authUserIdRef.current !== nextUserId
        authUserIdRef.current = nextUserId
        setSession(nextSession)
        if (userChanged || event === 'SIGNED_OUT') {
          setOrganization(null)
          setRows([])
          setProducts([])
          setCategories([])
          setAccounts([])
        }
      })
      unsubscribe = () => data.subscription.unsubscribe()

      supabase.auth.getSession().then(({ data: sessionData, error }) => {
        if (!active) return
        if (error) {
          setConfigurationError(error.message)
          return
        }
        authUserIdRef.current = sessionData.session?.user.id ?? null
        setSession(sessionData.session)
      }).catch((error: unknown) => {
        if (active) setConfigurationError(getErrorMessage(error, 'Ocorreu um erro inesperado ao acessar seus dados.'))
      }).finally(() => {
        if (active) setAuthLoading(false)
      })
    } catch (error) {
      setConfigurationError(getErrorMessage(error, 'Ocorreu um erro inesperado ao acessar seus dados.'))
      setAuthLoading(false)
    }

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    const supabase = client
    if (!supabase || !userId) return

    let active = true
    setOrganization(null)
    setOrganizationError('')
    setOrganizationLoading(true)

    async function loadOrganization(supabase: SupabaseClient<Database>, currentUserId: string) {
      const { data: membership, error: membershipError } = await supabase
        .from('organization_members')
        .select('organization_id')
        .eq('user_id', currentUserId)
        .limit(1)
        .maybeSingle()
      if (membershipError) throw membershipError

      if (!membership) {
        if (active) setOrganization(null)
        return
      }

      const { data, error } = await supabase
        .from('organizations')
        .select('id,name')
        .eq('id', membership.organization_id)
        .single()
      if (error) throw error
      if (active) setOrganization(data)
    }

    loadOrganization(supabase, userId).catch((error: unknown) => {
      if (active) setOrganizationError(getErrorMessage(error, 'Ocorreu um erro inesperado ao carregar a organização.'))
    }).finally(() => {
      if (active) setOrganizationLoading(false)
    })

    return () => {
      active = false
    }
  }, [client, userId, organizationCheck])

  useEffect(() => {
    if (!client || !organization || !financeRepository) return

    let active = true
    setRows([])
    setProducts([])
    setDataError('')
    setDataLoading(true)

    Promise.allSettled([
      financeRepository.listTransactions(organization.id, { basis: 'cash' }),
      financeRepository.listProducts(organization.id),
      financeRepository.listCategories(organization.id),
      financeRepository.listAccounts(organization.id),
    ]).then(([transactionsResult, productsResult, categoriesResult, accountsResult]) => {
      if (!active) return
      const failures: string[] = []
      if (transactionsResult.status === 'fulfilled') setRows(transactionsResult.value)
      else failures.push(`Movimentações: ${getErrorMessage(transactionsResult.reason, 'falha inesperada')}`)
      if (productsResult.status === 'fulfilled') setProducts(productsResult.value)
      else failures.push(`Catálogo e estoque: ${getErrorMessage(productsResult.reason, 'falha inesperada')}. Verifique se a migration 016 foi aplicada.`)
      if (categoriesResult.status === 'fulfilled') setCategories(categoriesResult.value)
      else failures.push(`Categorias: ${getErrorMessage(categoriesResult.reason, 'falha inesperada')}`)
      if (accountsResult.status === 'fulfilled') setAccounts(accountsResult.value)
      else failures.push(`Contas financeiras: ${getErrorMessage(accountsResult.reason, 'falha inesperada')}`)
      setDataError(failures.join(' · '))
    }).finally(() => {
      if (active) setDataLoading(false)
    })

    return () => {
      active = false
    }
  }, [client, organization, dataRefresh, financeRepository])

  async function handleCreateOrganization(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client) return
    setOrganizationSaving(true)
    setOrganizationError('')

    try {
      const { data, error } = await client.rpc('create_organization', { organization_name: organizationName.trim() })
      if (error) throw error
      setOrganizationName('')
      setOrganizationCheck((value) => value + 1)
    } catch (error) {
      setOrganizationError(getErrorMessage(error, 'Não foi possível criar a organização.'))
    } finally {
      setOrganizationSaving(false)
    }
  }

  async function handleSaveTransaction(input: Omit<Transaction, 'id' | 'settlements'>) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    const saved = await financeRepository.createTransaction(organization.id, input)
    const [updatedRows, updatedProducts] = await Promise.all([
      financeRepository.listTransactions(organization.id, { basis: 'cash' }),
      financeRepository.listProducts(organization.id),
    ])
    setRows(updatedRows)
    setProducts(updatedProducts)
    return saved
  }

  async function handleUpdateTransaction(transactionId: string, input: Omit<Transaction, 'id' | 'settlements'>) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    const saved = await financeRepository.updateTransaction(organization.id, transactionId, input)
    const [updatedRows, updatedProducts] = await Promise.all([
      financeRepository.listTransactions(organization.id, { basis: 'cash' }),
      financeRepository.listProducts(organization.id),
    ])
    setRows(updatedRows)
    setProducts(updatedProducts)
    return saved
  }

  async function handleSettleTransaction(transactionId: string) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    await financeRepository.settleTransaction(organization.id, transactionId)
    const updatedRows = await financeRepository.listTransactions(organization.id, { basis: 'cash' })
    setRows(updatedRows)
  }

  async function handleReverseTransaction(transactionId: string) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    await financeRepository.reverseSettlements(organization.id, transactionId)
    const updatedRows = await financeRepository.listTransactions(organization.id, { basis: 'cash' })
    setRows(updatedRows)
  }

  async function handleDeleteTransaction(transactionId: string) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    await financeRepository.deleteTransaction(organization.id, transactionId)
    const [updatedRows, updatedProducts] = await Promise.all([
      financeRepository.listTransactions(organization.id, { basis: 'cash' }),
      financeRepository.listProducts(organization.id),
    ])
    setRows(updatedRows)
    setProducts(updatedProducts)
    setDataRefresh((value) => value + 1)
  }

  async function handleSaveProduct(input: ProductInput) {
    if (!financeRepository || !organization) throw new Error('A organização ainda não está carregada.')
    const saved = await financeRepository.saveProduct(organization.id, input)
    setProducts(await financeRepository.listProducts(organization.id))
    return saved
  }

  async function handleSignOut() {
    if (!client) return
    const { error } = await client.auth.signOut()
    if (error) setConfigurationError(error.message)
  }

  if (configurationError && !client) {
    return <SetupMessage title="Não foi possível acessar seus dados" description={configurationError} />
  }
  if (authLoading || !client) {
    return <SetupMessage title="Carregando seus dados" description="Verificando sua sessão…" />
  }
  if (!session) return <AuthScreen client={client} />

  if (organizationLoading) {
    return <SetupMessage title="Carregando organização" description="Consultando as organizações disponíveis para esta conta…" />
  }
  if (organizationError && !organization) {
    return <SetupMessage title="Falha ao carregar organização" description={organizationError} onRetry={() => setOrganizationCheck((value) => value + 1)} />
  }
  if (!organization) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
        <div className="fixed right-4 top-4 z-10"><ThemeToggle /></div>
        <section className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm">
          <p className="eyebrow">PRIMEIRO ACESSO</p>
          <h1 className="mt-2 text-2xl font-semibold text-foreground">Crie sua organização</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Os lançamentos financeiros ficam isolados por organização e protegidos pelas políticas do banco.</p>
          <form className="mt-6 space-y-4" onSubmit={handleCreateOrganization}>
            <label className="block text-sm font-medium text-foreground">Nome da organização
              <input className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} minLength={1} maxLength={160} required />
            </label>
            {organizationError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{organizationError}</p>}
            <button type="submit" className="button button-primary w-full justify-center" disabled={organizationSaving}>{organizationSaving ? 'Criando…' : 'Criar organização'}</button>
          </form>
          <button type="button" className="mt-4 text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={handleSignOut}>Sair da conta</button>
        </section>
      </main>
    )
  }

  return (
    <div className="finance-app">
      <FinanceSidebar active={activePage} organizationName={organization.name} onNavigate={navigateToPage} />
      <main className="dashboard-main">
        <header className="topbar">
          <div className="breadcrumb"><span>Finora</span><span className="breadcrumb-slash">/</span><strong>{activePage}</strong></div>
          <div className="top-actions">
            <ThemeToggle />
            <span className="top-divider" />
            <div className="profile-button">
              <span className="profile-avatar"><AppIcon name="shield" size={15} /></span>
              <span className="profile-copy"><strong>{organization.name}</strong><small>{session.user.email}</small></span>
              <AppIcon name="chevronDown" size={15} />
            </div>
            <button type="button" className="icon-button" onClick={handleSignOut} aria-label="Sair da conta" title="Sair da conta"><AppIcon name="signOut" size={16} /></button>
          </div>
        </header>

        <div className="dashboard-content">
          {dataError && <section role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"><span>Erro ao carregar dados: {dataError}</span><button type="button" className="button button-outline" onClick={() => setDataRefresh((value) => value + 1)}><AppIcon name="arrowsRotate" size={14} /> Tentar novamente</button></section>}
          {dataLoading && <p role="status" className="mb-4 text-xs text-muted-foreground">Atualizando dados financeiros…</p>}
          <div className="mt-6">
            {visitedPages.includes('Dashboard') && <div hidden={activePage !== 'Dashboard'}><FinanceDashboard rows={rows} onNavigate={navigateToPage} /></div>}
            {visitedPages.includes('Movimentações') && <div hidden={activePage !== 'Movimentações'}><TransactionsPage rows={rows} products={products} categories={categories} accounts={accounts} onOpenSettings={() => navigateToPage('Configurações')} onSave={handleSaveTransaction} onUpdate={handleUpdateTransaction} onDelete={handleDeleteTransaction} onSettle={handleSettleTransaction} onReverse={handleReverseTransaction} onSaveProduct={handleSaveProduct} /></div>}
            {visitedPages.includes('Funcionários') && financeRepository && <div hidden={activePage !== 'Funcionários'}><EmployeesPage organizationId={organization.id} repository={financeRepository} accounts={accounts} onTransactionsChanged={() => setDataRefresh((value) => value + 1)} /></div>}
            {visitedPages.includes('Relatórios') && <div hidden={activePage !== 'Relatórios'}><ReportsPage rows={rows} /></div>}
            {visitedPages.includes('Configurações') && financeRepository && <div hidden={activePage !== 'Configurações'}><SettingsPage organizationId={organization.id} repository={financeRepository} categories={categories} accounts={accounts} onDataChanged={() => setDataRefresh((value) => value + 1)} /></div>}
          </div>
          <footer className="dashboard-footer mt-8">
            <span>Finora <span>•</span> Gestão financeira centralizada</span>
          </footer>
        </div>
      </main>
    </div>
  )
}

function SetupMessage({ title, description, onRetry }: { title: string; description: string; onRetry?: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="fixed right-4 top-4 z-10"><ThemeToggle /></div>
      <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-7 shadow-sm">
        <p className="eyebrow">FINORA</p>
        <h1 className="mt-2 text-xl font-semibold text-foreground">{title}</h1>
        <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">{description}</p>
        {onRetry && <button type="button" className="button button-primary mt-5" onClick={onRetry}><AppIcon name="arrowsRotate" size={14} /> Tentar novamente</button>}
      </section>
    </main>
  )
}
