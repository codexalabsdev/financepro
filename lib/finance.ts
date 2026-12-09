export type TransactionType =
  | 'income'
  | 'expense'
  | 'purchase'
  | 'sale'
  | 'operating_cost'
  | 'tax'
  | 'investment_application'
  | 'investment_contribution'
  | 'capital_contribution'
  | 'investment_redemption'
  | 'investment_income'
  | 'transfer'
  | 'adjustment'
  | 'refund'
  | 'reversal'

export type TransactionStatus = 'pending' | 'partially_settled' | 'settled' | 'overdue' | 'cancelled' | 'reversed'
export type AccountingBasis = 'cash' | 'accrual'
export type SettlementKind = 'receipt' | 'payment' | 'refund' | 'reversal'

export type Settlement = {
  kind: SettlementKind
  amountCents: number
  date: string
  accountId?: string
  reversesKind?: SettlementKind
}

export type CommercialItem = {
  id?: string
  productId: string
  description: string
  quantity: number
  unitPriceCents: number
  discountCents: number
  taxCents: number
  unitCostCents: number
  lineTotalCents: number
}

export function calculateCommercialTotals(
  items: Array<Pick<CommercialItem, 'quantity' | 'unitPriceCents' | 'discountCents' | 'taxCents'>>,
  feeCents = 0,
): {
  grossAmountCents: number
  discountCents: number
  taxCents: number
  totalAmountCents: number
} {
  if (items.length === 0) throw new Error('Inclua pelo menos um item na operação.')
  if (!Number.isSafeInteger(feeCents) || feeCents < 0) throw new Error('A taxa adicional deve ser um valor não negativo.')
  return items.reduce((totals, item) => {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isSafeInteger(item.unitPriceCents)
      || item.unitPriceCents < 0 || !Number.isSafeInteger(item.discountCents) || item.discountCents < 0
      || !Number.isSafeInteger(item.taxCents) || item.taxCents < 0) {
      throw new Error('Confira quantidade, preço, desconto e imposto de cada item.')
    }
    const gross = Math.round(item.quantity * item.unitPriceCents)
    if (item.discountCents > gross) throw new Error('O desconto não pode superar o valor bruto do item.')
    return {
      grossAmountCents: totals.grossAmountCents + gross,
      discountCents: totals.discountCents + item.discountCents,
      taxCents: totals.taxCents + item.taxCents,
      totalAmountCents: totals.totalAmountCents + gross - item.discountCents + item.taxCents,
    }
  }, { grossAmountCents: 0, discountCents: 0, taxCents: 0, totalAmountCents: feeCents })
}

export type FinanceProductSaleOption = {
  id?: string
  quantity: number
  priceCents: number
}

export type FinanceProduct = {
  id: string
  name: string
  sku?: string
  kind: 'product' | 'service'
  description?: string
  unitName: string
  salePriceCents: number
  purchaseCostCents: number
  trackInventory: boolean
  isActive: boolean
  stockQuantity: number
  averageCostCents: number
  saleOptions: FinanceProductSaleOption[]
}

export type Employee = {
  id: string
  name: string
  jobTitle?: string
  monthlySalaryCents: number
  hireDate?: string
  paymentDay: number | null
  paymentFrequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
  isActive: boolean
  notes?: string
}

export type PayrollRecord = {
  id: string
  employeeId: string
  employeeName: string
  transactionId: string
  periodStart: string
  paymentDate: string
  baseAmountCents: number
  additionsCents: number
  deductionsCents: number
  netAmountCents: number
}

export type Transaction = {
  id: string
  description: string
  category: string
  categoryId?: string
  account: string
  accountId?: string
  sourceAccount?: string
  sourceAccountId?: string
  destinationAccount?: string
  destinationAccountId?: string
  type: TransactionType
  status: TransactionStatus
  amountCents: number
  grossAmountCents: number
  discountCents: number
  taxCents: number
  feeCents: number
  costCents: number
  date: string
  competenceDate: string
  outstandingAmountCents?: number
  dueDate?: string
  settlements: Settlement[]
  reversesTransactionId?: string
  reversesType?: TransactionType
  replacedByTransactionId?: string
  counterpartyName?: string
  documentNumber?: string
  items?: CommercialItem[]
  notes?: string
  recurrenceFrequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
}

