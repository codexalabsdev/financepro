import assert from 'node:assert/strict'
import test from 'node:test'
import ExcelJS from 'exceljs'
import {
  calculateInvestmentRoiPercent,
  calculateCommercialTotals,
  calculateMovingWeightedAverageCost,
  categoryDirectionForTransaction,
  calculateNetRevenueCents,
  getOutstandingAmountCents,
  getSettledAmountCents,
  isWithinDateRange,
  parseMoneyToCents,
  percentChange,
  summarizeTransactions,
  sumInventoryQuantities,
  type Transaction,
} from '@/lib/finance'
import { getPeriodRange } from '@/lib/finance/periods'
import { filterTransactionsByPeriod } from '@/lib/finance/period-filter'
import { generateRecurrenceDates } from '@/lib/finance/recurrence'
import { exportFinancialSummaryWorkbook, exportFinancialWorkbook } from '@/lib/finance/export-xlsx'

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    description: 'Venda de serviço',
    category: 'Receitas',
    account: 'Conta corrente',
    type: 'income',
    status: 'partially_settled',
    amountCents: 9600,
    grossAmountCents: 10000,
    discountCents: 1000,
    taxCents: 500,
    feeCents: 100,
    costCents: 0,
    date: '2026-11-10',
    competenceDate: '2026-11-10',
    settlements: [{ kind: 'receipt', amountCents: 4800, date: '2026-11-15' }],
    ...overrides,
  }
}

test('parses monetary input without floating-point conversion', () => {
  assert.equal(parseMoneyToCents('123,45'), 12345)
  assert.equal(parseMoneyToCents('0.5'), 50)
  assert.equal(parseMoneyToCents('-1,00'), null)
  assert.equal(parseMoneyToCents('1.234,56'), null)
  assert.equal(parseMoneyToCents('12,345'), null)
})

test('maps transactions to compatible category directions', () => {
  assert.equal(categoryDirectionForTransaction('sale'), 'income')
  assert.equal(categoryDirectionForTransaction('operating_cost'), 'expense')
  assert.equal(categoryDirectionForTransaction('investment_application'), 'investment')
  assert.equal(categoryDirectionForTransaction('transfer'), 'transfer')
})

test('calculates net revenue after discounts, taxes and fees', () => {
  assert.equal(calculateNetRevenueCents(transaction()), 8400)
})

test('calculates multi-item totals from quantity, unit prices, discounts and taxes', () => {
  const items = [
    { quantity: 2.5, unitPriceCents: 1234, discountCents: 85, taxCents: 45 },
    { quantity: 3, unitPriceCents: 500, discountCents: 0, taxCents: 20 },
  ]
  const totals = calculateCommercialTotals(items)
  assert.deepEqual(totals, {
    grossAmountCents: 4585,
    discountCents: 85,
    taxCents: 65,
    totalAmountCents: 4565,
  })
  assert.equal(calculateCommercialTotals(items, 125).totalAmountCents, 4690)
  assert.throws(() => calculateCommercialTotals(items, -1), /taxa adicional/)
  assert.throws(() => calculateCommercialTotals([
    { quantity: 1, unitPriceCents: 100, discountCents: 101, taxCents: 0 },
  ]), /desconto não pode superar/)
})

test('calculates sale profit from item costs, discounts, taxes and operating salaries', () => {
  const sale = transaction({
    type: 'sale',
    status: 'settled',
    amountCents: 9500,
    grossAmountCents: 10000,
    discountCents: 1000,
    taxCents: 500,
    feeCents: 0,
    costCents: 4000,
    settlements: [{ kind: 'receipt', amountCents: 9500, date: '2026-11-10' }],
  })
  const salary = transaction({
    id: 'salary-1',
    type: 'operating_cost',
    status: 'pending',
    amountCents: 2500,
    grossAmountCents: 2500,
    discountCents: 0,
    taxCents: 0,
    feeCents: 0,
    settlements: [],
  })
  const summary = summarizeTransactions([sale, salary], 'accrual')
  assert.equal(summary.netRevenueCents, 8500)
  assert.equal(summary.costOfSalesCents, 4000)
  assert.equal(summary.grossProfitCents, 4500)
  assert.equal(summary.operatingCostsCents, 2500)
  assert.equal(summary.netProfitCents, 2000)
})

