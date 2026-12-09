'use client'

import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartContainer, type ChartConfig } from '@/components/ui/chart'
import { calculateNetRevenueCents, formatBRL, isOperatingExpenseType, isRevenueType, summarizeTransactions, type Transaction, type TransactionType } from '@/lib/finance'

const chartConfig = {
  receita: { label: 'Receita', color: 'var(--chart-1)' },
  despesa: { label: 'Despesas', color: 'var(--chart-2)' },
  lucro: { label: 'Lucro', color: 'var(--chart-3)' },
  saldo: { label: 'Saldo acumulado', color: 'var(--chart-4)' },
  bruto: { label: 'Lucro bruto', color: 'var(--chart-1)' },
  operacional: { label: 'Resultado operacional', color: 'var(--chart-2)' },
} satisfies ChartConfig

const moneyTick = (value: number) => value >= 1000 ? `R$ ${(value / 1000).toFixed(0)} mil` : `R$ ${value.toFixed(0)}`

function EmptyChart({ title }: { title: string }) {
  return <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 px-6 text-center">
    <p className="text-sm font-medium text-foreground">{title}</p>
    <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">Os gráficos serão preenchidos quando houver movimentações reais no banco conectado.</p>
  </div>
}

export function RevenueChart({ rows }: { rows: Transaction[] }) {
  const data = useMemo(() => {
    const grouped = new Map<string, { date: string; receita: number; despesa: number }>()
    for (const row of rows) {
      const key = row.competenceDate
      const point = grouped.get(key) ?? { date: key, receita: 0, despesa: 0 }
      if (isRevenueType(row.type)) point.receita += calculateNetRevenueCents(row) / 100
      if (isOperatingExpenseType(row.type)) point.despesa += row.amountCents / 100
      if (row.type === 'sale') point.despesa += row.costCents / 100
      grouped.set(key, point)
    }
    return [...grouped.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-31)
  }, [rows])
  if (data.length === 0) return <EmptyChart title="Sem dados de receita e despesas" />
  return <ChartContainer config={chartConfig} className="h-56 w-full">
    <LineChart accessibilityLayer data={data} margin={{ left: 8, right: 12, top: 12 }}>
      <CartesianGrid vertical={false} strokeDasharray="4 4" />
      <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} />
      <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={moneyTick} />
      <Tooltip formatter={(value) => formatBRL(Number(value) * 100)} labelFormatter={(value) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR')} />
      <Line dataKey="receita" type="monotone" stroke="var(--color-receita)" strokeWidth={2} dot={false} />
      <Line dataKey="despesa" type="monotone" stroke="var(--color-despesa)" strokeWidth={2} dot={false} />
    </LineChart>
  </ChartContainer>
}

export function ProfitChart({ rows }: { rows: Transaction[] }) {
  const data = useMemo(() => {
    const dates = [...new Set(rows.map((row) => row.competenceDate))].sort()
    return dates.map((date) => {
      const summary = summarizeTransactions(rows.filter((row) => row.competenceDate === date), 'accrual')
      return { date, bruto: summary.grossProfitCents / 100, operacional: summary.operatingResultCents / 100, lucro: summary.netProfitCents / 100 }
    }).slice(-31)
  }, [rows])
  if (data.length === 0) return <EmptyChart title="Sem dados para calcular lucro" />
  return <ChartContainer config={chartConfig} className="h-56 w-full">
    <LineChart accessibilityLayer data={data} margin={{ left: 8, right: 12, top: 12 }}>
      <CartesianGrid vertical={false} strokeDasharray="4 4" />
      <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} />
      <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={moneyTick} />
      <Tooltip formatter={(value) => formatBRL(Number(value) * 100)} />
      <Line dataKey="bruto" type="monotone" stroke="var(--color-bruto)" strokeWidth={2} dot={false} />
      <Line dataKey="operacional" type="monotone" stroke="var(--color-operacional)" strokeWidth={2} dot={false} />
      <Line dataKey="lucro" type="monotone" stroke="var(--color-lucro)" strokeWidth={2} dot={false} />
    </LineChart>
  </ChartContainer>
}

