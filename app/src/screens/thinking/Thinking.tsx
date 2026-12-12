import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useLog } from '../../state/log'
import type { LogItem } from '../../types'
import { EMPTY_ARRAY } from '../../lib/empty'

export function ThinkingScreen() {
  const { t } = useT()
  const [params] = useSearchParams()
  const mission = params.get('mission')
  const activeId = useProfile((state) => state.activeId)
  const logs = useLog((state) => state.byChild[activeId]) ?? (EMPTY_ARRAY as LogItem[])
  const groups = useMemo(() => {
    const filtered = mission ? logs.filter((item) => !item.missionId || item.missionId === mission || item.text.toLowerCase().includes(mission)) : logs
    const map = new Map<string, LogItem[]>()
    filtered.forEach((item) => {
      const list = map.get(item.day) ?? []
      list.push(item)
      map.set(item.day, list)
    })
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [logs, mission])

  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('thinking_title')}</h2>
      {mission ? <p className="tiny">{t('why_mission')}</p> : null}
      {groups.length === 0 ? <Card><p>{t('no_log')}</p></Card> : null}
      <div className="timeline">
        {groups.map(([day, items]) => (
          <section key={day}>
            <h3>{day}</h3>
            {items.map((item, index) => (
              <Card key={`${item.at}-${index}`}>
                <span className={`role ${item.role}`}>{item.role}</span>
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
