'use client'

import { AppIcon, type AppIconName } from '@/components/ui/app-icon'

export type FinancePage = 'Dashboard' | 'Movimentações' | 'Funcionários' | 'Relatórios' | 'Configurações'

const pages: { name: FinancePage; icon: AppIconName }[] = [
  { name: 'Dashboard', icon: 'gauge' },
  { name: 'Movimentações', icon: 'receipt' },
  { name: 'Funcionários', icon: 'users' },
  { name: 'Relatórios', icon: 'chart' },
  { name: 'Configurações', icon: 'gear' },
]

export function FinanceSidebar({ active, organizationName, onNavigate }: { active: FinancePage; organizationName: string; onNavigate: (name: FinancePage) => void }) {
  return (
    <aside className="sidebar" aria-label="Menu Finora">
      <a href="#dashboard" className="brand" onClick={(event) => { event.preventDefault(); onNavigate('Dashboard') }}>
        <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
        <span>finora<span className="brand-period">.</span></span>
      </a>
      <div className="workspace-switcher" aria-label="Espaço de trabalho">
        <span className="workspace-icon"><AppIcon name="wallet" size={16} /></span>
        <span className="workspace-text"><small>ESPAÇO FINANCEIRO</small><strong>{organizationName}</strong></span>
      </div>
      <nav className="sidebar-nav" aria-label="Navegação principal">
        <div className="nav-group">
          <p className="nav-label">FINANÇAS</p>
          {pages.map(({ name, icon }) => (
            <button key={name} type="button" className={`nav-link ${active === name ? 'active' : ''}`} aria-current={active === name ? 'page' : undefined} onClick={() => onNavigate(name)}>
              <AppIcon name={icon} size={17} /><span>{name}</span>
            </button>
          ))}
        </div>
      </nav>
      <div className="sidebar-bottom">
        <div className="plan-card">
          <div className="plan-icon"><AppIcon name="chart" size={16} /></div>
          <strong>Finanças organizadas</strong>
          <p>Acompanhe lançamentos, estoque, equipe e resultados em um só lugar.</p>
          <button type="button" onClick={() => onNavigate('Configurações')}>Abrir configurações <span>↗</span></button>
        </div>
        <p className="sidebar-version">FINORA FINANCEIRO <span>v1.0.0</span></p>
      </div>
    </aside>
  )
}