test('flags sales with missing item costs instead of implying a complete margin', () => {
  const saleWithoutCost = transaction({
    type: 'sale',
    status: 'settled',
    amountCents: 5000,
    grossAmountCents: 5000,
    discountCents: 0,
    taxCents: 0,
    feeCents: 0,
    costCents: 0,
    settlements: [{ kind: 'receipt', amountCents: 5000, date: '2026-11-10' }],
  })
  const summary = summarizeTransactions([saleWithoutCost], 'accrual')
  assert.equal(summary.uncostedSalesCount, 1)
})

test('calculates moving weighted-average cost after sales and reversals', () => {
  assert.equal(calculateMovingWeightedAverageCost([
    { quantityDelta: 10, unitCost: 10 },
    { quantityDelta: -5, unitCost: 10, movementKind: 'sale' },
    { quantityDelta: 10, unitCost: 20 },
    { quantityDelta: -10, unitCost: 16.6667, movementKind: 'sale' },
  ]), 16.6667)
  assert.equal(calculateMovingWeightedAverageCost([
    { quantityDelta: 5, unitCost: 5 },
    { quantityDelta: 10, unitCost: 10 },
    { quantityDelta: -10, unitCost: 10, movementKind: 'reversal' },
  ]), 5)
})

test('sums inventory movements at the supported four-decimal precision', () => {
  assert.equal(sumInventoryQuantities([0.1, 0.2, -0.3, 40.13]), 40.13)
  assert.equal(sumInventoryQuantities([0.0001, 0.0002, -0.0001]), 0.0002)
  assert.throws(() => sumInventoryQuantities([1e15]), /excede a precisão suportada/)
})

test('tracks partial settlements and outstanding balances', () => {
  const row = transaction()
  assert.equal(getSettledAmountCents(row), 4800)
  assert.equal(getOutstandingAmountCents(row), 4800)
})

test('distinguishes accrual from realized cash and prorates partial receipts', () => {
  const row = transaction()
  const accrual = summarizeTransactions([row], 'accrual')
  const cash = summarizeTransactions([row], 'cash')
  assert.equal(accrual.grossRevenueCents, 10000)
  assert.equal(accrual.netRevenueCents, 8400)
  assert.equal(cash.grossRevenueCents, 5000)
  assert.equal(cash.netRevenueCents, 4200)
  assert.equal(cash.cashInCents, 4800)
})

test('excludes internal transfers and capital contributions from operating revenue', () => {
  const transfer = transaction({ type: 'transfer', amountCents: 5000, settlements: [{ kind: 'payment', amountCents: 5000, date: '2026-11-10' }, { kind: 'receipt', amountCents: 5000, date: '2026-11-10' }] })
  const capital = transaction({ type: 'capital_contribution', amountCents: 2000, settlements: [{ kind: 'receipt', amountCents: 2000, date: '2026-11-10' }] })
  const summary = summarizeTransactions([transfer, capital], 'cash')
  assert.equal(summary.grossRevenueCents, 0)
  assert.equal(summary.netProfitCents, 0)
  assert.equal(summary.transfersCents, 5000)
  assert.equal(summary.capitalContributionsCents, 2000)
  assert.equal(summary.cashInCents, 2000)
  assert.equal(summary.cashOutCents, 0)
})

test('keeps investment applications, redemptions and yields outside operating revenue', () => {
  const application = transaction({ type: 'investment_application', amountCents: 5000, settlements: [{ kind: 'payment', amountCents: 5000, date: '2026-11-10' }] })
  const redemption = transaction({ type: 'investment_redemption', amountCents: 2500, settlements: [{ kind: 'receipt', amountCents: 2500, date: '2026-11-10' }] })
  const yieldRow = transaction({ type: 'investment_income', amountCents: 300, settlements: [{ kind: 'receipt', amountCents: 300, date: '2026-11-10' }] })
  const summary = summarizeTransactions([application, redemption, yieldRow], 'cash')
  assert.equal(summary.grossRevenueCents, 0)
  assert.equal(summary.investmentApplicationsCents, 5000)
  assert.equal(summary.investmentRedemptionsCents, 2500)
  assert.equal(summary.investmentIncomeCents, 300)
  assert.equal(summary.netProfitCents, 300)
  assert.equal(summary.netCashFlowCents, -2200)
})

