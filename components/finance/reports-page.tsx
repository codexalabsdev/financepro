'use client'

import { useMemo, useState } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import { formatBRL, getPreviousPeriodRange, percentChange, summarizeTransactions, type AccountingBasis, type Transaction } from '@/lib/finance'
import { getPeriodRange, REPORT_PERIOD_LABELS, type ReportPeriod } from '@/lib/finance/periods'
import { filterTransactionsByPeriod } from '@/lib/finance/period-filter'
import { exportFinancialSummaryWorkbook, exportFinancialWorkbook } from '@/lib/finance/export-xlsx'
import { BalanceChart, CashFlowChart, ExpenseBreakdown, ProfitChart } from './finance-charts'

const periods = Object.keys(REPORT_PERIOD_LABELS) as ReportPeriod[]

type ReportMetric = { label: string; current: number; previous: number; percentage?: boolean }

async function captureReportCharts(): Promise<Array<{ name: string; base64: string }>> {
  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-report-chart]'))
  const images = await Promise.all(sections.map(async (section) => {
    const svg = section.querySelector('svg')
    if (!svg) return null
    try {
      const clone = svg.cloneNode(true) as SVGSVGElement
      const chart = section.querySelector<HTMLElement>('[data-chart]')
      const computed = chart ? getComputedStyle(chart) : null
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      style.textContent = ['receita', 'despesa', 'lucro', 'saldo', 'bruto', 'operacional'].map((key) => `:root{--color-${key}:${computed?.getPropertyValue(`--color-${key}`).trim() || '#c45100'}}`).join('')
      clone.insertBefore(style, clone.firstChild)
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      const size = svg.getBoundingClientRect()
      const width = Math.max(600, Math.ceil(size.width * 2))
      const height = Math.max(320, Math.ceil(size.height * 2))
      clone.setAttribute('width', String(width))
      clone.setAttribute('height', String(height))
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }))
      try {
        const image = new Image()
        image.crossOrigin = 'anonymous'
        image.src = url
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Falha ao renderizar gráfico')) })
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Canvas indisponível')
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
        context.drawImage(image, 0, 0, width, height)
        return { name: section.dataset.reportChart ?? 'Série financeira', base64: canvas.toDataURL('image/png') }
      } finally {
        URL.revokeObjectURL(url)
      }
    } catch {
      return null
    }
  }))
  return images.filter((image): image is { name: string; base64: string } => image !== null)
}

