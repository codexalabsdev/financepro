'use client'

import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { getErrorMessage } from '@/lib/supabase/errors'
import { ThemeToggle } from '@/components/theme-toggle'

export function AuthScreen({ client }: { client: SupabaseClient<Database> }) {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setMessage('')

    try {
      const result = mode === 'sign-in'
        ? await client.auth.signInWithPassword({ email, password })
        : await client.auth.signUp({ email, password })

      if (result.error) {
        setMessage(result.error.message)
      } else if (mode === 'sign-up' && !result.data.session) {
        setMessage('Conta criada. Confirme o endereço de e-mail para entrar.')
      }
    } catch (error) {
      setMessage(getErrorMessage(error, 'Não foi possível acessar sua conta.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <div className="fixed right-4 top-4 z-10"><ThemeToggle /></div>
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm">
        <p className="eyebrow">FINORA</p>
        <h1 className="mt-2 text-2xl font-semibold text-foreground">{mode === 'sign-in' ? 'Entrar na sua conta' : 'Criar uma conta'}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Acesse os dados financeiros da sua organização.</p>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-foreground">
            E-mail
            <input className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </label>
          <label className="block text-sm font-medium text-foreground">
            Senha
            <input className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm" type="password" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required />
          </label>
          {message && <p role="status" className="rounded-lg border border-border bg-muted/50 p-3 text-sm text-foreground">{message}</p>}
          <button type="submit" className="button button-primary w-full justify-center" disabled={saving}>{saving ? 'Aguarde…' : mode === 'sign-in' ? 'Entrar' : 'Criar conta'}</button>
        </form>

        <p className="mt-5 text-center text-sm text-muted-foreground">
          {mode === 'sign-in' ? 'Ainda não tem uma conta?' : 'Já tem uma conta?'}{' '}
          <button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setMessage('') }}>
            {mode === 'sign-in' ? 'Criar conta' : 'Entrar'}
          </button>
        </p>
      </section>
    </main>
  )
}