test('reduces revenue for linked refunds without treating the refund as new revenue', () => {
  const sale = transaction({ status: 'settled', amountCents: 9600, settlements: [{ kind: 'receipt', amountCents: 9600, date: '2026-11-10' }] })
  const refund = transaction({ id: 'tx-refund', type: 'refund', reversesTransactionId: sale.id, reversesType: 'income', amountCents: 2000, grossAmountCents: 2000, status: 'settled', settlements: [{ kind: 'payment', amountCents: 2000, date: '2026-11-12' }] })
  const accrual = summarizeTransactions([sale, refund], 'accrual')
  const cash = summarizeTransactions([sale, refund], 'cash')
  assert.equal(accrual.grossRevenueCents, 8000)
  assert.equal(accrual.netRevenueCents, 6400)
  assert.equal(cash.cashOutCents, 2000)
  assert.equal(cash.netRevenueCents, 6400)
})

test('excludes canceled and reversed operations and calculates pending balances', () => {
  const canceled = transaction({ status: 'cancelled' })
  const pending = transaction({ type: 'expense', amountCents: 3200, status: 'pending', settlements: [] })
  const summary = summarizeTransactions([canceled, pending], 'accrual')
  assert.equal(summary.grossRevenueCents, 0)
  assert.equal(summary.pendingPayablesCents, 3200)
  assert.equal(summary.expensesCents, 3200)
})

test('calculates investment ROI from current value, withdrawals, yield and fees', () => {
  assert.equal(calculateInvestmentRoiPercent({ appliedCents: 10000, redeemedCents: 1000, yieldCents: 300, feesCents: 100, currentValueCents: 10000 }), 12)
  assert.equal(calculateInvestmentRoiPercent({ appliedCents: 0, redeemedCents: 0, yieldCents: 0, feesCents: 0, currentValueCents: 0 }), null)
})

test('uses inclusive date bounds and calculates period change safely', () => {
  assert.equal(isWithinDateRange('2026-11-01', '2026-11-01', '2026-11-30'), true)
  assert.equal(isWithinDateRange('2026-12-01', '2026-11-01', '2026-11-30'), false)
  assert.equal(percentChange(120, 100), 20)
  assert.equal(percentChange(0, 0), 0)
  assert.equal(percentChange(10, 0), null)
})

test('filters accrual periods by competence date and cash periods by settlement date', () => {
  const row = transaction({
    date: '2026-11-02',
    competenceDate: '2026-10-20',
    settlements: [
      { kind: 'receipt', amountCents: 2000, date: '2026-10-29' },
      { kind: 'receipt', amountCents: 2800, date: '2026-11-05' },
    ],
  })

  assert.deepEqual(filterTransactionsByPeriod([row], '2026-11-01', '2026-11-30', 'accrual'), [])
  assert.deepEqual(filterTransactionsByPeriod([row], '2026-10-01', '2026-10-31', 'accrual'), [row])
  const cashRows = filterTransactionsByPeriod([row], '2026-11-01', '2026-11-30', 'cash')
  assert.equal(cashRows.length, 1)
  assert.deepEqual(cashRows[0].settlements.map((settlement) => settlement.amountCents), [2800])
  assert.equal(summarizeTransactions(cashRows, 'cash').pendingReceivablesCents, 4800)
})

test('filters a personalized single day in accrual and cash basis', () => {
  const accrualRow = transaction({
    date: '2026-12-02',
    competenceDate: '2026-12-20',
  })
  const cashRow = transaction({
    date: '2026-12-20',
    settlements: [{ kind: 'receipt', amountCents: 9600, date: '2026-12-02' }],
  })

  assert.deepEqual(filterTransactionsByPeriod([accrualRow], '2026-12-02', '2026-12-02', 'accrual'), [])
  assert.deepEqual(filterTransactionsByPeriod([accrualRow], '2026-12-20', '2026-12-20', 'accrual'), [accrualRow])
  assert.deepEqual(filterTransactionsByPeriod([cashRow], '2026-12-02', '2026-12-02', 'cash'), [
    { ...cashRow, outstandingAmountCents: 0 },
  ])
  assert.deepEqual(filterTransactionsByPeriod([cashRow], '2026-12-20', '2026-12-20', 'cash'), [])
})

test('builds a Monday-to-Sunday weekly period with local date keys', () => {
  assert.deepEqual(getPeriodRange('weekly', new Date(2026, 10, 30)), { start: '2026-11-30', end: '2026-12-06' })
})

