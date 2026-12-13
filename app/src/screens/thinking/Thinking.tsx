import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useLog } from '../../state/log'
import { fetchLog } from '../../agent/client'
import type { LogItem, Role } from '../../types'
import { EMPTY_ARRAY } from '../../lib/empty'

const ROLES: Role[] = ['Planner', 'Storyteller', 'Checker', 'Coach', 'Guardian', 'Tools', 'Memory', 'WhatsApp', 'Telegram', 'Feedback']

function asRole(value: string): Role {
  return ROLES.includes(value as Role) ? (value as Role) : 'Coach'
}

export function ThinkingScreen() {
  const { t } = useT()
  const [params] = useSearchParams()
  const mission = params.get('mission')
  const [agent, setAgent] = useState<Role | 'all'>('all')
  const activeId = useProfile((state) => state.activeId)
  const logs = useLog((state) => state.byChild[activeId]) ?? (EMPTY_ARRAY as LogItem[])

  useEffect(() => {
    if (!activeId) return
    void fetchLog(activeId).then((rows) => {
      if (!Array.isArray(rows)) return
      const prev = useLog.getState().read(activeId)
      const seen = new Set(prev.map((item) => `${item.at}|${item.text}`))
      const extra: LogItem[] = []
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue
        const item = row as { at?: string; role?: string; text?: string }
        const text = String(item.text || '')
        const at = String(item.at || new Date().toISOString())
        if (!text || seen.has(`${at}|${text}`)) continue
        extra.push({ at, role: asRole(String(item.role || 'Coach')), text, day: at.slice(0, 10) })
      }
      if (extra.length) useLog.getState().addMany(activeId, extra)
    })
  }, [activeId])

  const groups = useMemo(() => {
    const byAgent = agent === 'all' ? logs : logs.filter((item) => item.role === agent)
    const filtered = mission ? byAgent.filter((item) => !item.missionId || item.missionId === mission || item.text.toLowerCase().includes(mission)) : byAgent
    const map = new Map<string, LogItem[]>()
    filtered.forEach((item) => {
      const list = map.get(item.day) ?? []
      list.push(item)
      map.set(item.day, list)
    })
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [logs, mission, agent])

  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('thinking_title')}</h2>
      <div className="think-filters" role="toolbar" aria-label={t('think_filter')}>
        <button type="button" className={agent === 'all' ? 'on' : ''} onClick={() => setAgent('all')}>{t('think_all')}</button>
        {ROLES.map((role) => (
          <button key={role} type="button" className={agent === role ? 'on' : ''} onClick={() => setAgent(role)}>{t(`agent_${role.toLowerCase()}`)}</button>
        ))}
      </div>
      {mission ? <p className="tiny">{t('why_mission')}</p> : null}
      {groups.length === 0 ? <Card><p>{t('no_log')}</p></Card> : null}
      <div className="timeline">
        {groups.map(([day, items]) => (
          <section key={day}>
            <h3>{day}</h3>
            {items.map((item, index) => (
              <Card key={`${item.at}-${index}`}>
                <span className={`role ${item.role}`}>{t(`agent_${item.role.toLowerCase()}`)}</span>
                <p className="tiny">{item.at.slice(11, 16)}</p>
                <p>{item.text}</p>
              </Card>
            ))}
          </section>
        ))}
      </div>
    </ScreenShell>
  )
}
