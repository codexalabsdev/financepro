import ExcelJS from 'exceljs'
import type { FinancialSummary, Transaction } from '@/lib/finance'
import { calculateNetRevenueCents, formatBRL, getOutstandingAmountCents, getSettledAmountCents, summarizeTransactions, TRANSACTION_STATUS_LABELS, TRANSACTION_TYPE_LABELS } from '@/lib/finance'

const moneyFormat = 'R$ #,##0.00;[Red]-R$ #,##0.00'
const dateFormat = 'dd/mm/yyyy'
const headerFill = '173F36'
const accentFill = 'C45100'
const paleGreenFill = 'EAF1EC'
const paleOrangeFill = 'FFF4EA'
const borderColor = 'D8E0DC'
const inflowFill = 'DCFCE7'
const outflowFill = 'FEE2E2'

function applySheetDefaults(sheet: ExcelJS.Worksheet) {
  sheet.properties.defaultRowHeight = 18
  sheet.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.25,
      right: 0.25,
      top: 0.5,
      bottom: 0.5,
      header: 0.2,
      footer: 0.2,
    },
  }
  sheet.headerFooter = {
    oddHeader: '&BFinora - Relatório financeiro',
    oddFooter: '&LExportado pelo Finora&C&P de &N&R&D',
  }
  sheet.views = [{ state: 'frozen', ySplit: 1, showGridLines: false }]
}

function styleTableBody(sheet: ExcelJS.Worksheet, totalRows: number[] = []) {
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    row.height = 20
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: borderColor } },
        bottom: { style: 'thin', color: { argb: borderColor } },
        left: { style: 'thin', color: { argb: borderColor } },
        right: { style: 'thin', color: { argb: borderColor } },
      }
      if (!totalRows.includes(rowNumber) && rowNumber % 2 === 0) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } }
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: rowNumber === 1 ? 'center' : cell.alignment?.horizontal,
        wrapText: true,
      }
    })
  })
}

function styleHeader(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFill } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 24
}

function applyMoneyFormat(sheet: ExcelJS.Worksheet, columns: number[]) {
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    for (const column of columns) row.getCell(column).numFmt = moneyFormat
  })
}

type AccountingTotals = { entriesCents: number; outflowsCents: number; balanceCents: number }

function formulaCell(formula: string, result: number | string): ExcelJS.CellFormulaValue {
  return { formula, result, date1904: false }
}

function addTableSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Array<ExcelJS.CellValue[]>,
  totalColumns: number[] = [],
  accountingTotals?: AccountingTotals,
) {
  const sheet = workbook.addWorksheet(name)
  applySheetDefaults(sheet)
  sheet.addRow(headers)
  styleHeader(sheet.getRow(1))
  for (const row of rows) sheet.addRow(row)
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rows.length + 1, 1), column: headers.length } }
  sheet.columns = headers.map((header, index) => ({
    header,
    width: index === 1 ? 42 : Math.max(14, Math.min(34, header.length + 5)),
  }))
  let totalRowNumber = 0
  if (totalColumns.length) {
    const totalRow = sheet.addRow(headers.map((_, index) => index === 0 ? 'Total' : null))
    totalRowNumber = totalRow.number
    for (const column of totalColumns) {
      const letter = sheet.getColumn(column).letter
      totalRow.getCell(column).value = rows.length ? { formula: `SUM(${letter}2:${letter}${rows.length + 1})`, date1904: false } : 0
    }
    totalRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FF173F36' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleGreenFill } }
      cell.alignment = { vertical: 'middle', horizontal: 'center' }
      cell.border = {
        top: { style: 'medium', color: { argb: 'FF173F36' } },
        bottom: { style: 'thin', color: { argb: borderColor } },
      }
    })
  }
  if (accountingTotals) {
    const accountingRows: Array<[string, number]> = [
      ['Entradas', accountingTotals.entriesCents / 100],
      ['Saídas', accountingTotals.outflowsCents / 100],
      ['Saldo contábil', accountingTotals.balanceCents / 100],
    ]
    for (const [label, value] of accountingRows) {
      const row = sheet.addRow([label, value])
      row.height = 22
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: borderColor } },
          bottom: { style: 'thin', color: { argb: borderColor } },
          left: { style: 'thin', color: { argb: borderColor } },
          right: { style: 'thin', color: { argb: borderColor } },
        }
        cell.alignment = { vertical: 'middle', horizontal: 'center' }
      })
      row.getCell(1).font = { bold: true, color: { argb: 'FF173F36' } }
      row.getCell(2).numFmt = moneyFormat
      row.getCell(2).font = { bold: true, color: { argb: label === 'Saídas' ? 'FFB54735' : 'FF173F36' } }
      row.getCell(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: label === 'Entradas' ? inflowFill : label === 'Saídas' ? outflowFill : paleGreenFill },
      }
      row.getCell(2).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: label === 'Entradas' ? inflowFill : label === 'Saídas' ? outflowFill : paleGreenFill },
      }
    }
  }
  styleTableBody(sheet, totalRowNumber ? [totalRowNumber] : [])
  sheet.getColumn(1).alignment = { vertical: 'middle', wrapText: true }
  sheet.properties.tabColor = { argb: accentFill }
  return sheet
}

function settlementSignedAmountCents(transaction: Transaction, settlement: Transaction['settlements'][number]): number {
  if (settlement.kind === 'receipt') return settlement.amountCents
  if (settlement.kind === 'payment' || settlement.kind === 'refund') return -settlement.amountCents
  const originalWasInflow = ['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution'].includes(transaction.type)
  return originalWasInflow ? -settlement.amountCents : settlement.amountCents
}

function isInflowTransaction(transaction: Transaction): boolean {
  return ['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution'].includes(transaction.type)
}

function isOutflowTransaction(transaction: Transaction): boolean {
  return ['expense', 'operating_cost', 'tax', 'purchase', 'investment_application', 'investment_contribution'].includes(transaction.type)
}

function transactionNature(transaction: Transaction): 'Entrada' | 'Saída' | 'Transferência' | 'Estorno/Reversão' | 'Ajuste' {
  if (isInflowTransaction(transaction)) return 'Entrada'
  if (isOutflowTransaction(transaction)) return 'Saída'
  if (transaction.type === 'transfer') return 'Transferência'
  if (transaction.type === 'refund' || transaction.type === 'reversal') return 'Estorno/Reversão'
  return 'Ajuste'
}

