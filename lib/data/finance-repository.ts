import type { SupabaseClient } from '@supabase/supabase-js'
import {
  calculateMovingWeightedAverageCost,
  categoryDirectionForTransaction,
  getSettledAmountCents,
  sumInventoryQuantities,
  type Employee,
  type FinanceProduct,
  type PayrollRecord,
  type Settlement,
  type Transaction,
  type TransactionStatus,
  type TransactionType,
} from '@/lib/finance'
import type { Database, Json } from '@/lib/supabase/database.types'

export type FinanceFilters = {
  basis: 'cash' | 'accrual'
  start?: string
  end?: string
  type?: TransactionType
  status?: TransactionStatus
  categoryId?: string
  search?: string
}

export type FinanceCategoryDirection = 'income' | 'expense' | 'both' | 'investment' | 'transfer'
export type FinanceAccountKind = 'checking' | 'savings' | 'cash' | 'credit_card' | 'investment' | 'other'

export type FinanceCategory = {
  id: string
  name: string
  direction: FinanceCategoryDirection
  isActive: boolean
}

export type FinanceAccount = {
  id: string
  name: string
  kind: FinanceAccountKind
  isActive: boolean
}

export type FinanceRepository = {
  listTransactions(organizationId: string, filters: FinanceFilters): Promise<Transaction[]>
  createTransaction(organizationId: string, input: Omit<Transaction, 'id' | 'settlements'>): Promise<Transaction>
  updateTransaction(organizationId: string, transactionId: string, input: Omit<Transaction, 'id' | 'settlements'>): Promise<Transaction>
  deleteTransaction(organizationId: string, transactionId: string): Promise<void>
  settleTransaction(organizationId: string, transactionId: string): Promise<void>
  reverseSettlements(organizationId: string, transactionId: string): Promise<void>
  listCategories(organizationId: string): Promise<FinanceCategory[]>
  saveCategory(organizationId: string, input: FinanceCategoryInput): Promise<FinanceCategory>
  listAccounts(organizationId: string): Promise<FinanceAccount[]>
  saveAccount(organizationId: string, input: FinanceAccountInput): Promise<FinanceAccount>
  listProducts(organizationId: string): Promise<FinanceProduct[]>
  saveProduct(organizationId: string, input: ProductInput): Promise<FinanceProduct>
  listEmployees(organizationId: string): Promise<Employee[]>
  saveEmployee(organizationId: string, input: EmployeeInput): Promise<Employee>
  listPayrollRecords(organizationId: string): Promise<PayrollRecord[]>
  createSalaryPayment(organizationId: string, employeeId: string, period: string, additionsCents: number, deductionsCents: number, accountName: string, paymentDate?: string): Promise<void>
}

export type ProductInput = Omit<FinanceProduct, 'id' | 'stockQuantity' | 'averageCostCents' | 'saleOptions'> & {
  id?: string
  stockQuantity?: number
  stockAdjustmentDate?: string
  saleOptions?: FinanceProduct['saleOptions']
}
export type EmployeeInput = Omit<Employee, 'id'> & { id?: string }
export type FinanceCategoryInput = Omit<FinanceCategory, 'id'> & { id?: string }
export type FinanceAccountInput = Omit<FinanceAccount, 'id'> & { id?: string }
type Client = SupabaseClient<Database>
type TransactionRow = Database['public']['Tables']['financial_transactions']['Row']
type SettlementRow = Database['public']['Tables']['transaction_settlements']['Row']
type ProductRow = Database['public']['Tables']['products_services']['Row']
type InventoryMovementRow = Database['public']['Tables']['inventory_movements']['Row']
type CommercialDocumentRow = Database['public']['Tables']['commercial_documents']['Row']
type CommercialItemRow = Database['public']['Tables']['commercial_document_items']['Row']
type EmployeeRow = Database['public']['Tables']['employees']['Row']

function toCents(amount: number): number {
  return Math.round(amount * 100)
}

