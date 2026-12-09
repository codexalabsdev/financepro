'use client'

import { useMemo, useState } from 'react'
import { AppIcon, type AppIconName } from '@/components/ui/app-icon'
import { formatBRL, summarizeTransactions, type AccountingBasis, type Transaction } from '@/lib/finance'
import { getPeriodRange, REPORT_PERIOD_LABELS, type ReportPeriod } from '@/lib/finance/periods'
import { filterTransactionsByPeriod } from '@/lib/finance/period-filter'
import { BalanceChart, CashFlowChart, ExpenseBreakdown, ProfitChart, RevenueChart } from './finance-charts'
import type { FinancePage } from './finance-sidebar'

const presets = Object.keys(REPORT_PERIOD_LABELS) as ReportPeriod[]

function MetricCard({ label, value, note, icon }: { label: string; value: string; note: string; icon: AppIconName }) {
  return <article className="rounded-xl border border-border bg-card p-4 shadow-sm shadow-black/[0.02]">
    <div className="flex items-center justify-between gap-3"><p className="text-xs font-medium text-muted-foreground">{label}</p><span className="grid size-9 place-items-center rounded-lg bg-orange-50 text-orange-800"><AppIcon name={icon} size={17} /></span></div>
    <p className="mt-4 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
    <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>
  </article>
}

