'use client'

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { AppIcon } from '@/components/ui/app-icon'

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])

  const isDark = mounted && resolvedTheme === 'dark'
  const label = isDark ? 'Ativar modo claro' : 'Ativar modo escuro'

  return <button
    type="button"
    className="icon-button"
    aria-label={label}
    title={label}
    onClick={() => setTheme(isDark ? 'light' : 'dark')}
  >
    <AppIcon name={isDark ? 'sun' : 'moon'} size={17} />
  </button>
}