test('keeps end-of-month dates stable across monthly recurrence', () => {
  assert.deepEqual(generateRecurrenceDates('2026-01-31', 'monthly', 1, '2026-04-30'), [
    '2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30',
  ])
})

test('filters workbook rows by the selected cash or accrual period', async () => {
  const row = transaction({ competenceDate: '2026-10-30', settlements: [{ kind: 'receipt', amountCents: 4800, date: '2026-11-10' }] })
  const cashBlob = await exportFinancialWorkbook([row], '2026-11-01', '2026-11-30', 'cash')
  const cashBook = new ExcelJS.Workbook()
  await cashBook.xlsx.load(await cashBlob.arrayBuffer())
  assert.equal(cashBook.getWorksheet('Movimentações')?.rowCount, 6)
  const recognizedCell = cashBook.getWorksheet('Movimentações')?.getRow(2).getCell(9).value
  assert.equal(typeof recognizedCell, 'object')
  assert.equal((recognizedCell as { result?: number }).result, 48)
  assert.equal(cashBook.getWorksheet('Movimentações')?.getRow(2).getCell(17).value, 1)
  assert.equal(cashBook.getWorksheet('Fluxo de caixa')?.getRow(2).getCell(4).value, 48)
  assert.match(JSON.stringify(cashBook.getWorksheet('Movimentações')?.getRow(3).getCell(9).value), /SUM/)
  const summaryGrossCell = cashBook.getWorksheet('Resumo financeiro')?.getCell('B7').value
  assert.equal((summaryGrossCell as { result?: number }).result, 50)
  assert.match((summaryGrossCell as { formula?: string }).formula ?? '', /SUMIFS/)

  const accrualBlob = await exportFinancialWorkbook([row], '2026-11-01', '2026-11-30', 'accrual')
  const accrualBook = new ExcelJS.Workbook()
  await accrualBook.xlsx.load(await accrualBlob.arrayBuffer())
  assert.equal(accrualBook.getWorksheet('Movimentações')?.rowCount, 5)

  const competenceRow = transaction({ date: '2026-10-30', competenceDate: '2026-11-15' })
  const competenceRows = filterTransactionsByPeriod([competenceRow], '2026-11-01', '2026-11-30', 'accrual')
  const competenceBlob = await exportFinancialWorkbook(competenceRows, '2026-11-01', '2026-11-30', 'accrual')
  const competenceBook = new ExcelJS.Workbook()
  await competenceBook.xlsx.load(await competenceBlob.arrayBuffer())
  assert.equal(competenceBook.getWorksheet('Movimentações')?.rowCount, 6)
  assert.equal(competenceBook.getWorksheet('Movimentações')?.getRow(2).getCell(2).value, competenceRow.description)
})

test('exports all eight workbook tabs without inventing transaction rows', async () => {
  const blob = await exportFinancialWorkbook([], '2026-11-01', '2026-11-30')
  assert.ok(blob.size > 0)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await blob.arrayBuffer())
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
    'Resumo financeiro', 'Movimentações', 'Receitas', 'Custos e despesas',
    'Compras e vendas', 'Investimentos', 'Fluxo de caixa', 'Gráficos e comparativos',
  ])
})