export function calculateMovingWeightedAverageCost(
  movements: Array<{ quantityDelta: number; unitCost: number; movementKind?: string }>,
): number {
  let quantityOnHand = 0
  let inventoryValue = 0

  for (const movement of movements) {
    if (movement.quantityDelta > 0) {
      quantityOnHand += movement.quantityDelta
      inventoryValue += movement.quantityDelta * movement.unitCost
      continue
    }

    const remainingQuantity = quantityOnHand + movement.quantityDelta
    if (remainingQuantity < -0.0000001) {
      throw new Error('O histórico de estoque contém saldo negativo.')
    }
    if (movement.movementKind === 'reversal') {
      inventoryValue = Math.max(0, inventoryValue + movement.quantityDelta * movement.unitCost)
      quantityOnHand = remainingQuantity
    } else if (remainingQuantity <= 0) {
      quantityOnHand = 0
      inventoryValue = 0
    } else if (quantityOnHand > 0) {
      inventoryValue *= remainingQuantity / quantityOnHand
      quantityOnHand = remainingQuantity
    }
  }

  return quantityOnHand > 0 ? Math.round((inventoryValue / quantityOnHand) * 10000) / 10000 : 0
}

export function sumInventoryQuantities(quantityDeltas: number[]): number {
  const scaledTotal = quantityDeltas.reduce((total, quantityDelta) => {
    if (!Number.isFinite(quantityDelta)) throw new Error('O histórico de estoque contém uma quantidade inválida.')
    const scaledDelta = Math.round(quantityDelta * 10000)
    const nextTotal = total + scaledDelta
    if (!Number.isSafeInteger(scaledDelta) || !Number.isSafeInteger(nextTotal)) {
      throw new Error('O saldo de estoque excede a precisão suportada.')
    }
    return nextTotal
  }, 0)
  return scaledTotal / 10000
}

export type FinancialSummary = {
  grossRevenueCents: number
  netRevenueCents: number
  costOfSalesCents: number
  operatingCostsCents: number
  expensesCents: number
  grossProfitCents: number
  operatingResultCents: number
  netProfitCents: number
  cashInCents: number
  cashOutCents: number
  netCashFlowCents: number
  pendingReceivablesCents: number
  pendingPayablesCents: number
  investmentApplicationsCents: number
  investmentIncomeCents: number
  capitalContributionsCents: number
  investmentRedemptionsCents: number
  transfersCents: number
  marginPercent: number
  uncostedSalesCount: number
}

const REVENUE_TYPES = new Set<TransactionType>(['income', 'sale'])
const OPERATING_EXPENSE_TYPES = new Set<TransactionType>(['expense', 'operating_cost', 'tax'])
const PENDING_STATUSES = new Set<TransactionStatus>(['pending', 'partially_settled', 'overdue'])

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  income: 'Entrada',
  expense: 'Despesa',
  purchase: 'Compra',
  sale: 'Venda',
  operating_cost: 'Custo operacional',
  tax: 'Imposto',
  investment_application: 'Aplicação',
  investment_contribution: 'Aporte no investimento',
  capital_contribution: 'Aporte de capital',
  investment_redemption: 'Resgate',
  investment_income: 'Rendimento',
  transfer: 'Transferência',
  adjustment: 'Ajuste',
  refund: 'Estorno',
  reversal: 'Reversão',
}

export const TRANSACTION_STATUS_LABELS: Record<TransactionStatus, string> = {
  pending: 'Pendente',
  partially_settled: 'Parcial',
  settled: 'Liquidado',
  overdue: 'Atrasado',
  cancelled: 'Cancelado',
  reversed: 'Estornado',
}

export function categoryDirectionForTransaction(type: TransactionType): 'income' | 'expense' | 'investment' | 'transfer' {
  if (type === 'transfer') return 'transfer'
  if (type.startsWith('investment_')) return 'investment'
  if (type === 'income' || type === 'sale' || type === 'capital_contribution') return 'income'
  return 'expense'
}

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 2,
  }).format(cents / 100)
}

export function parseMoneyToCents(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '')
  if (!/^(?:\d+)(?:[,.]\d{1,2})?$/.test(normalized)) return null
  const [whole, fraction = ''] = normalized.replace(',', '.').split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

