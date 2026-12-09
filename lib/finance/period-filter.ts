import { getOutstandingAmountCents, type AccountingBasis, type Transaction } from '@/lib/finance'

export function filterTransactionsByPeriod(
  transactions: Transaction[],
  start: string,
  end: string,
  basis: AccountingBasis,
): Transaction[] {
  return transactions.flatMap((transaction) => {
    if (basis === 'accrual') {
      return transaction.competenceDate >= start && transaction.competenceDate <= end ? [transaction] : []
    }

    const settlements = transaction.settlements.filter((settlement) => settlement.date >= start && settlement.date <= end)
    return settlements.length > 0
      ? [{ ...transaction, settlements, outstandingAmountCents: getOutstandingAmountCents(transaction) }]
      : []
  })
}
