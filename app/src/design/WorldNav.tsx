import { NavLink } from 'react-router-dom'

type Tab = {
  to: string
  key: string
  label: string
  emoji: string
  color: string
  center?: boolean
  end?: boolean
}

const tabs: Tab[] = [
  { to: '/missions', key: 'quests', label: 'Quests', emoji: '📋', color: 'yellow' },
  { to: '/play', key: 'games', label: 'Games', emoji: '🎮', color: 'pink' },
  { to: '/stories/today', key: 'play', label: "Today's story", emoji: '▶', color: 'green', center: true },
  { to: '/shop', key: 'shop', label: 'Shop', emoji: '🛒', color: 'purple' },
  { to: '/friends', key: 'friends', label: 'Friends', emoji: '👥', color: 'blue' },
]

export function WorldNav() {
  return (
    <nav className="world-nav" aria-label="Main">
      {tabs.map((tab) => (
        <NavLink
          key={tab.key}
          to={tab.to}
          end={Boolean(tab.end)}
          className={({ isActive }) =>
            `world-nav-item ${tab.color}${tab.center ? ' center' : ''}${isActive ? ' active' : ''}`
          }
        >
          <span className="world-nav-emoji" aria-hidden>{tab.emoji}</span>
          <small>{tab.label}</small>
        </NavLink>
      ))}
      <div className="nav-zuzu-slot" />
    </nav>
  )
}
