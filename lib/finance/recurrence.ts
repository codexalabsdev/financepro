import { toLocalDateKey } from './periods'

export type RecurrenceFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'

function recurrenceDate(start: Date, frequency: RecurrenceFrequency, intervalCount: number, occurrence: number): Date {
  const date = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  const interval = intervalCount * occurrence
  if (frequency === 'daily') date.setDate(date.getDate() + interval)
  if (frequency === 'weekly') date.setDate(date.getDate() + interval * 7)
  if (frequency === 'biweekly') date.setDate(date.getDate() + interval * 14)
  const monthCount: Partial<Record<RecurrenceFrequency, number>> = {
    monthly: 1,
    bimonthly: 2,
    quarterly: 3,
    semiannual: 6,
    annual: 12,
  }
  const months = monthCount[frequency]
  if (months) {
    const targetMonthIndex = start.getMonth() + interval * months
    const targetYear = start.getFullYear() + Math.floor(targetMonthIndex / 12)
    const targetMonth = targetMonthIndex % 12
    const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate()
    date.setFullYear(targetYear, targetMonth, Math.min(start.getDate(), lastDay))
  }
  return date
}

export function generateRecurrenceDates(
  startsOn: string,
  frequency: RecurrenceFrequency,
  intervalCount = 1,
  endsOn?: string,
  maxOccurrences = 500,
): string[] {
  if (!Number.isInteger(intervalCount) || intervalCount < 1) throw new RangeError('O intervalo da recorrência deve ser um inteiro positivo.')
  if (!Number.isInteger(maxOccurrences) || maxOccurrences < 1) throw new RangeError('O limite de ocorrências deve ser positivo.')
  const [year, month, day] = startsOn.split('-').map(Number)
  const start = new Date(year, month - 1, day)
  if (Number.isNaN(start.getTime()) || toLocalDateKey(start) !== startsOn) throw new RangeError('Data inicial inválida.')
  if (endsOn && endsOn < startsOn) throw new RangeError('A data final não pode anteceder a data inicial.')

  const dates: string[] = []
  for (let occurrence = 0; occurrence < maxOccurrences; occurrence += 1) {
    const next = toLocalDateKey(recurrenceDate(start, frequency, intervalCount, occurrence))
    if (endsOn && next > endsOn) break
    dates.push(next)
  }
  return dates
}
