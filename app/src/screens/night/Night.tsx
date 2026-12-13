import { useEffect } from 'react'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { SpeechBubble } from '../../design/SpeechBubble'
import { MascotStage } from '../../three/MascotStage'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useDay } from '../../state/day'
import { useWorld } from '../../state/world'
import { todayKey } from '../../lib/date'
import { coachLine } from '../../logic/engine'
import { duaOfDay } from '../../data/duas'
import { useFaithOn } from '../../lib/faith'
import { dayOfYear } from '../../lib/date'
import { useRewards } from '../../state/rewards'

export function NightScreen() {
  const { t, lang } = useT()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const world = useWorld((state) => state.byChild[activeId])
  const dua = duaOfDay(dayOfYear(todayKey()) + 3)
  const faith = useFaithOn()
  useEffect(() => {
    const bag = useRewards.getState().byChild[activeId]
    if (!bag || bag.badges.includes('night')) return
    useRewards.getState().write(activeId, { ...bag, badges: [...bag.badges, 'night'] })
  }, [activeId])
  if (!child) return null
  const done = plan ? [...plan.missions, plan.together].filter((item) => item && plan.done.includes(item.id)) : []
  return (
    <ScreenShell className="bg-night">
      <TopBar />
      <h2>{t('night_title')}</h2>
      <MascotStage hero={child.hero} mood="sleep" billuMood="sleep" size="md" kurta={world?.kurta} capColor={world?.capColor} capOn={world?.capOn} />
      <SpeechBubble text={coachLine('night')} />
      <Card>
        {done.length === 0 ? <p>{t('nothing_yet')}</p> : done.map((item) => item ? <p key={item.id}>{item.icon} {item.title}</p> : null)}
      </Card>
      {faith ? <Card>
        <p className="tiny">{t('sleep_dua')}</p>
        <p className="arabic">{dua.arabic}</p>
        <p>{dua.translit}</p>
        <p>{dua.meaning[lang]}</p>
      </Card> : null}
      <Card>
        <p className="tiny">{t('tomorrow')}</p>
        <p>{plan?.lines[1] ?? coachLine('morning')}</p>
      </Card>
    </ScreenShell>
  )
}