function transactionSignedAmountCents(transaction: Transaction, basis: 'cash' | 'accrual'): number {
  const amount = basis === 'cash' ? Math.max(0, getSettledAmountCents(transaction)) : transaction.amountCents
  if (isInflowTransaction(transaction)) return amount
  if (isOutflowTransaction(transaction)) return -amount
  if (transaction.type === 'refund' || transaction.type === 'reversal') {
    if (transaction.reversesType && isInflowTransaction({ ...transaction, type: transaction.reversesType })) return -amount
    if (transaction.reversesType && isOutflowTransaction({ ...transaction, type: transaction.reversesType })) return amount
  }
  return 0
}

function summaryRows(summary: FinancialSummary): [string, number | string][] {
  return [
    ['Faturamento bruto', summary.grossRevenueCents / 100],
    ['Receita líquida', summary.netRevenueCents / 100],
    ['Entradas realizadas', summary.cashInCents / 100],
    ['Saídas realizadas', summary.cashOutCents / 100],
    ['Custos de vendas', summary.costOfSalesCents / 100],
    ['Custos operacionais', summary.operatingCostsCents / 100],
    ['Despesas administrativas e tributos', summary.expensesCents / 100],
    ['Lucro bruto', summary.grossProfitCents / 100],
    ['Resultado operacional', summary.operatingResultCents / 100],
    ['Lucro líquido gerencial', summary.netProfitCents / 100],
    ['Margem de lucro', summary.uncostedSalesCount ? 'Indisponível: informe o custo dos itens vendidos' : summary.marginPercent / 100],
    ['Fluxo de caixa líquido', summary.netCashFlowCents / 100],
    ['Contas a receber pendentes', summary.pendingReceivablesCents / 100],
    ['Contas a pagar pendentes', summary.pendingPayablesCents / 100],
    ['Aplicações e aportes', summary.investmentApplicationsCents / 100],
    ['Aportes de capital', summary.capitalContributionsCents / 100],
    ['Resgates', summary.investmentRedemptionsCents / 100],
    ['Rendimentos de investimentos', summary.investmentIncomeCents / 100],
  ]
}