export function calculateNetRevenueCents(transaction: Pick<Transaction, 'grossAmountCents' | 'discountCents' | 'taxCents' | 'feeCents'>): number {
  return Math.max(0, transaction.grossAmountCents - transaction.discountCents - transaction.taxCents - transaction.feeCents)
}

export function getSettledAmountCents(transaction: Pick<Transaction, 'type' | 'settlements'>): number {
  return (transaction.settlements ?? []).reduce((total, settlement) => {
    if (settlement.kind === 'refund' || (transaction.type === 'transfer' && settlement.kind === 'receipt')) return total
    if (settlement.kind === 'reversal') return settlement.reversesKind === 'receipt' || settlement.reversesKind === 'payment'
      ? total - settlement.amountCents
      : total
    return total + settlement.amountCents
  }, 0)
}

export function getOutstandingAmountCents(transaction: Pick<Transaction, 'type' | 'amountCents' | 'settlements'>): number {
  return Math.max(0, transaction.amountCents - getSettledAmountCents(transaction))
}

export function isRevenueType(type: TransactionType): boolean {
  return REVENUE_TYPES.has(type)
}

export function isOperatingExpenseType(type: TransactionType): boolean {
  return OPERATING_EXPENSE_TYPES.has(type)
}

function isEligible(transaction: Transaction, basis: AccountingBasis): boolean {
  if (transaction.status === 'cancelled' || transaction.status === 'reversed') return false
  return basis === 'accrual' || getSettledAmountCents(transaction) > 0
}

function effectiveSettlement(transaction: Transaction): number {
  return getSettledAmountCents(transaction)
}