function mapTransaction(
  row: TransactionRow,
  settlements: SettlementRow[],
  categoryNames: Map<string, string>,
  accountNames: Map<string, string>,
  originalTypes: Map<string, TransactionType>,
  documents: Map<string, CommercialDocumentRow>,
  items: Map<string, NonNullable<Transaction['items']>>,
): Transaction {
  const settlementById = new Map(settlements.map((settlement) => [settlement.id, settlement]))

  return {
    id: row.id,
    description: row.description,
    category: row.category_id ? categoryNames.get(row.category_id) ?? '' : '',
    categoryId: row.category_id ?? undefined,
    account: row.account_id ? accountNames.get(row.account_id) ?? '' : '',
    accountId: row.account_id ?? undefined,
    sourceAccount: row.source_account_id ? accountNames.get(row.source_account_id) ?? '' : undefined,
    sourceAccountId: row.source_account_id ?? undefined,
    destinationAccount: row.destination_account_id ? accountNames.get(row.destination_account_id) ?? '' : undefined,
    destinationAccountId: row.destination_account_id ?? undefined,
    type: row.transaction_type,
    status: row.status,
    amountCents: toCents(row.total_amount),
    grossAmountCents: toCents(row.gross_amount),
    discountCents: toCents(row.discount_amount),
    taxCents: toCents(row.tax_amount),
    feeCents: toCents(row.fee_amount),
    costCents: toCents(row.cost_amount),
    date: row.transaction_date,
    competenceDate: row.competence_date,
    dueDate: row.due_date ?? undefined,
    settlements: settlements.map((settlement) => ({
      kind: settlement.settlement_kind,
      amountCents: toCents(settlement.amount),
      date: settlement.settled_at.slice(0, 10),
      accountId: settlement.account_id,
      reversesKind: settlement.reverses_settlement_id
        ? settlementById.get(settlement.reverses_settlement_id)?.settlement_kind === 'receipt'
          ? 'receipt'
          : settlementById.get(settlement.reverses_settlement_id)?.settlement_kind === 'payment'
            ? 'payment'
            : settlementById.get(settlement.reverses_settlement_id)?.settlement_kind === 'refund'
              ? 'refund'
              : undefined
        : undefined,
    })),
    reversesTransactionId: row.reverses_transaction_id ?? undefined,
    reversesType: row.reverses_transaction_id ? originalTypes.get(row.reverses_transaction_id) : undefined,
    replacedByTransactionId: row.replaced_by_transaction_id ?? undefined,
    counterpartyName: documents.get(row.id)?.counterparty_name ?? undefined,
    documentNumber: documents.get(row.id)?.document_number ?? undefined,
    items: items.get(row.id),
    notes: row.notes ?? undefined,
  }
}

function mapProduct(row: ProductRow, movements: InventoryMovementRow[], saleOptions: Array<{ id: string; quantity: number; sale_price: number; is_active: boolean }> = []): FinanceProduct {
  const stockQuantity = sumInventoryQuantities(movements.map((movement) => movement.quantity_delta))
  const averageCost = movements.length
    ? calculateMovingWeightedAverageCost(movements.map((movement) => ({
      quantityDelta: movement.quantity_delta,
      unitCost: movement.unit_cost,
      movementKind: movement.movement_kind,
    })))
    : row.default_purchase_cost
  return {
    id: row.id,
    name: row.name,
    sku: row.sku ?? undefined,
    kind: row.kind,
    description: row.description ?? undefined,
    unitName: row.unit_name,
    salePriceCents: toCents(row.default_sale_price),
    purchaseCostCents: toCents(row.default_purchase_cost),
    trackInventory: row.track_inventory,
    isActive: row.is_active,
    stockQuantity,
    averageCostCents: toCents(averageCost),
    saleOptions: saleOptions.filter((option) => option.is_active).map((option) => ({
      id: option.id,
      quantity: option.quantity,
      priceCents: toCents(option.sale_price),
    })),
  }
}

function mapEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    name: row.name,
    jobTitle: row.job_title ?? undefined,
    monthlySalaryCents: toCents(row.monthly_salary),
    hireDate: row.hire_date ?? undefined,
    paymentDay: row.payment_day,
    paymentFrequency: ('payment_frequency' in row ? row.payment_frequency : 'monthly') as Employee['paymentFrequency'],
    isActive: row.is_active,
    notes: row.notes ?? undefined,
  }
}

function commercialItemsJson(items: NonNullable<Transaction['items']>): Json {
  return items.map((item) => ({
    product_service_id: item.productId,
    description: item.description,
    quantity: item.quantity,
    unit_price: item.unitPriceCents / 100,
    discount_amount: item.discountCents / 100,
    tax_amount: item.taxCents / 100,
  }))
}

async function loadTransactionById(repository: FinanceRepository, organizationId: string, transactionId: string): Promise<Transaction> {
  const rows = await repository.listTransactions(organizationId, { basis: 'cash' })
  const row = rows.find((transaction) => transaction.id === transactionId)
  if (!row) throw new Error('A movimentação foi salva, mas não foi possível recarregá-la.')
  return row
}