export function ReportsPage({ rows }: { rows: Transaction[] }) {
  const [period, setPeriod] = useState<ReportPeriod>('monthly')
  const [basis, setBasis] = useState<AccountingBasis>('accrual')
  const rangeDefault = getPeriodRange('monthly')
  const [start, setStart] = useState(rangeDefault.start)
  const [end, setEnd] = useState(rangeDefault.end)
  const [exporting, setExporting] = useState<'full' | 'summary' | null>(null)
  const [exportMessage, setExportMessage] = useState('')
  const dataRows = useMemo(() => filterTransactionsByPeriod(rows, start, end, basis), [rows, start, end, basis])
  const previousRange = useMemo(() => getPreviousPeriodRange(start, end), [start, end])
  const previousRows = useMemo(() => filterTransactionsByPeriod(rows, previousRange.start, previousRange.end, basis), [rows, previousRange, basis])
  const current = useMemo(() => summarizeTransactions(dataRows, basis), [dataRows, basis])
  const previous = useMemo(() => summarizeTransactions(previousRows, basis), [previousRows, basis])
  const metrics: ReportMetric[] = [
    { label: 'Faturamento bruto', current: current.grossRevenueCents, previous: previous.grossRevenueCents },
    { label: 'Receita líquida', current: current.netRevenueCents, previous: previous.netRevenueCents },
    { label: 'Entradas realizadas', current: current.cashInCents, previous: previous.cashInCents },
    { label: 'Saídas realizadas', current: current.cashOutCents, previous: previous.cashOutCents },
    { label: 'Custos de vendas', current: current.costOfSalesCents, previous: previous.costOfSalesCents },
    { label: 'Custos operacionais', current: current.operatingCostsCents, previous: previous.operatingCostsCents },
    { label: 'Despesas administrativas e tributos', current: current.expensesCents, previous: previous.expensesCents },
    { label: 'Lucro bruto', current: current.grossProfitCents, previous: previous.grossProfitCents },
    { label: 'Resultado operacional', current: current.operatingResultCents, previous: previous.operatingResultCents },
    { label: 'Lucro líquido gerencial', current: current.netProfitCents, previous: previous.netProfitCents },
    { label: 'Margem de lucro', current: current.marginPercent, previous: previous.marginPercent, percentage: true },
    { label: 'Aplicações em investimentos', current: current.investmentApplicationsCents, previous: previous.investmentApplicationsCents },
    { label: 'Rendimentos de investimentos', current: current.investmentIncomeCents, previous: previous.investmentIncomeCents },
    { label: 'Aportes de capital', current: current.capitalContributionsCents, previous: previous.capitalContributionsCents },
    { label: 'Resgates', current: current.investmentRedemptionsCents, previous: previous.investmentRedemptionsCents },
  ]

  function changePeriod(next: ReportPeriod) {
    setPeriod(next)
    if (next === 'custom') {
      const daily = getPeriodRange('daily')
      setStart(daily.start)
      setEnd(daily.end)
    } else {
      const range = getPeriodRange(next)
      setStart(range.start)
      setEnd(range.end)
    }
  }

  async function handleExport(format: 'full' | 'summary') {
    setExporting(format)
    setExportMessage('')
    try {
      const chartImages = format === 'full' ? await captureReportCharts() : []
      const blob = format === 'summary'
        ? await exportFinancialSummaryWorkbook(dataRows, start, end, basis)
        : await exportFinancialWorkbook(dataRows, start, end, basis, chartImages)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `relatorio${format === 'summary' ? '-resumo' : ''}-${start}-${end}.xlsx`
      link.click()
      URL.revokeObjectURL(url)
      const label = format === 'summary' ? 'Resumo' : 'Planilha'
      setExportMessage(dataRows.length ? `${label} gerado${format === 'summary' ? '' : 'a'}.` : `${label} vazio${format === 'summary' ? '' : 'a'} gerado${format === 'summary' ? '' : 'a'} com os cabeçalhos e o período selecionado; nenhum dado financeiro foi incluído.`)
    } catch {
      setExportMessage('Não foi possível gerar a planilha. Tente novamente após atualizar a página.')
    } finally {
      setExporting(null)
    }
  }

  return <section aria-labelledby="reports-title">
    <div className="welcome-row"><div><p className="eyebrow">ANÁLISE FINANCEIRA</p><h1 id="reports-title">Relatórios</h1><p className="welcome-copy">Demonstrativos, comparativos e exportação do período selecionado.</p></div><div className="flex flex-wrap gap-2"><button type="button" className="button button-outline" onClick={() => handleExport('summary')} disabled={exporting !== null}><AppIcon name="fileExcel" size={16} /> {exporting === 'summary' ? 'Gerando resumo…' : 'Exportar resumo'}</button><button type="button" className="button button-primary" onClick={() => handleExport('full')} disabled={exporting !== null}><AppIcon name="fileExcel" size={16} /> {exporting === 'full' ? 'Gerando…' : 'Exportar Excel'}</button></div></div>

    <section className="panel mb-5 p-4" aria-label="Filtros do relatório">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex flex-col gap-2"><span className="text-xs font-semibold text-foreground">Período do relatório</span><div className="flex flex-wrap gap-1.5" role="group" aria-label="Intervalo do relatório">{periods.map((key) => <button key={key} type="button" aria-pressed={period === key} className={`rounded-lg border px-3 py-2 text-xs transition ${period === key ? 'border-primary bg-orange-50 font-semibold text-primary' : 'border-border bg-card text-muted-foreground hover:bg-muted'}`} onClick={() => changePeriod(key)}>{REPORT_PERIOD_LABELS[key]}</button>)}</div></div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="basis-toggle" role="group" aria-label="Critério de apuração">
            <button type="button" aria-pressed={basis === 'cash'} className={basis === 'cash' ? 'selected' : ''} onClick={() => setBasis('cash')}>Caixa</button>
            <button type="button" aria-pressed={basis === 'accrual'} className={basis === 'accrual' ? 'selected' : ''} onClick={() => setBasis('accrual')}>Competência</button>
          </div>
          {period === 'custom' && <>
            <button type="button" className="button button-outline" onClick={() => { const today = getPeriodRange('daily'); setStart(today.start); setEnd(today.end) }}>Filtrar um dia</button>
            <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">De<input className="rounded-md border border-border bg-card px-2 py-2 text-foreground" type="date" value={start} max={end || undefined} onChange={(event) => { setStart(event.target.value); if (event.target.value > end) setEnd(event.target.value) }} /></label>
            <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">Até<input className="rounded-md border border-border bg-card px-2 py-2 text-foreground" type="date" value={end} min={start || undefined} onChange={(event) => setEnd(event.target.value)} /></label>
          </>}
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{new Date(`${start}T12:00:00`).toLocaleDateString('pt-BR')} a {new Date(`${end}T12:00:00`).toLocaleDateString('pt-BR')} · {basis === 'cash' ? 'caixa' : 'competência'}</p>
    </section>

    {exportMessage && <p role="status" className="mb-4 rounded-lg border border-border bg-card px-4 py-3 text-xs text-muted-foreground">{exportMessage}</p>}
    {current.uncostedSalesCount > 0 && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">A margem foi ocultada porque {current.uncostedSalesCount} venda(s) não têm custo unitário completo. Informe o custo padrão no catálogo ou revise os itens vendidos.</p>}
    <div className="stats-grid mb-5"><ReportTile title="Receita líquida" value={dataRows.length ? formatBRL(current.netRevenueCents) : '—'} /><ReportTile title="Resultado operacional" value={dataRows.length ? formatBRL(current.operatingResultCents) : '—'} /><ReportTile title="Margem" value={dataRows.length && !current.uncostedSalesCount ? `${current.marginPercent.toFixed(1)}%` : '—'} /><ReportTile title="Fluxo líquido" value={dataRows.length ? formatBRL(current.netCashFlowCents) : '—'} /></div>

    <div className="charts-grid mb-5"><section className="panel p-4" data-report-chart="Resultado"><div className="panel-heading mb-4"><div><h2>Faturamento e resultado</h2><p>Série histórica do período</p></div></div><ProfitChart rows={dataRows} /></section><section className="panel p-4" data-report-chart="Fluxo de caixa"><div className="panel-heading mb-4"><div><h2>Entradas e saídas</h2><p>Fluxo de caixa realizado</p></div></div><CashFlowChart rows={dataRows} /></section><section className="panel p-4" data-report-chart="Despesas por categoria"><div className="panel-heading mb-4"><div><h2>Composição das despesas</h2><p>Distribuição por categoria</p></div></div><ExpenseBreakdown rows={dataRows} /></section><section className="panel p-4" data-report-chart="Evolução do saldo"><div className="panel-heading mb-4"><div><h2>Evolução do saldo</h2><p>Fluxo acumulado, sem transferências internas</p></div></div><BalanceChart rows={dataRows} /></section><section className="panel flex min-h-72 flex-col justify-between p-5"><div><h2 className="text-sm font-semibold text-foreground">Comparação com período anterior</h2><p className="mt-1 text-xs text-muted-foreground">Variações calculadas com o mesmo critério e duração.</p></div><div className="mt-4 divide-y divide-border">{metrics.slice(0, 5).map((item) => { const change = percentChange(item.current, item.previous); const positive = change !== null && change >= 0; return <div key={item.label} className="flex items-center justify-between gap-3 py-2.5"><span className="text-xs text-muted-foreground">{item.label}</span><span className={`inline-flex items-center gap-1 text-xs font-semibold ${dataRows.length === 0 ? 'text-muted-foreground' : positive ? 'text-emerald-700' : 'text-rose-700'}`}>{dataRows.length === 0 ? null : positive ? <AppIcon name="arrowTrendUp" size={14} /> : <AppIcon name="arrowTrendDown" size={14} />}{dataRows.length === 0 || change === null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(1)}%`}</span></div> })}</div></section></div>

    <section className="panel overflow-hidden" aria-labelledby="report-table-title"><div className="panel-heading border-b border-border p-4"><div><h2 id="report-table-title">Demonstrativo consolidado</h2><p>Valores e diferenças absolutas do período.</p></div><AppIcon name="download" size={17} className="text-muted-foreground" /></div><div className="table-scroll"><table><thead><tr><th>Indicador</th><th className="align-right">Período atual</th><th className="align-right">Período anterior</th><th className="align-right">Diferença</th><th className="align-right">Variação</th></tr></thead><tbody>{metrics.map((item) => { const absolute = item.current - item.previous; const change = percentChange(item.current, item.previous); const display = (value: number) => item.percentage ? `${value.toFixed(1)}%` : formatBRL(value); const marginUnavailable = item.label === 'Margem de lucro' && (current.uncostedSalesCount > 0 || previous.uncostedSalesCount > 0); return <tr key={item.label}><td className="font-medium text-foreground">{item.label}</td><td className="align-right">{dataRows.length && !marginUnavailable ? display(item.current) : '—'}</td><td className="align-right">{dataRows.length && !marginUnavailable ? display(item.previous) : '—'}</td><td className="align-right">{dataRows.length && !marginUnavailable ? display(absolute) : '—'}</td><td className="align-right">{dataRows.length && !marginUnavailable ? change === null ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(1)}%` : '—'}</td></tr> })}</tbody></table></div>
    <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground"><span className="inline-flex items-center gap-2"><AppIcon name="download" size={14} /> As planilhas são editáveis: o relatório completo recalcula os indicadores pela aba Movimentações; o resumo atualiza bruto, descontos, taxas, despesas e saídas.</span></div>
    </section>
  </section>
}

function ReportTile({ title, value }: { title: string; value: string }) {
  return <article className="rounded-xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{title}</p><p className="mt-3 text-xl font-semibold text-foreground">{value}</p><p className="mt-1 text-[11px] text-muted-foreground">No período selecionado</p></article>
}