test('exports gross revenue with unaggregated order and outflow rows', async () => {
  const sale = transaction({
    id: 'sale-1',
    type: 'sale',
    status: 'settled',
    description: 'Pedido balcão',
    category: 'Vendas',
    amountCents: 11400,
    grossAmountCents: 12000,
    documentNumber: 'PED-42',
    counterpartyName: 'Cliente teste',
    items: [{
      productId: 'coffee-1',
      description: 'Café especial',
      quantity: 2,
      unitPriceCents: 5000,
      discountCents: 0,
      taxCents: 0,
      unitCostCents: 2000,
      lineTotalCents: 10000,
    }, {
      productId: 'bottle-1',
      description: 'Garrafa',
      quantity: 1,
      unitPriceCents: 2000,
      discountCents: 0,
      taxCents: 0,
      unitCostCents: 1000,
      lineTotalCents: 2000,
    }],
  })
  const expense = transaction({
    id: 'expense-1',
    type: 'expense',
    status: 'settled',
    description: 'Embalagens',
    category: 'Materiais',
    amountCents: 2500,
    grossAmountCents: 2500,
    settlements: [{ kind: 'payment', amountCents: 2500, date: '2026-11-10' }],
  })

  const blob = await exportFinancialSummaryWorkbook([sale, expense], '2026-11-01', '2026-11-30')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await blob.arrayBuffer())
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['Resumo'])

  const sheet = workbook.getWorksheet('Resumo')
  if (!sheet) throw new Error('A aba Resumo não foi exportada')
  const grossRow = sheet.getColumn(1).values?.findIndex((value) => value === 'FATURAMENTO BRUTO') ?? -1
  assert.ok(grossRow > 0)
  const grossValue = sheet.getCell(grossRow, 5).value as { formula?: string; result?: number }
  assert.equal(grossValue.result, 120)
  assert.match(grossValue.formula ?? '', /SUM/)
  const feeTotal = sheet.getCell('E7').value as { formula?: string; result?: number }
  assert.equal(feeTotal.result, 1)
  assert.match(feeTotal.formula ?? '', /SUM/)
  assert.ok(!sheet.getColumn(1).values?.includes('Lucro líquido gerencial'))
  assert.ok(!sheet.getColumn(1).values?.includes('Resultado operacional'))
  const expensesTotal = sheet.getCell('E8').value as { formula?: string; result?: number }
  const outflowsTotal = sheet.getCell('E9').value as { formula?: string; result?: number }
  assert.equal(expensesTotal.result, 25)
  assert.equal(outflowsTotal.result, 25)
  assert.match(expensesTotal.formula ?? '', /SUM/)
  assert.match(outflowsTotal.formula ?? '', /SUM/)
  const orderRow = sheet.getColumn(2).values?.findIndex((value) => value === 'PED-42') ?? -1
  assert.ok(orderRow > 0)
  assert.equal(sheet.getCell(orderRow, 5).value, 'Café especial')
  assert.equal(sheet.getCell(orderRow, 6).value, 2)
  assert.equal(sheet.getCell(orderRow, 7).value, 50)
  assert.equal((sheet.getCell(orderRow, 8).value as { result?: number }).result, 100)
  assert.match((sheet.getCell(orderRow, 8).value as { formula?: string }).formula ?? '', /F\d+\*G\d+/)
  assert.equal((sheet.getCell(orderRow, 9).value as { result?: number }).result, 120)
  assert.match((sheet.getCell(orderRow, 9).value as { formula?: string }).formula ?? '', /SUM\(H\d+:H\d+\)/)
  assert.equal(sheet.getCell(orderRow, 10).value, 10)
  assert.equal(sheet.getCell(orderRow, 11).value, 5)
  assert.equal(sheet.getCell(orderRow, 12).value, 1)
  assert.equal(sheet.getCell(orderRow + 1, 5).value, 'Garrafa')
  assert.equal((sheet.getCell(orderRow + 1, 8).value as { result?: number }).result, 20)
  assert.equal(sheet.getCell(orderRow + 1, 9).value, null)
  assert.ok(sheet.getColumn(3).values?.includes('Cliente teste'))

  const cashBlob = await exportFinancialSummaryWorkbook([sale, expense], '2026-11-01', '2026-11-30', 'cash')
  const cashWorkbook = new ExcelJS.Workbook()
  await cashWorkbook.xlsx.load(await cashBlob.arrayBuffer())
  const cashSheet = cashWorkbook.getWorksheet('Resumo')
  if (!cashSheet) throw new Error('A aba Resumo em caixa não foi exportada')
  const cashGrossRow = cashSheet.getColumn(1).values?.findIndex((value) => value === 'FATURAMENTO BRUTO') ?? -1
  assert.ok(cashGrossRow > 0)
  assert.equal((cashSheet.getCell(cashGrossRow, 5).value as { result?: number }).result, 50.53)
  const cashOrderRow = cashSheet.getColumn(2).values?.findIndex((value) => value === 'PED-42') ?? -1
  assert.ok(cashOrderRow > 0)
  assert.equal(cashSheet.getCell(cashOrderRow, 5).value, 'Café especial')
  assert.equal((cashSheet.getCell(cashOrderRow, 8).value as { result?: number }).result, 100)
  assert.equal((cashSheet.getCell(cashOrderRow, 9).value as { result?: number }).result, 50.53)
  const cashOutflowRow = cashSheet.getColumn(2).values?.findIndex((value) => value === 'Embalagens') ?? -1
  assert.ok(cashOutflowRow > 0)
  assert.equal(cashSheet.getCell(cashOutflowRow, 5).value, 25)
})
