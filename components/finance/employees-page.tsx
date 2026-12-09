'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AppIcon } from '@/components/ui/app-icon'
import { formatBRL, parseMoneyToCents, type Employee, type PayrollRecord } from '@/lib/finance'
import type { EmployeeInput, FinanceAccount, FinanceRepository } from '@/lib/data/finance-repository'
import { getErrorMessage, isMissingDatabaseObject } from '@/lib/supabase/errors'

function currentMonth(): string {
  return new Date().toLocaleDateString('en-CA').slice(0, 7)
}

function moneyInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',')
}

const paymentFrequencyLabels: Record<Employee['paymentFrequency'], string> = {
  daily: 'Diário',
  weekly: 'Semanal',
  biweekly: 'Quinzenal',
  monthly: 'Mensal',
  bimonthly: 'Bimestral',
  quarterly: 'Trimestral',
  semiannual: 'Semestral',
  annual: 'Anual',
}

export function EmployeesPage({ organizationId, repository, accounts, onTransactionsChanged }: {
  organizationId: string
  repository: FinanceRepository
  accounts: FinanceAccount[]
  onTransactionsChanged: () => void
}) {
  const [employees, setEmployees] = useState<Employee[]>([])
  const [payroll, setPayroll] = useState<PayrollRecord[]>([])
  const [employeeToEdit, setEmployeeToEdit] = useState<Employee | null>(null)
  const [employeeDialogOpen, setEmployeeDialogOpen] = useState(false)
  const [payrollEmployee, setPayrollEmployee] = useState<Employee | null>(null)
  const [payrollMessage, setPayrollMessage] = useState('')
  const payrollDialogRef = useRef<HTMLDialogElement>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    setLoading(true)
    setMessage('')
    try {
      const [nextEmployees, nextPayroll] = await Promise.all([
        repository.listEmployees(organizationId),
        repository.listPayrollRecords(organizationId),
      ])
      setEmployees(nextEmployees)
      setPayroll(nextPayroll)
    } catch (error) {
      const detail = getErrorMessage(error, 'Não foi possível carregar funcionários e folha.')
      setMessage(isMissingDatabaseObject(error) ? 'A folha ainda não está habilitada neste banco. Aplique as migrations 016 e 017 para liberar cadastro e pagamentos.' : detail)
    } finally {
      setLoading(false)
    }
  }, [organizationId, repository])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const dialog = payrollDialogRef.current
    if (!dialog) return
    if (payrollEmployee && !dialog.open) dialog.showModal()
    if (!payrollEmployee && dialog.open) dialog.close()
  }, [payrollEmployee])

  async function saveEmployee(input: EmployeeInput) {
    setSaving(true)
    setMessage('')
    try {
      await repository.saveEmployee(organizationId, input)
      setEmployeeToEdit(null)
      setEmployeeDialogOpen(false)
      await refresh()
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar o funcionário.'))
      throw error
    } finally {
      setSaving(false)
    }
  }

  async function createPayroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!payrollEmployee) return
    const formData = new FormData(event.currentTarget)
    const additions = parseMoneyToCents(String(formData.get('additions') ?? ''))
    const deductions = parseMoneyToCents(String(formData.get('deductions') ?? ''))
    const period = String(formData.get('period') ?? '')
    const accountName = String(formData.get('account') ?? '').trim()
    const paymentDate = String(formData.get('paymentDate') ?? '')
    if (additions === null || deductions === null) {
      setPayrollMessage('Informe adicionais e descontos com até duas casas decimais.')
      return
    }
    if (!/^\d{4}-\d{2}$/.test(period)) {
      setPayrollMessage('Informe um mês válido para a folha.')
      return
    }
    if (payrollEmployee.paymentDay === null && (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || !paymentDate.startsWith(`${period}-`))) {
      setPayrollMessage('Escolha uma data de pagamento dentro da competência selecionada.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      await repository.createSalaryPayment(organizationId, payrollEmployee.id, period, additions, deductions, accountName, paymentDate || undefined)
      setPayrollEmployee(null)
      await Promise.all([refresh(), Promise.resolve(onTransactionsChanged())])
    } catch (error) {
      const detail = getErrorMessage(error, 'Não foi possível lançar o salário.')
      setPayrollMessage(isMissingDatabaseObject(error) ? 'A folha ainda não está habilitada neste banco. Aplique as migrations 016 e 017 para liberar cadastro e pagamentos.' : detail)
    } finally {
      setSaving(false)
    }
  }

  return <section aria-labelledby="employees-title">
    <div className="welcome-row">
      <div><p className="eyebrow">EQUIPE E FOLHA</p><h1 id="employees-title">Funcionários</h1><p className="welcome-copy">Cadastre salários mensais e registre cada competência como custo operacional.</p></div>
      <button type="button" className="button button-primary" onClick={() => { setEmployeeToEdit(null); setEmployeeDialogOpen(true) }}><AppIcon name="plus" size={16} /> Novo funcionário</button>
    </div>
    {message && <p role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{message}</p>}
    <section className="panel mb-5 overflow-hidden" aria-labelledby="employee-list-title">
      <div className="panel-heading border-b border-border p-4"><div><h2 id="employee-list-title">Cadastro da equipe</h2><p>Salário, cargo, dia previsto de pagamento e situação.</p></div></div>
      {loading ? <p className="p-5 text-sm text-muted-foreground">Carregando funcionários…</p> : employees.length ? <div className="table-scroll"><table><thead><tr><th>Funcionário</th><th>Cargo</th><th>Salário</th><th>Periodicidade</th><th>Pagamento</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
        {employees.map((employee) => <tr key={employee.id}><td>{employee.name}</td><td>{employee.jobTitle || '—'}</td><td>{formatBRL(employee.monthlySalaryCents)}</td><td>{paymentFrequencyLabels[employee.paymentFrequency]}</td><td>{employee.paymentDay === null ? 'Data variável' : `Dia ${employee.paymentDay}`}</td><td>{employee.isActive ? 'Ativo' : 'Inativo'}</td><td><div className="flex gap-3"><button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline" onClick={() => { setEmployeeToEdit(employee); setEmployeeDialogOpen(true) }}><AppIcon name="pencil" size={13} /> Editar</button>{employee.isActive && <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline" onClick={() => { setPayrollEmployee(employee); setMessage(''); setPayrollMessage('') }}><AppIcon name="wallet" size={13} /> Lançar salário</button>}</div></td></tr>)}
      </tbody></table></div> : <p className="p-5 text-sm text-muted-foreground">Nenhum funcionário cadastrado.</p>}
    </section>

    <section className="panel overflow-hidden" aria-labelledby="payroll-list-title">
      <div className="panel-heading border-b border-border p-4"><div><h2 id="payroll-list-title">Lançamentos da folha</h2><p>Histórico mensal; cada lançamento cria uma despesa operacional pendente.</p></div></div>
      {payroll.length ? <div className="table-scroll"><table><thead><tr><th>Competência</th><th>Funcionário</th><th>Data de pagamento</th><th>Salário base</th><th>Adicionais</th><th>Descontos</th><th className="align-right">Líquido</th></tr></thead><tbody>
        {payroll.map((record) => <tr key={record.id}><td>{new Date(`${record.periodStart}T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</td><td>{record.employeeName}</td><td>{new Date(`${record.paymentDate}T12:00:00`).toLocaleDateString('pt-BR')}</td><td>{formatBRL(record.baseAmountCents)}</td><td>{formatBRL(record.additionsCents)}</td><td>{formatBRL(record.deductionsCents)}</td><td className="align-right">{formatBRL(record.netAmountCents)}</td></tr>)}
      </tbody></table></div> : <p className="p-5 text-sm text-muted-foreground">Ainda não há salários lançados.</p>}
      <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Folha simples, sem cálculo de encargos legais. Os pagamentos aparecem em Movimentações e nos relatórios como custo operacional.</p>
    </section>

    {employeeDialogOpen && <EmployeeDialog employee={employeeToEdit} saving={saving} onClose={() => setEmployeeDialogOpen(false)} onSave={saveEmployee} />}
    {payrollEmployee && <dialog ref={payrollDialogRef} className="transaction-dialog" aria-labelledby="payroll-dialog-title" onClose={() => setPayrollEmployee(null)} onCancel={(event) => { event.preventDefault(); setPayrollEmployee(null) }}>
      <section className="transaction-modal">
        <div className="modal-head"><div><p className="eyebrow">FOLHA MENSAL</p><h2 id="payroll-dialog-title">Lançar salário</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={() => setPayrollEmployee(null)}><AppIcon name="close" size={17} /></button></div>
        <p className="mb-4 text-sm text-muted-foreground">{payrollEmployee.name} · salário base {formatBRL(payrollEmployee.monthlySalaryCents)}</p>
        <form className="transaction-form" onSubmit={(event) => void createPayroll(event)}>
          <label>Competência<input name="period" type="month" defaultValue={currentMonth()} required /></label>
          {payrollEmployee.paymentDay === null && <label>Data prevista de pagamento<input name="paymentDate" type="date" required /></label>}
          <div className="form-row"><label>Adicionais (R$)<input name="additions" inputMode="decimal" defaultValue="0,00" required /></label><label>Descontos (R$)<input name="deductions" inputMode="decimal" defaultValue="0,00" required /></label></div>
          <label>Conta financeira<select name="account" defaultValue=""><option value="">Não vinculada</option>{accounts.filter((account) => account.isActive).map((account) => <option key={account.id} value={account.name}>{account.name}</option>)}</select></label>
          {payrollMessage && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">{payrollMessage}</p>}
          <div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setPayrollEmployee(null)} disabled={saving}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Lançando…' : 'Criar lançamento'}</button></div>
        </form>
      </section>
    </dialog>}
  </section>
}

function EmployeeDialog({ employee, saving, onClose, onSave }: {
  employee: Employee | null
  saving: boolean
  onClose: () => void
  onSave: (input: EmployeeInput) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [message, setMessage] = useState('')
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const monthlySalaryCents = parseMoneyToCents(String(formData.get('salary') ?? ''))
    const rawPaymentDay = String(formData.get('paymentDay') ?? '')
    const paymentDay = rawPaymentDay ? Number(rawPaymentDay) : null
    if (monthlySalaryCents === null || (paymentDay !== null && (!Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 28))) {
      setMessage('Informe um salário válido e um dia fixo entre 1 e 28, ou selecione pagamento variável.')
      return
    }
    try {
      await onSave({
        id: employee?.id,
        name: String(formData.get('name') ?? ''),
        jobTitle: String(formData.get('jobTitle') ?? ''),
        monthlySalaryCents,
        hireDate: String(formData.get('hireDate') ?? '') || undefined,
        paymentDay,
        paymentFrequency: String(formData.get('paymentFrequency') ?? 'monthly') as Employee['paymentFrequency'],
        isActive: formData.get('isActive') === 'on',
        notes: String(formData.get('notes') ?? ''),
      })
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível salvar o funcionário.'))
    }
  }
  return <dialog ref={dialogRef} className="transaction-dialog" aria-labelledby="employee-dialog-title" onClose={onClose} onCancel={(event) => { event.preventDefault(); onClose() }}>
    <section className="transaction-modal">
      <div className="modal-head"><div><p className="eyebrow">CADASTRO DA EQUIPE</p><h2 id="employee-dialog-title">{employee?.id ? 'Editar funcionário' : 'Novo funcionário'}</h2></div><button type="button" className="icon-button" aria-label="Fechar" onClick={onClose}><AppIcon name="close" size={17} /></button></div>
      <form className="transaction-form" onSubmit={(event) => void submit(event)}>
        <label>Nome<input name="name" defaultValue={employee?.name} maxLength={180} required /></label>
        <label>Cargo<input name="jobTitle" defaultValue={employee?.jobTitle} maxLength={120} /></label>
        <div className="form-row"><label>Salário por período (R$)<input name="salary" inputMode="decimal" defaultValue={employee ? moneyInput(employee.monthlySalaryCents) : ''} placeholder="0,00" required /></label><label>Periodicidade<select name="paymentFrequency" defaultValue={employee?.paymentFrequency ?? 'monthly'}>{Object.entries(paymentFrequencyLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
        <label>Pagamento<select name="paymentDay" defaultValue={employee ? employee.paymentDay?.toString() ?? '' : '5'}><option value="">Sem dia fixo</option>{Array.from({ length: 28 }, (_, index) => index + 1).map((day) => <option key={day} value={day}>{`Dia ${day}`}</option>)}</select></label>
        <label>Data de admissão<input name="hireDate" type="date" defaultValue={employee?.hireDate} /></label>
        <label className="inline-flex items-center gap-2"><input name="isActive" type="checkbox" defaultChecked={employee?.isActive ?? true} /> Ativo para novos lançamentos de salário</label>
        <label>Observações<textarea name="notes" rows={2} defaultValue={employee?.notes} maxLength={2000} /></label>
        {message && <p role="alert" className="text-xs text-rose-800">{message}</p>}
        <div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose} disabled={saving}>Cancelar</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar funcionário'}</button></div>
      </form>
    </section>
  </dialog>
}