export async function exportFinancialWorkbook(transactions: Transaction[], start: string, end: string, basis: 'cash' | 'accrual' = 'accrual', chartImages: Array<{ name: string; base64: string }> = []): Promise<Blob> {
  const scopedTransactions = transactions.flatMap((transaction) => {
    if (basis === 'accrual') return transaction.competenceDate >= start && transaction.competenceDate <= end ? [transaction] : []
    const settlements = (transaction.settlements ?? []).filter((settlement) => settlement.date >= start && settlement.date <= end)
    return settlements.length ? [{ ...transaction, settlements }] : []
  })
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Finora'
  workbook.created = new Date()
  workbook.model = {
    ...workbook.model,
    subject: 'Demonstrativo financeiro consolidado',
    title: `Relatório financeiro ${start} a ${end}`,
  }
  const summary = summarizeTransactions(scopedTransactions, basis)
  workbook.calcProperties = { fullCalcOnLoad: true }
  const movementColumn = (column: string) => `'Movimentações'!$${column}:$${column}`
  const movementTypeRange = movementColumn('C')
  const movementStatusRange = movementColumn('H')
  const validStatusCriteria = `,${movementStatusRange},"<>${TRANSACTION_STATUS_LABELS.cancelled}",${movementStatusRange},"<>${TRANSACTION_STATUS_LABELS.reversed}"`
  const sumTypes = (column: string, types: Transaction['type'][], extraCriteria = '') => types
    .map((type) => `SUMIFS(${movementColumn(column)},${movementTypeRange},"${TRANSACTION_TYPE_LABELS[type]}"${validStatusCriteria}${extraCriteria})`)
    .join('+') || '0'
  const sumReversals = (column: string, reversesTypes: Transaction['type'][]) => (['refund', 'reversal'] as const)
    .flatMap((type) => reversesTypes.map((reversesType) => (
      `SUMIFS(${movementColumn(column)},${movementTypeRange},"${TRANSACTION_TYPE_LABELS[type]}",${movementColumn('U')},"${TRANSACTION_TYPE_LABELS[reversesType]}"${validStatusCriteria})`
    )))
    .join('+') || '0'
  const sumPendingByTypes = (types: Transaction['type'][]) => {
    const pendingStatuses = ['pending', 'partially_settled', 'overdue'] as const
    return types.flatMap((type) => pendingStatuses.map((status) => (
      `SUMIFS(${movementColumn('T')},${movementTypeRange},"${TRANSACTION_TYPE_LABELS[type]}",${movementStatusRange},"${TRANSACTION_STATUS_LABELS[status]}")`
    ))).join('+') || '0'
  }
  const sumPositiveSettlements = (types: Transaction['type'][]) => sumTypes('S', types, `,${movementColumn('S')},">0"`)
  const revenueTypes: Transaction['type'][] = ['income', 'sale']
  const formulaForSummaryMetric: Record<string, string> = {
    'Faturamento bruto': `${sumTypes('J', revenueTypes)}-(${sumReversals('J', revenueTypes)})`,
    'Receita líquida': `${sumTypes('X', revenueTypes)}-(${sumReversals('I', revenueTypes)})`,
    'Entradas realizadas': `${sumPositiveSettlements(['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution'])}+SUMIFS(${movementColumn('S')},${movementTypeRange},"${TRANSACTION_TYPE_LABELS.adjustment}",${movementColumn('M')},">=0",${movementColumn('S')},">0"${validStatusCriteria})`,
    'Saídas realizadas': `${sumPositiveSettlements(['expense', 'operating_cost', 'tax', 'purchase', 'investment_application', 'investment_contribution', 'refund', 'reversal'])}+SUMIFS(${movementColumn('S')},${movementTypeRange},"${TRANSACTION_TYPE_LABELS.adjustment}",${movementColumn('M')},"<0",${movementColumn('S')},">0"${validStatusCriteria})`,
    'Custos de vendas': sumTypes('Y', ['sale']),
    'Custos operacionais': `${sumTypes('I', ['operating_cost'])}-(${sumReversals('I', ['operating_cost'])})`,
    'Despesas administrativas e tributos': `${sumTypes('I', ['expense', 'tax'])}-(${sumReversals('I', ['expense', 'tax'])})`,
    'Aplicações e aportes': sumTypes('I', ['investment_application', 'investment_contribution']),
    'Aportes de capital': sumTypes('I', ['capital_contribution']),
    'Resgates': sumTypes('I', ['investment_redemption']),
    'Rendimentos de investimentos': sumTypes('I', ['investment_income']),
    'Contas a receber pendentes': sumPendingByTypes(['income', 'sale']),
    'Contas a pagar pendentes': sumPendingByTypes(['expense', 'operating_cost', 'tax', 'purchase']),
  }
  const summaryMetricRows = new Map(summaryRows(summary).map(([label], index) => [label, index + 7]))
  const summaryMetricCell = (label: string) => `B${summaryMetricRows.get(label)}`
  formulaForSummaryMetric['Lucro bruto'] = `${summaryMetricCell('Receita líquida')}-${summaryMetricCell('Custos de vendas')}`
  formulaForSummaryMetric['Resultado operacional'] = `${summaryMetricCell('Lucro bruto')}-${summaryMetricCell('Custos operacionais')}-${summaryMetricCell('Despesas administrativas e tributos')}`
  formulaForSummaryMetric['Lucro líquido gerencial'] = `${summaryMetricCell('Resultado operacional')}+${summaryMetricCell('Rendimentos de investimentos')}`
  formulaForSummaryMetric['Margem de lucro'] = `IF(SUM(${movementColumn('W')})>0,"Indisponível: informe o custo dos itens vendidos",IF(${summaryMetricCell('Faturamento bruto')}=0,0,${summaryMetricCell('Lucro líquido gerencial')}/${summaryMetricCell('Faturamento bruto')}))`
  formulaForSummaryMetric['Fluxo de caixa líquido'] = `${summaryMetricCell('Entradas realizadas')}-${summaryMetricCell('Saídas realizadas')}`

  const summarySheet = workbook.addWorksheet('Resumo financeiro')
  applySheetDefaults(summarySheet)
  summarySheet.properties.tabColor = { argb: accentFill }
  summarySheet.addRow(['FINORA', 'RESUMO FINANCEIRO'])
  summarySheet.mergeCells('A1:B1')
  summarySheet.getRow(1).height = 34
  summarySheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173F36' } }
  summarySheet.getCell('A1').font = { bold: true, size: 18, color: { argb: 'FFFFFFFF' } }
  summarySheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' }
  summarySheet.addRow(['Período', `${new Date(`${start}T12:00:00`).toLocaleDateString('pt-BR')} a ${new Date(`${end}T12:00:00`).toLocaleDateString('pt-BR')}`])
  summarySheet.addRow(['Critério', basis === 'cash' ? 'Caixa' : 'Competência'])
  summarySheet.addRow([  'Observação', `${summary.uncostedSalesCount
    ? 'Margem não calculada: há vendas sem custo unitário completo. '
    : scopedTransactions.length ? 'Dados conforme os filtros informados. ' : 'Nenhuma movimentação incluída; este arquivo contém apenas estrutura e valores zerados. '}` +
  'Edite os dados nas colunas C, H, M:S e U:V da aba Movimentações; os indicadores são recalculados pelas fórmulas.'])
  summarySheet.addRow([])
  summarySheet.addRow(['Indicador', 'Valor'])
  styleHeader(summarySheet.getRow(6))
  for (const [label, value] of summaryRows(summary)) {
    const row = summarySheet.addRow([
      label,
      formulaForSummaryMetric[label] ? formulaCell(formulaForSummaryMetric[label], value) : value,
    ])
    row.height = 21
    row.eachCell((cell) => {
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD8E0DC' } },
        bottom: { style: 'thin', color: { argb: 'FFD8E0DC' } },
        left: { style: 'thin', color: { argb: 'FFD8E0DC' } },
        right: { style: 'thin', color: { argb: 'FFD8E0DC' } },
      }
      cell.alignment = { vertical: 'middle' }
    })
    if (row.number % 2 === 0) row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } } })
    if (label === 'Margem de lucro') row.getCell(2).numFmt = '0.00%'
    if (['Lucro líquido gerencial', 'Resultado operacional', 'Lucro bruto'].includes(label)) {
      row.getCell(1).font = { bold: true, color: { argb: 'FF173F36' } }
      row.getCell(2).font = { bold: true, color: { argb: typeof value === 'number' && value < 0 ? 'FFB54735' : 'FF173F36' } }
      row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleGreenFill } }
      row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleGreenFill } }
    }
  }
  summarySheet.getColumn(1).width = 34
  summarySheet.getColumn(2).width = 64
  for (let rowNumber = 2; rowNumber <= 4; rowNumber += 1) {
    summarySheet.getRow(rowNumber).height = 22
    summarySheet.getRow(rowNumber).getCell(1).font = { bold: true, color: { argb: 'FF173F36' } }
    summarySheet.getRow(rowNumber).getCell(2).alignment = { vertical: 'middle', wrapText: true }
  }

  summarySheet.mergeCells('D1:F1')
  summarySheet.getCell('D1').value = 'INDICADORES PRINCIPAIS'
  summarySheet.getCell('D1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFill } }
  summarySheet.getCell('D1').font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } }
  summarySheet.getCell('D1').alignment = { vertical: 'middle', horizontal: 'center' }
  summarySheet.getRow(1).height = 34

  const kpiCards: Array<{ label: string; value: number | string; formula: string; startColumn: number; endColumn: number }> = [
    { label: 'Faturamento bruto', value: summary.grossRevenueCents / 100, formula: summaryMetricCell('Faturamento bruto'), startColumn: 4, endColumn: 5 },
    { label: 'Lucro líquido', value: summary.netProfitCents / 100, formula: summaryMetricCell('Lucro líquido gerencial'), startColumn: 6, endColumn: 7 },
  ]
  for (const card of kpiCards) {
    const startLetter = summarySheet.getColumn(card.startColumn).letter
    const endLetter = summarySheet.getColumn(card.endColumn).letter
    summarySheet.mergeCells(`${startLetter}2:${endLetter}2`)
    summarySheet.mergeCells(`${startLetter}3:${endLetter}4`)
    summarySheet.getCell(`${startLetter}2`).value = card.label
    summarySheet.getCell(`${startLetter}3`).value = formulaCell(card.formula, card.value)
    summarySheet.getCell(`${startLetter}2`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleOrangeFill } }
    summarySheet.getCell(`${startLetter}3`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } }
    summarySheet.getCell(`${startLetter}2`).font = { bold: true, size: 10, color: { argb: 'FF173F36' } }
    summarySheet.getCell(`${startLetter}3`).font = { bold: true, size: 18, color: { argb: accentFill } }
    summarySheet.getCell(`${startLetter}2`).alignment = { vertical: 'middle', horizontal: 'center' }
    summarySheet.getCell(`${startLetter}3`).alignment = { vertical: 'middle', horizontal: 'center' }
    summarySheet.getCell(`${startLetter}3`).numFmt = moneyFormat
    for (let rowNumber = 2; rowNumber <= 4; rowNumber += 1) {
      for (let columnNumber = card.startColumn; columnNumber <= card.endColumn; columnNumber += 1) {
        summarySheet.getCell(rowNumber, columnNumber).border = {
          top: { style: 'thin', color: { argb: borderColor } },
          bottom: { style: 'thin', color: { argb: borderColor } },
          left: { style: 'thin', color: { argb: borderColor } },
          right: { style: 'thin', color: { argb: borderColor } },
        }
      }
    }
  }
  summarySheet.getColumn(4).width = 18
  summarySheet.getColumn(5).width = 18
  summarySheet.getColumn(6).width = 18
  summarySheet.getColumn(7).width = 18
  summarySheet.eachRow((row) => {
    if (row.getCell(1).value === 'Margem de lucro') row.getCell(2).numFmt = '0.00%'
    else if (row.number >= 7) row.getCell(2).numFmt = moneyFormat
  })
  summarySheet.addConditionalFormatting({
    ref: 'B7:B24',
    rules: [{
      type: 'dataBar',
      priority: 1,
      gradient: true,
      showValue: true,
      minLength: 0,
      maxLength: 100,
      cfvo: [{ type: 'min' }, { type: 'max' }],
    }],
  })

  summarySheet.addRow([])
  summarySheet.addRow(['CONTABILIDADE DO PERÍODO', 'Valor', 'Natureza'])
  styleHeader(summarySheet.getRow(summarySheet.rowCount))
  const accountingStartRow = summarySheet.rowCount + 1
  const summaryAccountingRows: Array<[string, number, string, string]> = [
    ['Entradas realizadas', summary.cashInCents / 100, 'Entrada', formulaForSummaryMetric['Entradas realizadas']],
    ['Saídas realizadas', summary.cashOutCents / 100, 'Saída', formulaForSummaryMetric['Saídas realizadas']],
    ['Saldo contábil do período', (summary.cashInCents - summary.cashOutCents) / 100, 'Saldo', `B${accountingStartRow}-B${accountingStartRow + 1}`],
  ]
  for (const [label, value, nature, formula] of summaryAccountingRows) {
    const row = summarySheet.addRow([label, formulaCell(formula, value), nature])
    row.height = 22
    row.getCell(2).numFmt = moneyFormat
    row.getCell(1).font = { bold: true, color: { argb: 'FF173F36' } }
    row.getCell(2).font = { bold: true, color: { argb: nature === 'Saída' ? 'FFB54735' : 'FF173F36' } }
    const fill = nature === 'Entrada' ? inflowFill : nature === 'Saída' ? outflowFill : paleGreenFill
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
    row.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }
  }

  const exportAmount = (transaction: Transaction) => basis === 'cash' ? Math.max(0, getSettledAmountCents(transaction)) : transaction.amountCents
  const exportGross = (transaction: Transaction) => basis === 'cash'
    ? Math.round(transaction.grossAmountCents * exportAmount(transaction) / Math.max(transaction.amountCents, 1))
    : transaction.grossAmountCents
  const inflowTypes: Transaction['type'][] = ['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution']
  const outflowTypes: Transaction['type'][] = ['expense', 'operating_cost', 'tax', 'purchase', 'investment_application', 'investment_contribution']
  const formulaTypeCondition = (rowNumber: number, types: Transaction['type'][]) => `OR(${types.map((type) => `C${rowNumber}="${TRANSACTION_TYPE_LABELS[type]}"`).join(',')})`
  const transactionRows: ExcelJS.CellValue[][] = scopedTransactions.map((transaction, index) => {
    const rowNumber = index + 2
    const rawAmount = transaction.amountCents / 100
    const rawGross = transaction.grossAmountCents / 100
    const settled = getSettledAmountCents(transaction) / 100
    const recognizedAmountFormula = basis === 'cash' ? `MAX(0,S${rowNumber})` : `M${rowNumber}`
    const recognizedGrossFormula = basis === 'cash'
      ? `ROUND(N${rowNumber}*MAX(0,S${rowNumber})/MAX(M${rowNumber},0.01),2)`
      : `N${rowNumber}`
    const recognizedNetCents = basis === 'cash'
      ? Math.round(calculateNetRevenueCents(transaction) * Math.max(0, getSettledAmountCents(transaction)) / Math.max(transaction.amountCents, 1))
      : calculateNetRevenueCents(transaction)
    const recognizedCostCents = basis === 'cash'
      ? Math.round(transaction.costCents * Math.max(0, getSettledAmountCents(transaction)) / Math.max(transaction.amountCents, 1))
      : transaction.costCents
    const uncosted = transaction.type === 'sale'
      && (transaction.costCents <= 0 || transaction.items?.some((item) => item.unitCostCents <= 0) === true)
      && transaction.status !== 'cancelled'
      && transaction.status !== 'reversed'
      && (basis !== 'cash' || getSettledAmountCents(transaction) > 0)
    const typeFormula = (types: Transaction['type'][]) => formulaTypeCondition(rowNumber, types)
    const natureFormula = `IF(${typeFormula(inflowTypes)},"Entrada",IF(${typeFormula(outflowTypes)},"Saída",IF(C${rowNumber}="${TRANSACTION_TYPE_LABELS.transfer}","Transferência",IF(OR(C${rowNumber}="${TRANSACTION_TYPE_LABELS.refund}",C${rowNumber}="${TRANSACTION_TYPE_LABELS.reversal}"),"Estorno/Reversão","Ajuste"))))`
    const reverseInflowFormula = `OR(${inflowTypes.map((type) => `U${rowNumber}="${TRANSACTION_TYPE_LABELS[type]}"`).join(',')})`
    const reverseOutflowFormula = `OR(${outflowTypes.map((type) => `U${rowNumber}="${TRANSACTION_TYPE_LABELS[type]}"`).join(',')})`
    const signedFormula = `IF(${typeFormula(inflowTypes)},I${rowNumber},IF(${typeFormula(outflowTypes)},-I${rowNumber},IF(OR(C${rowNumber}="${TRANSACTION_TYPE_LABELS.refund}",C${rowNumber}="${TRANSACTION_TYPE_LABELS.reversal}"),IF(${reverseInflowFormula},-I${rowNumber},IF(${reverseOutflowFormula},I${rowNumber},0)),0)))`
    const recognizedNetFormula = basis === 'cash'
      ? `ROUND(MAX(0,N${rowNumber}-O${rowNumber}-P${rowNumber}-Q${rowNumber})*MAX(0,S${rowNumber})/MAX(M${rowNumber},0.01),2)`
      : `MAX(0,N${rowNumber}-O${rowNumber}-P${rowNumber}-Q${rowNumber})`
    const recognizedCostFormula = basis === 'cash'
      ? `ROUND(R${rowNumber}*MAX(0,S${rowNumber})/MAX(M${rowNumber},0.01),2)`
      : `R${rowNumber}`
    return [
      transaction.id,
      transaction.description,
      TRANSACTION_TYPE_LABELS[transaction.type],
      transaction.category,
      transaction.date ? new Date(`${transaction.date}T12:00:00`) : null,
      transaction.competenceDate ? new Date(`${transaction.competenceDate}T12:00:00`) : null,
      transaction.dueDate ? new Date(`${transaction.dueDate}T12:00:00`) : null,
      TRANSACTION_STATUS_LABELS[transaction.status],
      formulaCell(recognizedAmountFormula, exportAmount(transaction) / 100),
      formulaCell(recognizedGrossFormula, exportGross(transaction) / 100),
      formulaCell(natureFormula, transactionNature(transaction)),
      formulaCell(signedFormula, transactionSignedAmountCents(transaction, basis) / 100),
      rawAmount,
      rawGross,
      transaction.discountCents / 100,
      transaction.taxCents / 100,
      transaction.feeCents / 100,
      transaction.costCents / 100,
      settled,
      formulaCell(`MAX(0,M${rowNumber}-S${rowNumber})`, (transaction.outstandingAmountCents ?? getOutstandingAmountCents(transaction)) / 100),
      transaction.reversesType ? TRANSACTION_TYPE_LABELS[transaction.reversesType] : '',
      transaction.items?.some((item) => item.unitCostCents <= 0) ? 1 : 0,
      formulaCell(`IF(AND(C${rowNumber}="${TRANSACTION_TYPE_LABELS.sale}",OR(R${rowNumber}<=0,V${rowNumber}=1),${basis === 'cash' ? `S${rowNumber}>0` : 'TRUE'},H${rowNumber}<>"${TRANSACTION_STATUS_LABELS.cancelled}",H${rowNumber}<>"${TRANSACTION_STATUS_LABELS.reversed}"),1,0)`, uncosted ? 1 : 0),
      formulaCell(recognizedNetFormula, recognizedNetCents / 100),
      formulaCell(recognizedCostFormula, recognizedCostCents / 100),
    ]
  })
  const movementEntriesCents = scopedTransactions.reduce((total, transaction) => {
    const signed = transactionSignedAmountCents(transaction, basis)
    return total + Math.max(0, signed)
  }, 0)
  const movementOutflowsCents = scopedTransactions.reduce((total, transaction) => {
    const signed = transactionSignedAmountCents(transaction, basis)
    return total + Math.abs(Math.min(0, signed))
  }, 0)
  const all = addTableSheet(
    workbook,
    'Movimentações',
    [
      'ID', 'Descrição', 'Tipo', 'Categoria', 'Data da operação', 'Competência', 'Vencimento', 'Status',
      'Valor reconhecido', 'Valor bruto reconhecido', 'Natureza', 'Valor contábil', 'Valor da operação',
      'Bruto original', 'Desconto', 'Impostos', 'Taxas', 'Custo de vendas', 'Liquidado', 'Saldo pendente',
      'Tipo revertido', 'Item sem custo?', 'Venda sem custo?', 'Receita líquida reconhecida', 'Custo reconhecido',
    ],
    transactionRows,
    [9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25],
    { entriesCents: movementEntriesCents, outflowsCents: movementOutflowsCents, balanceCents: movementEntriesCents - movementOutflowsCents },
  )
  all.getColumn(5).numFmt = dateFormat
  all.getColumn(6).numFmt = dateFormat
  all.getColumn(7).numFmt = dateFormat
  applyMoneyFormat(all, [9, 10, 12, 13, 14, 15, 16, 17, 18, 19, 20, 24, 25])
  all.getColumn(11).alignment = { vertical: 'middle', horizontal: 'center' }
  all.getColumn(12).alignment = { vertical: 'middle', horizontal: 'right' }
  all.eachRow((row, rowNumber) => {
    if (rowNumber < 2 || rowNumber > transactionRows.length + 1) return
    for (let column = 13; column <= 19; column += 1) {
      row.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleOrangeFill } }
    }
    for (const column of [21, 22]) {
      row.getCell(column).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: paleOrangeFill } }
    }
  })
  all.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return
    const nature = row.getCell(11).value
    if (nature === 'Entrada') {
      row.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: inflowFill } }
      row.getCell(11).font = { bold: true, color: { argb: 'FF166534' } }
      row.getCell(12).font = { bold: true, color: { argb: 'FF166534' } }
    } else if (nature === 'Saída') {
      row.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: outflowFill } }
      row.getCell(11).font = { bold: true, color: { argb: 'FFB54735' } }
      row.getCell(12).font = { bold: true, color: { argb: 'FFB54735' } }
    }
  })

  const revenue = scopedTransactions.filter((item) => item.type === 'income' || item.type === 'sale')
  const expenses = scopedTransactions.filter((item) => ['expense', 'operating_cost', 'tax', 'purchase'].includes(item.type))
  const commercial = scopedTransactions.filter((item) => item.type === 'purchase' || item.type === 'sale')
  const investments = scopedTransactions.filter((item) => item.type.startsWith('investment_'))
  const toRows = (items: Transaction[]) => items.map((item) => [
    item.description,
    TRANSACTION_TYPE_LABELS[item.type],
    item.category,
    new Date(`${basis === 'cash' && item.settlements[0] ? item.settlements[0].date : item.date}T12:00:00`),
    exportAmount(item) / 100,
    TRANSACTION_STATUS_LABELS[item.status],
    transactionNature(item),
    transactionSignedAmountCents(item, basis) / 100,
  ])
  for (const [name, rows] of [['Receitas', revenue], ['Custos e despesas', expenses], ['Compras e vendas', commercial], ['Investimentos', investments]] as const) {
    const entriesCents = rows.reduce((total, item) => total + Math.max(0, transactionSignedAmountCents(item, basis)), 0)
    const outflowsCents = rows.reduce((total, item) => total + Math.abs(Math.min(0, transactionSignedAmountCents(item, basis))), 0)
    const sheet = addTableSheet(
      workbook,
      name,
      ['Descrição', 'Tipo', 'Categoria', 'Data', 'Valor', 'Status', 'Natureza', 'Valor contábil'],
      toRows(rows),
      [5, 8],
      { entriesCents, outflowsCents, balanceCents: entriesCents - outflowsCents },
    )
    sheet.getColumn(4).numFmt = dateFormat
    applyMoneyFormat(sheet, [5, 8])
    sheet.getColumn(7).alignment = { vertical: 'middle', horizontal: 'center' }
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return
      const nature = row.getCell(7).value
      if (nature === 'Entrada') row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: inflowFill } }
      if (nature === 'Saída') row.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: outflowFill } }
    })
  }

  const cashRows = transactions.flatMap((item) => (item.settlements ?? [])
    .filter((settlement) => settlement.date >= start && settlement.date <= end)
    .map((settlement) => [
      item.description,
      new Date(`${settlement.date}T12:00:00`),
      settlement.kind,
      settlementSignedAmountCents(item, settlement) / 100,
      item.account,
      settlementSignedAmountCents(item, settlement) >= 0 ? 'Entrada' : 'Saída',
    ]))
    .sort((left, right) => (left[1] as Date).getTime() - (right[1] as Date).getTime())
  const cashEntriesCents = cashRows.reduce((total, row) => total + Math.max(0, Math.round(Number(row[3]) * 100)), 0)
  const cashOutflowsCents = cashRows.reduce((total, row) => total + Math.abs(Math.min(0, Math.round(Number(row[3]) * 100))), 0)
  const cash = addTableSheet(
    workbook,
    'Fluxo de caixa',
    ['Movimentação', 'Data', 'Tipo', 'Valor', 'Conta', 'Natureza'],
    cashRows,
    [4],
    { entriesCents: cashEntriesCents, outflowsCents: cashOutflowsCents, balanceCents: cashEntriesCents - cashOutflowsCents },
  )
  cash.getColumn(2).numFmt = dateFormat
  applyMoneyFormat(cash, [4])

  const comparisonRows = summaryRows(summary)
  const comparisons = addTableSheet(workbook, 'Gráficos e comparativos', ['Indicador', 'Valor no período', 'Base de cálculo'], comparisonRows.map(([label, value]) => [label, value, basis === 'cash' ? 'Caixa' : 'Competência']))
  comparisons.getRow(1).getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentFill } }
  comparisons.getRow(1).getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentFill } }
  comparisons.getRow(1).getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentFill } }
  comparisons.getColumn(1).width = 38
  comparisons.getColumn(2).width = 22
  comparisons.getColumn(3).width = 18
  comparisons.getColumn(2).numFmt = moneyFormat
  const marginRow = comparisonRows.findIndex(([label]) => label === 'Margem de lucro') + 2
  if (marginRow > 1) comparisons.getCell(marginRow, 2).numFmt = '0.00%'
  comparisons.addRow([])
  comparisons.addRow(['Indicador', 'Valor'])
  styleHeader(comparisons.getRow(comparisons.rowCount))
  comparisons.addRow(['Margem de lucro (%)', summary.uncostedSalesCount ? 'Indisponível: informe o custo dos itens vendidos' : summary.marginPercent / 100])
  comparisons.getCell(`B${comparisons.rowCount}`).numFmt = '0.00%'

  comparisons.addRow([])
  comparisons.addRow(['CONTABILIDADE', 'Entradas', 'Saídas', 'Saldo'])
  styleHeader(comparisons.getRow(comparisons.rowCount))
  comparisons.addRow([
    'Totais do período',
    summary.cashInCents / 100,
    summary.cashOutCents / 100,
    (summary.cashInCents - summary.cashOutCents) / 100,
  ])
  for (let column = 2; column <= 4; column += 1) {
    comparisons.getRow(comparisons.rowCount).getCell(column).numFmt = moneyFormat
  }

  comparisons.mergeCells('D1:I1')
  comparisons.getCell('D1').value = 'GRÁFICOS VISUAIS DO PERÍODO'
  comparisons.getCell('D1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFill } }
  comparisons.getCell('D1').font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } }
  comparisons.getCell('D1').alignment = { vertical: 'middle', horizontal: 'center' }
  comparisons.getRow(1).height = 28
  for (let column = 4; column <= 9; column += 1) {
    comparisons.getColumn(column).width = 14
  }
  for (const [index, chart] of chartImages.entries()) {
    const imageId = workbook.addImage({ base64: chart.base64, extension: 'png' })
    const column = index % 2 === 0 ? 3 : 9
    const row = 2 + Math.floor(index / 2) * 16
    const titleRow = comparisons.getRow(row)
    titleRow.getCell(column + 1).value = chart.name
    titleRow.getCell(column + 1).font = { bold: true, color: { argb: 'FF173F36' } }
    titleRow.getCell(column + 1).alignment = { vertical: 'middle', horizontal: 'center' }
    comparisons.addImage(imageId, { tl: { col: column, row: row + 1 }, ext: { width: 520, height: 280 } })
  }
  comparisons.addConditionalFormatting({
    ref: `B2:B${comparisonRows.length + 1}`,
    rules: [{ type: 'cellIs', operator: 'lessThan', formulae: ['0'], priority: 1, style: { font: { color: { argb: 'FFB54735' } } } }],
  })

  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => row.eachCell((cell) => { cell.alignment = { ...cell.alignment, vertical: 'middle' } }))
  }
  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export function getWorkbookSummaryLabel(summary: FinancialSummary) {
  return `${formatBRL(summary.netProfitCents)} de lucro líquido gerencial`
}