async function getOrCreateCategory(
  client: Client,
  organizationId: string,
  name: string,
  type: TransactionType,
): Promise<string | null> {
  const trimmedName = name.trim()
  if (!trimmedName) return null

  const { data: existing, error: lookupError } = await client
    .from('financial_categories')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('name', trimmedName)
    .limit(1)
    .maybeSingle()
  if (lookupError) throw lookupError
  if (existing) return existing.id

  const direction = type === 'transfer'
    ? 'transfer'
    : type.startsWith('investment_')
      ? 'investment'
      : type === 'income' || type === 'sale' || type === 'capital_contribution'
        ? 'income'
        : 'expense'
  const { data, error } = await client
    .from('financial_categories')
    .insert({ organization_id: organizationId, name: trimmedName, direction })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

async function resolveCategoryId(
  client: Client,
  organizationId: string,
  categoryId: string | undefined,
  name: string,
  type: TransactionType,
  allowArchived: boolean,
): Promise<string | null> {
  if (!categoryId) return getOrCreateCategory(client, organizationId, name, type)
  const { data: category, error } = await client
    .from('financial_categories')
    .select('id,direction,is_active')
    .eq('organization_id', organizationId)
    .eq('id', categoryId)
    .maybeSingle()
  if (error) throw error
  if (!category) throw new Error('A categoria selecionada não existe mais.')
  if (!allowArchived && !category.is_active) throw new Error('A categoria selecionada está arquivada.')
  if (category.direction !== 'both' && category.direction !== categoryDirectionForTransaction(type)) {
    throw new Error('A categoria selecionada não corresponde ao tipo desta movimentação.')
  }
  return category.id
}

async function getOrCreateAccount(client: Client, organizationId: string, name: string): Promise<string | null> {
  const trimmedName = name.trim()
  if (!trimmedName) return null

  const { data: existing, error: lookupError } = await client
    .from('financial_accounts')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('name', trimmedName)
    .limit(1)
    .maybeSingle()
  if (lookupError) throw lookupError
  if (existing) return existing.id

  const { data, error } = await client
    .from('financial_accounts')
    .insert({ organization_id: organizationId, name: trimmedName, kind: 'checking' })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

export function createFinanceRepository(client: Client): FinanceRepository {
  return {
    async listTransactions(organizationId, filters) {
      const dateColumn = 'transaction_date'
      const transactions: TransactionRow[] = []
      const pageSize = 1000

      for (let offset = 0; ; offset += pageSize) {
        let query = client
          .from('financial_transactions')
          .select('*')
          .eq('organization_id', organizationId)
          .is('deleted_at', null)

        if (filters.start) query = query.gte(dateColumn, filters.start)
        if (filters.end) query = query.lte(dateColumn, filters.end)
        if (filters.type) query = query.eq('transaction_type', filters.type)
        if (filters.status) query = query.eq('status', filters.status)
        if (filters.categoryId) query = query.eq('category_id', filters.categoryId)
        if (filters.search) query = query.ilike('description', `%${filters.search}%`)

        const { data, error } = await query.order(dateColumn, { ascending: false }).range(offset, offset + pageSize - 1)
        if (error) throw error
        transactions.push(...data)
        if (data.length < pageSize) break
      }

      if (transactions.length === 0) return []

      const settlements: SettlementRow[] = []
      const transactionIds = transactions.map((transaction) => transaction.id)
      for (let start = 0; start < transactionIds.length; start += 500) {
        const batch = transactionIds.slice(start, start + 500)
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await client
            .from('transaction_settlements')
            .select('*')
            .eq('organization_id', organizationId)
            .in('transaction_id', batch)
            .range(offset, offset + pageSize - 1)
          if (error) throw error
          settlements.push(...data)
          if (data.length < pageSize) break
        }
      }

      const [{ data: categories, error: categoriesError }, { data: accounts, error: accountsError }] = await Promise.all([
        client.from('financial_categories').select('id,name').eq('organization_id', organizationId),
        client.from('financial_accounts').select('id,name').eq('organization_id', organizationId),
      ])
      if (categoriesError) throw categoriesError
      if (accountsError) throw accountsError

      const categoryNames = new Map(categories.map((category) => [category.id, category.name]))
      const accountNames = new Map(accounts.map((account) => [account.id, account.name]))
      const settlementsByTransaction = new Map<string, SettlementRow[]>()
      for (const settlement of settlements) {
        const current = settlementsByTransaction.get(settlement.transaction_id) ?? []
        current.push(settlement)
        settlementsByTransaction.set(settlement.transaction_id, current)
      }

      const documents: CommercialDocumentRow[] = []
      for (let start = 0; start < transactionIds.length; start += 500) {
        const batch = transactionIds.slice(start, start + 500)
        const { data, error } = await client
          .from('commercial_documents')
          .select('*')
          .eq('organization_id', organizationId)
          .in('transaction_id', batch)
        if (error) throw error
        documents.push(...data)
      }
      const documentByTransaction = new Map(documents.map((document) => [document.transaction_id, document]))

      const commercialItems: CommercialItemRow[] = []
      const documentIds = documents.map((document) => document.id)
      for (let start = 0; start < documentIds.length; start += 500) {
        const batch = documentIds.slice(start, start + 500)
        const { data, error } = await client
          .from('commercial_document_items')
          .select('*')
          .eq('organization_id', organizationId)
          .in('document_id', batch)
          .order('line_number', { ascending: true })
        if (error) throw error
        commercialItems.push(...data)
      }

      const productIds = [...new Set(commercialItems.map((item) => item.product_service_id).filter((id): id is string => Boolean(id)))]
      const productNames = new Map<string, string>()
      for (let start = 0; start < productIds.length; start += 500) {
        const batch = productIds.slice(start, start + 500)
        const { data, error } = await client
          .from('products_services')
          .select('id,name')
          .eq('organization_id', organizationId)
          .in('id', batch)
        if (error) throw error
        for (const product of data) productNames.set(product.id, product.name)
      }
      const transactionByDocument = new Map(documents.map((document) => [document.id, document.transaction_id]))
      const itemsByTransaction = new Map<string, NonNullable<Transaction['items']>>()
      for (const item of commercialItems) {
        const transactionId = transactionByDocument.get(item.document_id)
        if (!transactionId) continue
        const current = itemsByTransaction.get(transactionId) ?? []
        current.push({
          id: item.id,
          productId: item.product_service_id ?? '',
          description: item.description || (item.product_service_id ? productNames.get(item.product_service_id) : undefined) || 'Item comercial',
          quantity: item.quantity,
          unitPriceCents: toCents(item.unit_price),
          discountCents: toCents(item.discount_amount),
          taxCents: toCents(item.tax_amount),
          unitCostCents: toCents(item.unit_cost_snapshot),
          lineTotalCents: toCents(item.line_total),
        })
        itemsByTransaction.set(transactionId, current)
      }

      const originalIds = [...new Set(transactions.map((transaction) => transaction.reverses_transaction_id).filter((id): id is string => Boolean(id)))]
      const originalTypes = new Map<string, TransactionType>()
      for (let start = 0; start < originalIds.length; start += 500) {
        const batch = originalIds.slice(start, start + 500)
        const { data, error } = await client
          .from('financial_transactions')
          .select('id,transaction_type')
          .eq('organization_id', organizationId)
          .in('id', batch)
        if (error) throw error
        for (const original of data) originalTypes.set(original.id, original.transaction_type)
      }

      return transactions.map((row) => mapTransaction(
        row,
        settlementsByTransaction.get(row.id) ?? [],
        categoryNames,
        accountNames,
        originalTypes,
        documentByTransaction,
        itemsByTransaction,
      ))
    },

    async deleteTransaction(organizationId, transactionId) {
      const { error } = await client.rpc('delete_financial_transaction', {
        target_organization_id: organizationId,
        target_transaction_id: transactionId,
      })
      if (error?.code === 'PGRST202') {
        throw new Error('A exclusão ainda não está habilitada neste banco. Aplique a migration 017 e recarregue o aplicativo.')
      }
      if (error) throw error
    },

    async listCategories(organizationId) {
      const { data, error } = await client
        .from('financial_categories')
        .select('id,name,direction,is_active')
        .eq('organization_id', organizationId)
        .order('name')
      if (error) throw error
      return data.map((category) => ({
        id: category.id,
        name: category.name,
        direction: category.direction,
        isActive: category.is_active,
      }))
    },

    async saveCategory(organizationId, input) {
      const trimmedName = input.name.trim()
      let duplicateQuery = client
        .from('financial_categories')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('name', trimmedName)
        .is('parent_id', null)
      if (input.id) duplicateQuery = duplicateQuery.neq('id', input.id)
      const { data: duplicate, error: duplicateError } = await duplicateQuery.limit(1).maybeSingle()
      if (duplicateError) throw duplicateError
      if (duplicate) throw new Error('Já existe uma categoria com esse nome.')
      const values = {
        organization_id: organizationId,
        name: trimmedName,
        direction: input.direction,
        is_active: input.isActive,
      }
      const query = input.id
        ? client.from('financial_categories').update(values).eq('organization_id', organizationId).eq('id', input.id)
        : client.from('financial_categories').insert(values)
      const { data, error } = await query.select('id,name,direction,is_active').single()
      if (error) throw error
      return {
        id: data.id,
        name: data.name,
        direction: data.direction,
        isActive: data.is_active,
      }
    },

    async listAccounts(organizationId) {
      const { data, error } = await client
        .from('financial_accounts')
        .select('id,name,kind,is_active')
        .eq('organization_id', organizationId)
        .order('name')
      if (error) throw error
      return data.map((account) => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        isActive: account.is_active,
      }))
    },

    async saveAccount(organizationId, input) {
      const values = {
        organization_id: organizationId,
        name: input.name.trim(),
        kind: input.kind,
        is_active: input.isActive,
      }
      const query = input.id
        ? client.from('financial_accounts').update(values).eq('organization_id', organizationId).eq('id', input.id)
        : client.from('financial_accounts').insert(values)
      const { data, error } = await query.select('id,name,kind,is_active').single()
      if (error) throw error
      return {
        id: data.id,
        name: data.name,
        kind: data.kind,
        isActive: data.is_active,
      }
    },

    async createTransaction(organizationId, input) {
      if (input.type === 'sale' || input.type === 'purchase') {
        if (!input.items?.length) throw new Error('Inclua pelo menos um item do catálogo na operação comercial.')
        const [categoryId, accountId] = await Promise.all([
          resolveCategoryId(client, organizationId, input.categoryId, input.category, input.type, false),
          getOrCreateAccount(client, organizationId, input.account),
        ])
        const { data: transactionId, error } = await client.rpc('create_commercial_transaction_with_fee', {
          target_organization_id: organizationId,
          target_transaction_type: input.type,
          target_description: input.description.trim(),
          target_transaction_date: input.date,
          target_competence_date: input.competenceDate,
          target_due_date: input.dueDate ?? null,
          target_category_id: categoryId,
          target_account_id: accountId,
          target_counterparty_name: input.counterpartyName?.trim() || null,
          target_document_number: input.documentNumber?.trim() || null,
          target_notes: input.notes?.trim() || null,
          target_items: commercialItemsJson(input.items),
          target_fee_amount: input.feeCents / 100,
        })
        if (error) throw error
        if (input.recurrenceFrequency) {
          const { error: recurrenceError } = await client.from('recurring_transactions').insert({
            organization_id: organizationId,
            template_transaction_id: transactionId,
            frequency: input.recurrenceFrequency,
            interval_count: 1,
            starts_on: input.date,
            next_occurrence_on: input.date,
            is_active: true,
          })
          if (recurrenceError) throw recurrenceError
        }
        return loadTransactionById(createFinanceRepository(client), organizationId, transactionId)
      }

      const [categoryId, accountIds] = await Promise.all([
        resolveCategoryId(client, organizationId, input.categoryId, input.category, input.type, false),
        (async () => {
          const names = [input.account, input.sourceAccount ?? '', input.destinationAccount ?? '']
          const ids = new Map<string, string>()
          for (const name of names) {
            const normalizedName = name.trim()
            if (normalizedName && !ids.has(normalizedName)) {
              const id = await getOrCreateAccount(client, organizationId, normalizedName)
              if (id) ids.set(normalizedName, id)
            }
          }
          return ids
        })(),
      ])
      const accountId = accountIds.get(input.account.trim()) ?? null
      const sourceAccountId = accountIds.get(input.sourceAccount?.trim() ?? '') ?? null
      const destinationAccountId = accountIds.get(input.destinationAccount?.trim() ?? '') ?? null

      if (input.type === 'transfer' && (!sourceAccountId || !destinationAccountId || sourceAccountId === destinationAccountId)) {
        throw new Error('Uma transferência precisa de duas contas financeiras diferentes.')
      }
      if ((input.type === 'investment_application' || input.type === 'investment_contribution') && !sourceAccountId) {
        throw new Error('Informe a conta de origem para esta aplicação.')
      }
      if ((input.type === 'investment_redemption' || input.type === 'investment_income' || input.type === 'capital_contribution') && !destinationAccountId) {
        throw new Error('Informe a conta de destino para esta operação.')
      }

      const { data, error } = await client
        .from('financial_transactions')
        .insert({
          organization_id: organizationId,
          transaction_type: input.type,
          status: input.status,
          description: input.description.trim(),
          category_id: categoryId,
          account_id: accountId,
          source_account_id: sourceAccountId,
          destination_account_id: destinationAccountId,
          transaction_date: input.date,
          competence_date: input.competenceDate,
          due_date: input.dueDate ?? null,
          gross_amount: input.grossAmountCents / 100,
          discount_amount: input.discountCents / 100,
          tax_amount: input.taxCents / 100,
          fee_amount: input.feeCents / 100,
          total_amount: input.amountCents / 100,
          cost_amount: input.costCents / 100,
          notes: input.notes ?? null,
        })
        .select('*')
        .single()
      if (error) throw error
      if (input.recurrenceFrequency) {
        const { error: recurrenceError } = await client.from('recurring_transactions').insert({
          organization_id: organizationId,
          template_transaction_id: data.id,
          frequency: input.recurrenceFrequency,
          interval_count: 1,
          starts_on: input.date,
          next_occurrence_on: input.date,
          is_active: true,
        })
        if (recurrenceError) throw recurrenceError
      }

      const categoryNames = new Map<string, string>()
      const accountNames = new Map<string, string>()
      if (categoryId) categoryNames.set(categoryId, input.category)
      if (accountId) accountNames.set(accountId, input.account)
      if (sourceAccountId) accountNames.set(sourceAccountId, input.sourceAccount ?? '')
      if (destinationAccountId) accountNames.set(destinationAccountId, input.destinationAccount ?? '')
      return mapTransaction(data, [], categoryNames, accountNames, new Map(), new Map(), new Map())
    },

    async updateTransaction(organizationId, transactionId, input) {
      const { data: existing, error: existingError } = await client
        .from('financial_transactions')
        .select('id,transaction_type,status')
        .eq('organization_id', organizationId)
        .eq('id', transactionId)
        .is('deleted_at', null)
        .single()
      if (existingError) throw existingError
      if (existing.status === 'cancelled' || existing.status === 'reversed') {
        throw new Error('Movimentações canceladas ou estornadas não podem ser editadas.')
      }
      if (existing.transaction_type !== input.type) {
        throw new Error('O tipo de uma movimentação existente não pode ser alterado.')
      }

      const { data: settlementRows, error: settlementsError } = await client
        .from('transaction_settlements')
        .select('*')
        .eq('organization_id', organizationId)
        .eq('transaction_id', transactionId)
      if (settlementsError) throw settlementsError
      const originalById = new Map(settlementRows.map((settlement) => [settlement.id, settlement]))
      const mappedSettlements = settlementRows.map((settlement) => {
        const original = settlement.reverses_settlement_id
          ? originalById.get(settlement.reverses_settlement_id)
          : undefined
        const reversesKind: Settlement['reversesKind'] = original?.settlement_kind === 'receipt' || original?.settlement_kind === 'payment'
          ? original.settlement_kind
          : original?.settlement_kind === 'refund' ? 'refund' : undefined
        return {
          kind: settlement.settlement_kind,
          amountCents: toCents(settlement.amount),
          date: settlement.settled_at.slice(0, 10),
          accountId: settlement.account_id,
          reversesKind,
        }
      })
      if (getSettledAmountCents({ type: existing.transaction_type, settlements: mappedSettlements }) > 0) {
        throw new Error('Estorne as liquidações antes de editar esta movimentação.')
      }

      const { data: document, error: documentError } = await client
        .from('commercial_documents')
        .select('id')
        .eq('organization_id', organizationId)
        .eq('transaction_id', transactionId)
        .maybeSingle()
      if (documentError) throw documentError
      const [categoryId, accountId] = await Promise.all([
        resolveCategoryId(client, organizationId, input.categoryId, input.category, input.type, true),
        getOrCreateAccount(client, organizationId, input.account),
      ])

      if (document) {
        if (existing.transaction_type !== 'sale' && existing.transaction_type !== 'purchase') {
          throw new Error('O documento comercial está associado a um tipo de movimentação inválido.')
        }
        if (!input.items?.length) throw new Error('A operação comercial precisa manter ao menos um item.')
        const { data: replacementId, error } = await client.rpc('replace_pending_commercial_transaction_with_fee', {
          target_organization_id: organizationId,
          target_transaction_id: transactionId,
          target_transaction_type: existing.transaction_type,
          target_description: input.description.trim(),
          target_transaction_date: input.date,
          target_competence_date: input.competenceDate,
          target_due_date: input.dueDate ?? null,
          target_category_id: categoryId,
          target_account_id: accountId,
          target_counterparty_name: input.counterpartyName?.trim() || null,
          target_document_number: input.documentNumber?.trim() || null,
          target_notes: input.notes?.trim() || null,
          target_items: commercialItemsJson(input.items),
          target_fee_amount: input.feeCents / 100,
        })
        if (error) throw error
        return loadTransactionById(createFinanceRepository(client), organizationId, replacementId)
      }

      const { error: updateError } = await client
        .from('financial_transactions')
        .update({
          description: input.description.trim(),
          category_id: categoryId,
          account_id: accountId,
          transaction_date: input.date,
          competence_date: input.competenceDate,
          due_date: input.dueDate ?? null,
          gross_amount: input.grossAmountCents / 100,
          discount_amount: input.discountCents / 100,
          tax_amount: input.taxCents / 100,
          fee_amount: input.feeCents / 100,
          total_amount: input.amountCents / 100,
          notes: input.notes?.trim() || null,
        })
        .eq('organization_id', organizationId)
        .eq('id', transactionId)
      if (updateError) throw updateError
      return loadTransactionById(createFinanceRepository(client), organizationId, transactionId)
    },

    async settleTransaction(organizationId, transactionId) {
      const { data: transaction, error: transactionError } = await client
        .from('financial_transactions')
        .select('id,transaction_type,status,total_amount,account_id,source_account_id,destination_account_id')
        .eq('organization_id', organizationId)
        .eq('id', transactionId)
        .is('deleted_at', null)
        .single()
      if (transactionError) throw transactionError

      const { data: existingSettlements, error: settlementsError } = await client
        .from('transaction_settlements')
        .select('id,settlement_kind,amount,account_id,settled_at,reverses_settlement_id')
        .eq('organization_id', organizationId)
        .eq('transaction_id', transactionId)
      if (settlementsError) throw settlementsError

      const originalById = new Map(existingSettlements.map((settlement) => [settlement.id, settlement]))
      const settledCents = getSettledAmountCents({
        type: transaction.transaction_type,
        settlements: existingSettlements.map((settlement) => {
          const original = settlement.reverses_settlement_id ? originalById.get(settlement.reverses_settlement_id) : undefined
          return {
            kind: settlement.settlement_kind,
            amountCents: toCents(settlement.amount),
            date: settlement.settled_at.slice(0, 10),
            accountId: settlement.account_id,
            reversesKind: original?.settlement_kind === 'receipt' || original?.settlement_kind === 'payment'
              ? original.settlement_kind
              : original?.settlement_kind === 'refund' ? 'refund' : undefined,
          }
        }),
      })
      const transfer = transaction.transaction_type === 'transfer'
      const totalCents = toCents(transaction.total_amount)
      const remainingCents = Math.max(0, totalCents - settledCents)
      if (!transfer && remainingCents === 0) return

      const application = transaction.transaction_type === 'investment_application' || transaction.transaction_type === 'investment_contribution'
      const receipt = ['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution'].includes(transaction.transaction_type)
      const accountId = application
        ? transaction.source_account_id
        : receipt
          ? transaction.destination_account_id ?? transaction.account_id
          : transaction.account_id ?? transaction.destination_account_id

      if (!transfer && !accountId) {
        throw new Error('Associe uma conta financeira ao lançamento antes de liquidá-lo.')
      }

      const addSettlement = async (kind: 'receipt' | 'payment', targetAccountId: string, amountCents: number) => {
        const { error } = await client.from('transaction_settlements').insert({
          organization_id: organizationId,
          transaction_id: transactionId,
          account_id: targetAccountId,
          settlement_kind: kind,
          amount: amountCents / 100,
          settled_at: new Date().toISOString(),
        })
        if (error) throw error
      }

      if (transfer) {
        if (!transaction.source_account_id || !transaction.destination_account_id) {
          throw new Error('A transferência não possui contas de origem e destino válidas.')
        }
        const netLegAmount = (kind: 'receipt' | 'payment') => existingSettlements
          .filter((settlement) => settlement.settlement_kind === kind)
          .reduce((sum, settlement) => {
            const reversed = existingSettlements
              .filter((candidate) => candidate.settlement_kind === 'reversal' && candidate.reverses_settlement_id === settlement.id)
              .reduce((total, candidate) => total + toCents(candidate.amount), 0)
            return sum + toCents(settlement.amount) - reversed
          }, 0)
        const paidCents = netLegAmount('payment')
        const receivedCents = netLegAmount('receipt')
        const paymentRemaining = Math.max(0, totalCents - paidCents)
        const receiptRemaining = Math.max(0, totalCents - receivedCents)
        if (paymentRemaining > 0) await addSettlement('payment', transaction.source_account_id, paymentRemaining)
        if (receiptRemaining > 0) await addSettlement('receipt', transaction.destination_account_id, receiptRemaining)
      } else {
        if (!accountId) throw new Error('Associe uma conta financeira ao lançamento antes de liquidá-lo.')
        await addSettlement(receipt ? 'receipt' : 'payment', accountId, remainingCents)
      }
    },

    async reverseSettlements(organizationId, transactionId) {
      const { error } = await client.rpc('reverse_transaction_settlements', {
        target_organization_id: organizationId,
        target_transaction_id: transactionId,
      })
      if (error) throw error
    },

    async listProducts(organizationId) {
      const productRows: ProductRow[] = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await client
          .from('products_services')
          .select('*')
          .eq('organization_id', organizationId)
          .order('name')
          .range(offset, offset + 999)
        if (error) throw error
        productRows.push(...data)
        if (data.length < 1000) break
      }

      const movementsByProduct = new Map<string, InventoryMovementRow[]>()
      const saleOptionsByProduct = new Map<string, Array<{ id: string; quantity: number; sale_price: number; is_active: boolean }>>()
      const productIds = productRows.map((product) => product.id)
      for (let start = 0; start < productIds.length; start += 500) {
        const batch = productIds.slice(start, start + 500)
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await client
            .from('inventory_movements')
            .select('*')
            .eq('organization_id', organizationId)
            .in('product_service_id', batch)
            .order('occurred_at', { ascending: true })
            .order('movement_sequence', { ascending: true })
            .range(offset, offset + 999)
          if (error) throw error
          for (const movement of data) {
            const movements = movementsByProduct.get(movement.product_service_id) ?? []
            movements.push(movement)
            movementsByProduct.set(movement.product_service_id, movements)
          }
          if (data.length < 1000) break
        }
        const { data: saleOptions, error: saleOptionsError } = await client
          .from('product_sale_options')
          .select('id,product_service_id,quantity,sale_price,is_active')
          .eq('organization_id', organizationId)
          .in('product_service_id', batch)
          .order('quantity', { ascending: true })
        if (saleOptionsError?.code !== 'PGRST205' && saleOptionsError) throw saleOptionsError
        for (const option of saleOptions ?? []) {
          const current = saleOptionsByProduct.get(option.product_service_id) ?? []
          current.push(option)
          saleOptionsByProduct.set(option.product_service_id, current)
        }
      }
      return productRows.map((product) => mapProduct(
        product,
        movementsByProduct.get(product.id) ?? [],
        saleOptionsByProduct.get(product.id) ?? [],
      ))
    },

    async saveProduct(organizationId, input) {
      if (input.id) {
        const { data: current, error: currentError } = await client
          .from('products_services')
          .select('track_inventory,unit_name')
          .eq('organization_id', organizationId)
          .eq('id', input.id)
          .single()
        if (currentError) throw currentError
        const unitChanged = current.unit_name !== input.unitName
        if (current.track_inventory !== input.trackInventory || unitChanged) {
          const { count, error: movementError } = await client
            .from('inventory_movements')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('product_service_id', input.id)
          if (movementError) throw movementError
          if (count && current.track_inventory !== input.trackInventory) {
            throw new Error('O controle de estoque não pode ser alterado depois que há movimentações registradas.')
          }
          if (count && unitChanged) {
            throw new Error('A unidade do produto não pode ser alterada depois que há movimentações de estoque.')
          }
        }
      }
      const values = {
        organization_id: organizationId,
        name: input.name.trim(),
        sku: input.sku?.trim() || null,
        kind: input.kind,
        description: input.description?.trim() || null,
        unit_name: input.unitName.trim() || 'un',
        default_sale_price: input.salePriceCents / 100,
        default_purchase_cost: input.purchaseCostCents / 100,
        track_inventory: input.trackInventory,
        is_active: input.isActive,
      }
      const query = input.id
        ? client.from('products_services').update(values).eq('organization_id', organizationId).eq('id', input.id)
        : client.from('products_services').insert(values)
      const { data, error } = await query.select('*').single()
      if (error) throw error
      if (input.trackInventory && input.stockQuantity !== undefined) {
        const desiredStock = Math.round(input.stockQuantity * 10000) / 10000
        if (!Number.isFinite(desiredStock) || desiredStock < 0) {
          throw new Error('A quantidade em estoque não pode ser negativa.')
        }
        const adjustmentDate = input.stockAdjustmentDate ?? new Date().toLocaleDateString('en-CA')
        const [year, month, day] = adjustmentDate.split('-').map(Number)
        const today = new Date()
        const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
        const dateValue = new Date(year, month - 1, day)
        const normalizedDate = `${dateValue.getFullYear()}-${String(dateValue.getMonth() + 1).padStart(2, '0')}-${String(dateValue.getDate()).padStart(2, '0')}`
        if (!year || !month || !day || Number.isNaN(dateValue.getTime())
          || normalizedDate !== adjustmentDate || adjustmentDate > todayValue) {
          throw new Error('Informe uma data de ajuste válida, até hoje.')
        }
        const occurredAt = adjustmentDate === todayValue
          ? new Date().toISOString()
          : new Date(year, month - 1, day, 23, 59, 59, 999).toISOString()
        const { error: adjustmentError } = await client.rpc('set_product_stock_at_date', {
          target_organization_id: organizationId,
          target_product_service_id: data.id,
          target_stock_quantity: desiredStock,
          target_occurred_at: occurredAt,
          target_use_current_time: adjustmentDate === todayValue,
        })
        if (adjustmentError) throw adjustmentError
      }
      if (input.saleOptions !== undefined) {
        const normalizedOptions = input.saleOptions.map((option) => ({
          quantity: option.quantity,
          priceCents: option.priceCents,
        })).filter((option) => Number.isFinite(option.quantity) && option.quantity > 0 && Number.isSafeInteger(option.priceCents) && option.priceCents >= 0)
        const seen = new Set<string>()
        for (const option of normalizedOptions) {
          const key = String(option.quantity)
          if (seen.has(key)) throw new Error('Não repita a mesma quantidade nas opções de preço.')
          seen.add(key)
        }
        if (normalizedOptions.length > 20) throw new Error('Cadastre até 20 opções de quantidade e preço por produto.')
        const { error: replaceError } = await client
          .from('product_sale_options')
          .delete()
          .eq('organization_id', organizationId)
          .eq('product_service_id', data.id)
        if (replaceError) throw replaceError
        if (normalizedOptions.length) {
          const { error: insertError } = await client
            .from('product_sale_options')
            .insert(normalizedOptions.map((option) => ({
              organization_id: organizationId,
              product_service_id: data.id,
              quantity: option.quantity,
              sale_price: option.priceCents / 100,
              is_active: true,
            })))
          if (insertError) throw insertError
        }
      }
      const currentProducts = await createFinanceRepository(client).listProducts(organizationId)
      return currentProducts.find((product) => product.id === data.id) ?? mapProduct(data, [])
    },

    async listEmployees(organizationId) {
      const { data, error } = await client
        .from('employees')
        .select('*')
        .eq('organization_id', organizationId)
        .order('name')
      if (error) throw error
      return data.map(mapEmployee)
    },

    async saveEmployee(organizationId, input) {
      const values = {
        organization_id: organizationId,
        name: input.name.trim(),
        job_title: input.jobTitle?.trim() || null,
        monthly_salary: input.monthlySalaryCents / 100,
        hire_date: input.hireDate || null,
        payment_day: input.paymentDay,
        payment_frequency: input.paymentFrequency,
        is_active: input.isActive,
        notes: input.notes?.trim() || null,
      }
      const query = input.id
        ? client.from('employees').update(values).eq('organization_id', organizationId).eq('id', input.id)
        : client.from('employees').insert(values)
      const { data, error } = await query.select('*').single()
      if (error) throw error
      return mapEmployee(data)
    },

    async listPayrollRecords(organizationId) {
      const [{ data: records, error: recordsError }, employees] = await Promise.all([
        client.from('employee_payroll_records').select('*').eq('organization_id', organizationId).is('deleted_at', null).order('period_start', { ascending: false }),
        this.listEmployees(organizationId),
      ])
      if (recordsError) throw recordsError
      const transactionIds = records.map((record) => record.financial_transaction_id)
      const transactionDates = new Map<string, string>()
      if (transactionIds.length) {
        const { data: transactions, error: transactionsError } = await client
          .from('financial_transactions')
          .select('id,transaction_date')
          .eq('organization_id', organizationId)
          .in('id', transactionIds)
        if (transactionsError) throw transactionsError
        for (const transaction of transactions) transactionDates.set(transaction.id, transaction.transaction_date)
      }
      const employeeNames = new Map(employees.map((employee) => [employee.id, employee.name]))
      return records.map((record) => ({
        id: record.id,
        employeeId: record.employee_id,
        employeeName: employeeNames.get(record.employee_id) ?? 'Funcionário',
        transactionId: record.financial_transaction_id,
        periodStart: record.period_start,
        paymentDate: transactionDates.get(record.financial_transaction_id) ?? record.period_start,
        baseAmountCents: toCents(record.base_amount),
        additionsCents: toCents(record.additions),
        deductionsCents: toCents(record.deductions),
        netAmountCents: toCents(record.net_amount),
      }))
    },

    async createSalaryPayment(organizationId, employeeId, period, additionsCents, deductionsCents, accountName, paymentDate) {
      const accountId = await getOrCreateAccount(client, organizationId, accountName)
      const { error } = await client.rpc('create_employee_payroll_transaction', {
        target_organization_id: organizationId,
        target_employee_id: employeeId,
        target_period: `${period}-01`,
        target_additions: additionsCents / 100,
        target_deductions: deductionsCents / 100,
        target_account_id: accountId,
        target_payment_date: paymentDate ?? null,
      })
      if (error) throw error
    },
  }
}
