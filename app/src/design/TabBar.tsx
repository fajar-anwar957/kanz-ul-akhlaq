import { NavLink } from 'react-router-dom'
import { useT } from '../i18n'

const tabs = [
  { to: '/', key: 'home', icon: '🏠', end: true },
  { to: '/missions', key: 'missions', icon: '🌟', end: false },
  { to: '/play', key: 'play', icon: '🎮', end: false },
  { to: '/me', key: 'me', icon: '🙂', end: false },
]

export function TabBar() {
  const { t } = useT()
  return (
    <nav className="tabbar" aria-label="Main">
      <div className="tabbar-brand">Kanz AI</div>
      {tabs.map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end} className={({ isActive }) => `tab ${isActive ? 'active' : ''}`}>
          <span aria-hidden="true">{tab.icon}</span>
          <small>{t(tab.key)}</small>
        </NavLink>
      ))}
    </nav>
  )
}