export function summarizeTransactions(transactions: Transaction[], basis: AccountingBasis = 'cash'): FinancialSummary {
  const summary: FinancialSummary = {
    grossRevenueCents: 0,
    netRevenueCents: 0,
    costOfSalesCents: 0,
    operatingCostsCents: 0,
    expensesCents: 0,
    grossProfitCents: 0,
    operatingResultCents: 0,
    netProfitCents: 0,
    cashInCents: 0,
    cashOutCents: 0,
    netCashFlowCents: 0,
    pendingReceivablesCents: 0,
    pendingPayablesCents: 0,
    investmentApplicationsCents: 0,
    investmentIncomeCents: 0,
    capitalContributionsCents: 0,
    investmentRedemptionsCents: 0,
    transfersCents: 0,
    marginPercent: 0,
    uncostedSalesCount: 0,
  }

  for (const transaction of transactions) {
    if (transaction.status === 'cancelled' || transaction.status === 'reversed') continue
    const settled = Math.max(0, effectiveSettlement(transaction))
    const outstanding = transaction.outstandingAmountCents ?? getOutstandingAmountCents(transaction)

    if (PENDING_STATUSES.has(transaction.status)) {
      if (REVENUE_TYPES.has(transaction.type)) summary.pendingReceivablesCents += outstanding
      if (OPERATING_EXPENSE_TYPES.has(transaction.type) || transaction.type === 'purchase') summary.pendingPayablesCents += outstanding
    }

    if (transaction.type === 'transfer') {
      if (settled > 0) summary.transfersCents += settled
      continue
    }

    if (transaction.type === 'capital_contribution') {
      if (basis === 'accrual' || settled > 0) summary.capitalContributionsCents += basis === 'cash' ? settled : transaction.amountCents
      if (settled > 0) summary.cashInCents += settled
      continue
    }
    if (transaction.type === 'investment_application' || transaction.type === 'investment_contribution') {
      if (basis === 'accrual' || settled > 0) summary.investmentApplicationsCents += basis === 'cash' ? settled : transaction.amountCents
      if (settled > 0) summary.cashOutCents += settled
      continue
    }
    if (transaction.type === 'investment_redemption') {
      if (basis === 'accrual' || settled > 0) summary.investmentRedemptionsCents += basis === 'cash' ? settled : transaction.amountCents
      if (settled > 0) summary.cashInCents += settled
      continue
    }
    if (transaction.type === 'investment_income') {
      if (basis === 'accrual' || settled > 0) summary.investmentIncomeCents += basis === 'cash' ? settled : transaction.amountCents
      if (settled > 0) summary.cashInCents += settled
      continue
    }

    if (REVENUE_TYPES.has(transaction.type)) {
      if (isEligible(transaction, basis)) {
        const settlementRatio = settled / Math.max(transaction.amountCents, 1)
        const recognitionAmount = basis === 'cash'
          ? Math.round(calculateNetRevenueCents(transaction) * settlementRatio)
          : calculateNetRevenueCents(transaction)
        const gross = basis === 'cash'
          ? Math.round(transaction.grossAmountCents * settlementRatio)
          : transaction.grossAmountCents
        summary.grossRevenueCents += gross
        summary.netRevenueCents += recognitionAmount
        if (transaction.type === 'sale') {
          summary.costOfSalesCents += basis === 'cash'
            ? Math.round(transaction.costCents * settled / Math.max(transaction.amountCents, 1))
            : transaction.costCents
          if (transaction.costCents <= 0 || transaction.items?.some((item) => item.unitCostCents <= 0)) {
            summary.uncostedSalesCount += 1
          }
        }
      }
      if (settled > 0) summary.cashInCents += settled
      continue
    }

    if (OPERATING_EXPENSE_TYPES.has(transaction.type)) {
      if (isEligible(transaction, basis)) {
        const recognized = basis === 'cash' ? settled : transaction.amountCents
        if (transaction.type === 'operating_cost') summary.operatingCostsCents += recognized
        else summary.expensesCents += recognized
      }
      if (settled > 0) summary.cashOutCents += settled
      continue
    }

    if (transaction.type === 'purchase' && settled > 0) summary.cashOutCents += settled
    if (transaction.type === 'refund' || transaction.type === 'reversal') {
      if (isEligible(transaction, basis) && transaction.reversesType) {
        const amount = basis === 'cash' ? settled : transaction.amountCents
        if (REVENUE_TYPES.has(transaction.reversesType)) {
          summary.grossRevenueCents -= basis === 'cash' ? Math.round(transaction.grossAmountCents * settled / Math.max(transaction.amountCents, 1)) : transaction.grossAmountCents
          summary.netRevenueCents -= amount
        } else if (OPERATING_EXPENSE_TYPES.has(transaction.reversesType)) {
          if (transaction.reversesType === 'operating_cost') summary.operatingCostsCents -= amount
          else summary.expensesCents -= amount
        }
      }
      if (settled > 0) summary.cashOutCents += settled
      continue
    }
    if (transaction.type === 'adjustment' && settled > 0) {
      if (transaction.amountCents >= 0) summary.cashInCents += settled
      else summary.cashOutCents += settled
    }
  }

  summary.grossProfitCents = summary.netRevenueCents - summary.costOfSalesCents
  summary.operatingResultCents = summary.grossProfitCents - summary.operatingCostsCents - summary.expensesCents
  summary.netProfitCents = summary.operatingResultCents + summary.investmentIncomeCents
  summary.netCashFlowCents = summary.cashInCents - summary.cashOutCents
  summary.marginPercent = summary.grossRevenueCents === 0 || summary.uncostedSalesCount > 0
    ? 0
    : (summary.netProfitCents / summary.grossRevenueCents) * 100
  return summary
}

export function calculateInvestmentRoiPercent(input: { appliedCents: number; redeemedCents: number; yieldCents: number; feesCents: number; currentValueCents: number }): number | null {
  if (input.appliedCents <= 0) return null
  const netReturnCents = input.currentValueCents + input.redeemedCents + input.yieldCents - input.appliedCents - input.feesCents
  return (netReturnCents / input.appliedCents) * 100
}

export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null
  return ((current - previous) / Math.abs(previous)) * 100
}

export function isWithinDateRange(date: string, start: string, end: string): boolean {
  return date >= start && date <= end
}

export function getPreviousPeriodRange(start: string, end: string): { start: string; end: string } {
  const days = Math.max(1, Math.round((Date.parse(`${end}T12:00:00`) - Date.parse(`${start}T12:00:00`)) / 86400000) + 1)
  const previousEnd = new Date(`${start}T12:00:00`)
  previousEnd.setDate(previousEnd.getDate() - 1)
  const previousStart = new Date(previousEnd)
  previousStart.setDate(previousStart.getDate() - days + 1)
  return { start: previousStart.toISOString().slice(0, 10), end: previousEnd.toISOString().slice(0, 10) }
}

export function createEmptyFinancialSummary(): FinancialSummary {
  return summarizeTransactions([])
}