function flowSign(type: TransactionType): number {
  if (['income', 'sale', 'investment_redemption', 'investment_income', 'capital_contribution'].includes(type)) return 1
  if (['expense', 'purchase', 'operating_cost', 'tax', 'investment_application', 'investment_contribution', 'refund', 'reversal'].includes(type)) return -1
  return 0
}

export function CashFlowChart({ rows }: { rows: Transaction[] }) {
  const data = useMemo(() => {
    const grouped = new Map<string, { date: string; entrada: number; saida: number }>()
    for (const row of rows) for (const settlement of row.settlements ?? []) {
      const point = grouped.get(settlement.date) ?? { date: settlement.date, entrada: 0, saida: 0 }
      const sign = flowSign(row.type) * (settlement.kind === 'refund' || settlement.kind === 'reversal' ? -1 : 1)
      if (sign > 0) point.entrada += settlement.amountCents / 100
      if (sign < 0) point.saida += settlement.amountCents / 100
      grouped.set(settlement.date, point)
    }
    return [...grouped.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-31)
  }, [rows])
  if (data.length === 0) return <EmptyChart title="Sem movimentações de caixa" />
  return <ChartContainer config={chartConfig} className="h-56 w-full">
    <BarChart accessibilityLayer data={data} margin={{ left: 8, right: 12, top: 12 }}>
      <CartesianGrid vertical={false} strokeDasharray="4 4" />
      <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} />
      <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={moneyTick} />
      <Tooltip formatter={(value) => formatBRL(Number(value) * 100)} />
      <Bar dataKey="entrada" fill="var(--color-receita)" radius={[4, 4, 0, 0]} />
      <Bar dataKey="saida" fill="var(--color-despesa)" radius={[4, 4, 0, 0]} />
    </BarChart>
  </ChartContainer>
}

export function BalanceChart({ rows }: { rows: Transaction[] }) {
  const data = useMemo(() => {
    const daily = new Map<string, number>()
    for (const row of rows) for (const settlement of row.settlements ?? []) {
      const sign = flowSign(row.type) * (settlement.kind === 'refund' || settlement.kind === 'reversal' ? -1 : 1)
      daily.set(settlement.date, (daily.get(settlement.date) ?? 0) + sign * settlement.amountCents)
    }
    let balance = 0
    return [...daily.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([date, flow]) => {
      balance += flow
      return { date, saldo: balance / 100 }
    }).slice(-31)
  }, [rows])
  if (data.length === 0) return <EmptyChart title="Saldo ainda indisponível" />
  return <ChartContainer config={chartConfig} className="h-56 w-full">
    <LineChart accessibilityLayer data={data} margin={{ left: 8, right: 12, top: 12 }}>
      <CartesianGrid vertical={false} strokeDasharray="4 4" />
      <XAxis dataKey="date" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} />
      <YAxis tickLine={false} axisLine={false} width={72} tickFormatter={moneyTick} />
      <Tooltip formatter={(value) => formatBRL(Number(value) * 100)} />
      <Line dataKey="saldo" type="monotone" stroke="var(--color-saldo)" strokeWidth={2} dot={false} />
    </LineChart>
  </ChartContainer>
}

export function ExpenseBreakdown({ rows }: { rows: Transaction[] }) {
  const data = useMemo(() => {
    const byCategory = rows.reduce<Record<string, number>>((totals, row) => {
      if (isOperatingExpenseType(row.type)) totals[row.category || 'Sem categoria'] = (totals[row.category || 'Sem categoria'] ?? 0) + row.amountCents / 100
      return totals
    }, {})
    return Object.entries(byCategory).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }, [rows])
  if (data.length === 0) return <EmptyChart title="Sem despesas para classificar" />
  const colors = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']
  return <ChartContainer config={chartConfig} className="h-56 w-full">
    <PieChart accessibilityLayer>
      <Tooltip formatter={(value) => formatBRL(Number(value) * 100)} />
      <Pie data={data} dataKey="value" nameKey="name" innerRadius={54} outerRadius={82} paddingAngle={3}>
        {data.map((entry, index) => <Cell key={entry.name} fill={colors[index % colors.length]} />)}
      </Pie>
    </PieChart>
  </ChartContainer>
}
