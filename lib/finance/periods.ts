export type ReportPeriod = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual' | 'custom'
export type DateRange = { start: string; end: string }

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  daily: 'Diário',
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
  custom: 'Personalizado',
}

export function toLocalDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getPeriodRange(period: Exclude<ReportPeriod, 'custom'>, now = new Date()): DateRange {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = new Date(start)

  if (period === 'weekly') {
    const offsetFromMonday = (start.getDay() + 6) % 7
    start.setDate(start.getDate() - offsetFromMonday)
  } else if (period === 'biweekly') {
    start.setDate(start.getDate() <= 15 ? 1 : 16)
  } else if (period === 'monthly') {
    start.setDate(1)
  } else if (period === 'bimonthly') {
    start.setMonth(Math.floor(start.getMonth() / 2) * 2, 1)
  } else if (period === 'quarterly') {
    start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1)
  } else if (period === 'semiannual') {
    start.setMonth(Math.floor(start.getMonth() / 6) * 6, 1)
  } else if (period === 'annual') {
    start.setMonth(0, 1)
  }

  if (period === 'weekly') end.setDate(start.getDate() + 6)
  if (period === 'biweekly') end.setDate(start.getDate() === 1 ? 15 : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate())
  if (period === 'monthly') end.setMonth(start.getMonth() + 1, 0)
  if (period === 'bimonthly') end.setMonth(start.getMonth() + 2, 0)
  if (period === 'quarterly') end.setMonth(start.getMonth() + 3, 0)
  if (period === 'semiannual') end.setMonth(start.getMonth() + 6, 0)
  if (period === 'annual') end.setFullYear(start.getFullYear() + 1, 0, 0)

  return { start: toLocalDateKey(start), end: toLocalDateKey(end) }
}