export async function exportFinancialSummaryWorkbook(
  transactions: Transaction[],
  start: string,
  end: string,
  basis: 'cash' | 'accrual' = 'accrual',
): Promise<Blob> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Finora'
  workbook.created = new Date()
  workbook.model = {
    ...workbook.model,
    subject: 'Resumo financeiro do período',
    title: `Resumo financeiro ${start} a ${end}`,
  }
  workbook.calcProperties = { fullCalcOnLoad: true }
  const revenueTypes: Transaction['type'][] = ['income', 'sale']
  const eligibleRevenueRows = transactions.filter((transaction) => {
    if (transaction.status === 'cancelled' || transaction.status === 'reversed') return false
    const isRevenue = revenueTypes.includes(transaction.type)
    const reversesRevenue = (transaction.type === 'refund' || transaction.type === 'reversal')
      && transaction.reversesType !== undefined
      && revenueTypes.includes(transaction.reversesType)
    return (isRevenue || reversesRevenue) && (basis !== 'cash' || getSettledAmountCents(transaction) > 0)
  }).sort((left, right) => left.date.localeCompare(right.date))
  const summary = summarizeTransactions(transactions, basis)
  const discountsCents = eligibleRevenueRows.reduce((total, transaction) => (
    total + (revenueTypes.includes(transaction.type) ? 1 : -1) * transaction.discountCents
  ), 0)
  const taxesCents = eligibleRevenueRows.reduce((total, transaction) => (
    total + (revenueTypes.includes(transaction.type) ? 1 : -1) * transaction.taxCents
  ), 0)
  const feesCents = eligibleRevenueRows.reduce((total, transaction) => (
    total + (revenueTypes.includes(transaction.type) ? 1 : -1) * transaction.feeCents
  ), 0)
  const expenseRows = transactions
    .filter((transaction) => transaction.status !== 'cancelled' && transaction.status !== 'reversed'
      && transactionSignedAmountCents(transaction, 'accrual') < 0)
    .sort((left, right) => left.competenceDate.localeCompare(right.competenceDate))
  const outflowRows = transactions.flatMap((transaction) => (transaction.settlements ?? [])
    .filter((settlement) => settlement.date >= start && settlement.date <= end && settlementSignedAmountCents(transaction, settlement) < 0)
    .map((settlement) => ({ transaction, settlement })))
    .sort((left, right) => left.settlement.date.localeCompare(right.settlement.date))
  const expenseTotalCents = expenseRows.reduce((total, transaction) => total + Math.abs(transaction.amountCents), 0)
  const outflowTotalCents = outflowRows.reduce((total, row) => total + row.settlement.amountCents, 0)

  const sheet = workbook.addWorksheet('Resumo')
  applySheetDefaults(sheet)
  sheet.properties.tabColor = { argb: accentFill }
  sheet.columns = [
    { width: 16 },
    { width: 22 },
    { width: 26 },
    { width: 18 },
    { width: 34 },
    { width: 12 },
    { width: 16 },
    { width: 19 },
    { width: 20 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ]

  sheet.addRow(['FINORA · RESUMO DO PERÍODO'])
  sheet.mergeCells('A1:L1')
  const title = sheet.getRow(1)
  title.height = 30
  title.getCell(1).font = { bold: true, size: 15, color: { argb: 'FFFFFFFF' } }
  title.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerFill } }
  title.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' }
  const details = sheet.addRow(['PERÍODO', `${start} a ${end}`, null, null, 'CRITÉRIO', basis === 'cash' ? 'Caixa' : 'Competência'])
  sheet.mergeCells(`B${details.number}:D${details.number}`)
  sheet.mergeCells(`F${details.number}:L${details.number}`)
  details.height = 24
  for (const column of [1, 5]) {
    details.getCell(column).font = { bold: true, size: 9, color: { argb: 'FF53645B' } }
    details.getCell(column).alignment = { vertical: 'middle' }
  }
  for (const column of [2, 6]) {
    details.getCell(column).font = { size: 10, color: { argb: 'FF173F36' } }
    details.getCell(column).alignment = { vertical: 'middle', horizontal: 'left' }
  }
  sheet.addRow([])

  const addSummaryTotal = (label: string, formula: string, resultCents: number, highlight = false) => {
    const row = sheet.addRow([label, null, null, null, resultCents / 100])
    sheet.mergeCells(`A${row.number}:D${row.number}`)
    sheet.mergeCells(`E${row.number}:L${row.number}`)
    row.height = highlight ? 36 : 25
    for (let column = 1; column <= 12; column += 1) {
      const cell = row.getCell(column)
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: highlight ? paleGreenFill : 'FFF7F8F7' } }
      cell.border = { bottom: { style: 'thin', color: { argb: borderColor } } }
      cell.alignment = { vertical: 'middle', horizontal: column === 5 ? 'right' : 'left' }
    }
    row.getCell(1).font = { bold: true, size: highlight ? 11 : 9, color: { argb: 'FF173F36' } }
    row.getCell(5).value = formulaCell(formula, resultCents / 100)
    row.getCell(5).font = { bold: true, size: highlight ? 16 : 10, color: { argb: 'FF173F36' } }
    row.getCell(5).numFmt = moneyFormat
  }
  const addSectionTitle = (label: string) => {
    const row = sheet.addRow([label])
    sheet.mergeCells(row.number, 1, row.number, 12)
    row.height = 23
    row.getCell(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: accentFill } }
    row.getCell(1).alignment = { vertical: 'middle' }
  }
  const styleSummaryRow = (row: ExcelJS.Row, striped: boolean) => {
    row.height = 26
    for (let column = 1; column <= 12; column += 1) {
      const cell = row.getCell(column)
      cell.border = {
        top: { style: 'thin', color: { argb: borderColor } },
        bottom: { style: 'thin', color: { argb: borderColor } },
        left: { style: 'thin', color: { argb: borderColor } },
        right: { style: 'thin', color: { argb: borderColor } },
      }
      if (striped) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F8F7' } }
      cell.alignment = { vertical: 'top', wrapText: true }
    }
  }

  const revenueStartRow = 13
  const revenueDetailRowCount = eligibleRevenueRows.reduce((total, transaction) => total + Math.max(transaction.items?.length ?? 0, 1), 0)
  const revenueEndRow = revenueStartRow + Math.max(revenueDetailRowCount, 1) - 1
  const expenseHeaderRow = revenueEndRow + 3
  const expenseStartRow = expenseHeaderRow + 1
  const expenseEndRow = expenseStartRow + Math.max(expenseRows.length, 1) - 1
  const outflowHeaderRow = expenseEndRow + 3
  const outflowStartRow = outflowHeaderRow + 1
  const outflowEndRow = outflowStartRow + Math.max(outflowRows.length, 1) - 1

  addSummaryTotal('FATURAMENTO BRUTO', `SUM(I${revenueStartRow}:I${revenueEndRow})`, summary.grossRevenueCents, true)
  addSummaryTotal('DESCONTOS REGISTRADOS', `SUM(J${revenueStartRow}:J${revenueEndRow})`, discountsCents)
  addSummaryTotal('IMPOSTOS REGISTRADOS', `SUM(K${revenueStartRow}:K${revenueEndRow})`, taxesCents)
  addSummaryTotal('TAXAS REGISTRADAS', `SUM(L${revenueStartRow}:L${revenueEndRow})`, feesCents)
  addSummaryTotal('DESPESAS, CUSTOS E COMPRAS LANÇADOS', `SUM(E${expenseStartRow}:E${expenseEndRow})`, expenseTotalCents)
  addSummaryTotal('SAÍDAS REALIZADAS', `SUM(E${outflowStartRow}:E${outflowEndRow})`, outflowTotalCents)

  const addTableHeader = (headers: string[]) => {
    const row = sheet.addRow(headers)
    styleHeader(row)
    return row
  }
  sheet.addRow([])
  addSectionTitle('Pedidos e receitas do período')
  addTableHeader([
    'Data',
    'Nº do pedido / documento',
    'Cliente / origem',
    'Tipo',
    'Item / descrição',
    'Quantidade',
    'Preço unitário',
    'Subtotal bruto do item',
    'Subtotal bruto do pedido',
    'Desconto',
    'Impostos',
    'Taxas',
  ])
  for (const [index, transaction] of eligibleRevenueRows.entries()) {
    const isRevenue = revenueTypes.includes(transaction.type)
    const direction = isRevenue ? 1 : -1
    const settled = Math.max(0, getSettledAmountCents(transaction))
    const grossCents = basis === 'cash'
      ? Math.round(transaction.grossAmountCents * settled / Math.max(transaction.amountCents, 1))
      : transaction.grossAmountCents
    const items = transaction.items?.length
      ? transaction.items
      : [{
        description: transaction.description,
        quantity: 1,
        unitPriceCents: transaction.grossAmountCents,
        discountCents: transaction.discountCents,
        taxCents: transaction.taxCents,
      }]
    const firstItemRow = sheet.rowCount + 1
    const lastItemRow = firstItemRow + items.length - 1
    const settlementRatio = basis === 'cash' ? settled / Math.max(transaction.amountCents, 1) : 1
    for (const [itemIndex, item] of items.entries()) {
      const rowNumber = sheet.rowCount + 1
      const row = sheet.addRow([
        new Date(`${transaction.date}T12:00:00`),
        transaction.documentNumber || transaction.description,
        transaction.counterpartyName || '—',
        TRANSACTION_TYPE_LABELS[transaction.type],
        item.description,
        item.quantity,
        item.unitPriceCents / 100,
        formulaCell(`ROUND(F${rowNumber}*G${rowNumber},2)`, Math.round(item.quantity * item.unitPriceCents) / 100),
        itemIndex === 0
          ? formulaCell(`ROUND(SUM(H${firstItemRow}:H${lastItemRow})*${direction * settlementRatio},2)`, direction * grossCents / 100)
          : null,
        itemIndex === 0 ? direction * transaction.discountCents / 100 : null,
        itemIndex === 0 ? direction * transaction.taxCents / 100 : null,
        itemIndex === 0 ? direction * transaction.feeCents / 100 : null,
      ])
      styleSummaryRow(row, (index + itemIndex) % 2 === 1)
      row.height = 30
      row.getCell(1).numFmt = dateFormat
      for (let column = 7; column <= 12; column += 1) {
        row.getCell(column).numFmt = moneyFormat
        row.getCell(column).alignment = { vertical: 'top', horizontal: 'right' }
      }
      row.getCell(6).numFmt = '0.####'
    }
  }
  if (!eligibleRevenueRows.length) {
    const row = sheet.addRow(['Nenhum pedido ou receita no período'])
    sheet.mergeCells(`A${row.number}:L${row.number}`)
    styleSummaryRow(row, false)
    row.getCell(1).font = { italic: true, color: { argb: 'FF68766F' } }
  }

  sheet.addRow([])
  addSectionTitle('Despesas, custos e compras lançados')
  const expenseHeader = addTableHeader(['Data', 'Descrição', 'Tipo', 'Categoria', 'Valor lançado'])
  sheet.mergeCells(`E${expenseHeader.number}:L${expenseHeader.number}`)
  for (const [index, transaction] of expenseRows.entries()) {
    const row = sheet.addRow([
      new Date(`${transaction.competenceDate}T12:00:00`),
      transaction.description,
      TRANSACTION_TYPE_LABELS[transaction.type],
      transaction.category || 'Sem categoria',
      Math.abs(transaction.amountCents) / 100,
    ])
    sheet.mergeCells(`E${row.number}:L${row.number}`)
    styleSummaryRow(row, index % 2 === 1)
    row.getCell(1).numFmt = dateFormat
    row.getCell(5).numFmt = moneyFormat
    row.getCell(5).alignment = { vertical: 'top', horizontal: 'right' }
  }
  if (!expenseRows.length) {
    const row = sheet.addRow(['Nenhuma despesa, custo ou compra no período'])
    sheet.mergeCells(`A${row.number}:L${row.number}`)
    styleSummaryRow(row, false)
    row.getCell(1).font = { italic: true, color: { argb: 'FF68766F' } }
  }

  sheet.addRow([])
  addSectionTitle('Saídas realizadas no período')
  const outflowHeader = addTableHeader(['Data', 'Descrição / pedido', 'Tipo', 'Categoria', 'Valor da saída'])
  sheet.mergeCells(`E${outflowHeader.number}:L${outflowHeader.number}`)
  for (const [index, { transaction, settlement }] of outflowRows.entries()) {
    const row = sheet.addRow([
      new Date(`${settlement.date}T12:00:00`),
      transaction.description,
      TRANSACTION_TYPE_LABELS[transaction.type],
      transaction.category || 'Sem categoria',
      settlement.amountCents / 100,
    ])
    sheet.mergeCells(`E${row.number}:L${row.number}`)
    styleSummaryRow(row, index % 2 === 1)
    row.getCell(1).numFmt = dateFormat
    row.getCell(5).numFmt = moneyFormat
    row.getCell(5).alignment = { vertical: 'top', horizontal: 'right' }
  }
  if (!outflowRows.length) {
    const row = sheet.addRow(['Nenhuma saída no período'])
    sheet.mergeCells(`A${row.number}:L${row.number}`)
    styleSummaryRow(row, false)
    row.getCell(1).font = { italic: true, color: { argb: 'FF68766F' } }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