export function FinanceDashboard({ rows, onNavigate }: { rows: Transaction[]; onNavigate: (page: FinancePage) => void }) {
  const [period, setPeriod] = useState<ReportPeriod>('monthly')
  const [basis, setBasis] = useState<AccountingBasis>('cash')
  const defaultRange = getPeriodRange('monthly')
  const [start, setStart] = useState(defaultRange.start)
  const [end, setEnd] = useState(defaultRange.end)
  const periodRows = useMemo(() => filterTransactionsByPeriod(rows, start, end, basis), [rows, basis, start, end])
  const summary = useMemo(() => summarizeTransactions(periodRows, basis), [periodRows, basis])
  const shown = periodRows.length ? undefined : '—'

  function choosePeriod(value: ReportPeriod) {
    setPeriod(value)
    if (value !== 'custom') {
      const range = getPeriodRange(value)
      setStart(range.start)
      setEnd(range.end)
    }
  }

  return <section aria-labelledby="dashboard-title">
    <div className="welcome-row">
      <div><p className="eyebrow">GESTÃO FINANCEIRA</p><h1 id="dashboard-title">Visão geral</h1><p className="welcome-copy">Indicadores consolidados a partir dos seus registros financeiros.</p></div>
      <div className="page-actions">
        <button type="button" className="button button-outline" onClick={() => onNavigate('Relatórios')}><AppIcon name="download" size={15} /> Relatórios</button>
        <button type="button" className="button button-primary" onClick={() => onNavigate('Movimentações')}><AppIcon name="plus" size={16} /> Novo lançamento</button>
      </div>
    </div>

    <section className="overview-section" aria-label="Filtros do dashboard">
      <div className="section-heading flex-wrap">
        <div><h2>Resumo financeiro</h2><p>Selecione o período e o critério de reconhecimento.</p></div>
        <div className="period-tools flex-wrap">
          <div className="basis-toggle" role="group" aria-label="Critério de apuração">
            <button type="button" className={basis === 'cash' ? 'selected' : ''} aria-pressed={basis === 'cash'} onClick={() => setBasis('cash')}>Caixa</button>
            <button type="button" className={basis === 'accrual' ? 'selected' : ''} aria-pressed={basis === 'accrual'} onClick={() => setBasis('accrual')}>Competência</button>
          </div>
          <label className="period-control"><AppIcon name="calendar" size={15} /><span className="sr-only">Período</span><select value={period} onChange={(event) => choosePeriod(event.target.value as ReportPeriod)}>{presets.map((key) => <option key={key} value={key}>{REPORT_PERIOD_LABELS[key]}</option>)}</select></label>
        </div>
      </div>
      {period === 'custom' && <div className="custom-dates"><label>De <input type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label><label>Até <input type="date" value={end} onChange={(event) => setEnd(event.target.value)} /></label></div>}
      <p className="mb-3 text-right text-[11px] text-muted-foreground">{new Date(`${start}T12:00:00`).toLocaleDateString('pt-BR')} – {new Date(`${end}T12:00:00`).toLocaleDateString('pt-BR')}</p>
      <div className="stats-grid">
        <MetricCard label="Faturamento bruto" value={shown ?? formatBRL(summary.grossRevenueCents)} note="Entradas e vendas registradas" icon="arrowDown" />
        <MetricCard label="Receita líquida" value={shown ?? formatBRL(summary.netRevenueCents)} note="Após descontos, impostos e taxas" icon="coins" />
        <MetricCard label="Entradas realizadas" value={shown ?? formatBRL(summary.cashInCents)} note="Recebimentos efetivados" icon="arrowDown" />
        <MetricCard label="Saídas realizadas" value={shown ?? formatBRL(summary.cashOutCents)} note="Pagamentos efetivados" icon="arrowTrendUp" />
        <MetricCard label="Custos" value={shown ?? formatBRL(summary.costOfSalesCents + summary.operatingCostsCents)} note="Custos de venda e operação" icon="arrowTrendUp" />
        <MetricCard label="Despesas" value={shown ?? formatBRL(summary.expensesCents)} note="Despesas administrativas e tributos" icon="arrowTrendDown" />
        <MetricCard label="Lucro bruto" value={shown ?? formatBRL(summary.grossProfitCents)} note="Receita líquida menos custos de venda" icon="chart" />
        <MetricCard label="Lucro líquido gerencial" value={shown ?? formatBRL(summary.netProfitCents)} note="Resultado operacional e financeiro" icon="wallet" />
        <MetricCard label="Margem de lucro" value={periodRows.length && !summary.uncostedSalesCount ? `${summary.marginPercent.toFixed(1)}%` : '—'} note={summary.uncostedSalesCount ? 'Informe o custo dos itens vendidos para calcular a margem' : 'Lucro líquido sobre faturamento bruto'} icon="chart" />
        <MetricCard label="Investido no período" value={shown ?? formatBRL(summary.investmentApplicationsCents)} note="Aplicações e aportes" icon="wallet" />
      </div>
    </section>

    <div className="charts-grid">
      <section className="panel p-4" aria-labelledby="revenue-chart-title"><div className="panel-heading mb-4"><div><h2 id="revenue-chart-title">Faturamento x despesas</h2><p>Comparativo conforme o critério selecionado</p></div></div><RevenueChart rows={periodRows} /></section>
      <section className="panel p-4" aria-labelledby="profit-chart-title"><div className="panel-heading mb-4"><div><h2 id="profit-chart-title">Evolução do lucro</h2><p>Lucro bruto, operacional e líquido</p></div></div><ProfitChart rows={periodRows} /></section>
      <section className="panel p-4" aria-labelledby="cash-chart-title"><div className="panel-heading mb-4"><div><h2 id="cash-chart-title">Entradas x saídas</h2><p>Movimentações de caixa efetivadas</p></div></div><CashFlowChart rows={periodRows} /></section>
      <section className="panel p-4" aria-labelledby="expense-chart-title"><div className="panel-heading mb-4"><div><h2 id="expense-chart-title">Despesas por categoria</h2><p>Participação de cada categoria no total</p></div></div><ExpenseBreakdown rows={periodRows} /></section>
      <section className="panel p-4" aria-labelledby="balance-chart-title"><div className="panel-heading mb-4"><div><h2 id="balance-chart-title">Evolução do saldo</h2><p>Caixa acumulado sem transferências internas</p></div></div><BalanceChart rows={periodRows} /></section>
    </div>

    <div className="quick-stats mt-4">
      <div><span className="quick-icon"><AppIcon name="arrowLeftRight" size={16} /></span><span><small>Transferências internas</small><strong>{periodRows.length ? formatBRL(summary.transfersCents) : '—'} <em>fora do resultado operacional</em></strong></span></div>
      <div><span className="quick-icon receivable"><AppIcon name="arrowDown" size={16} /></span><span><small>Contas pendentes</small><strong>{periodRows.length ? formatBRL(summary.pendingReceivablesCents + summary.pendingPayablesCents) : '—'} <em>no período selecionado</em></strong></span></div>
      <div><span className="quick-icon transfer"><AppIcon name="wallet" size={16} /></span><span><small>Saldo financeiro</small><strong>— <em>depende do saldo inicial das contas</em></strong></span></div>
      <button type="button" className="quick-link" onClick={() => onNavigate('Movimentações')}>Ver movimentações <AppIcon name="arrowUpRight" size={14} /></button>
    </div>
  </section>
}
