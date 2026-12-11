import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { PinPad } from '../../ui/PinPad'
import { useT } from '../../i18n'
import { applyLang } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useSession } from '../../state/session'
import { useSettings } from '../../state/settings'
import { useDay } from '../../state/day'
import { useRewards } from '../../state/rewards'
import { hashPin } from '../../lib/pin'
import { uid, todayKey } from '../../lib/date'
import { addCustomMission, completeMission, plansThisWeek, runDemo, tellAgent } from '../../logic/engine'
import { fetchReport } from '../../agent/client'
import { VALUES, type AgeGroup, type Hero, type Lang } from '../../types'

export function ParentScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const open = useSession((state) => state.parentUntil > Date.now())
  const pinHash = useProfile((state) => state.pinHash)
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const settings = useSettings()
  const plan = useDay((state) => state.byChild[activeId]?.[todayKey()])
  const bag = useRewards((state) => state.byChild[activeId])
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const [title, setTitle] = useState('')
  const [value, setValue] = useState('kindness')
  const [report, setReport] = useState('')
  const [bars, setBars] = useState<{ value: string; count: number }[]>([])
  const [rewardTitle, setRewardTitle] = useState('Trip to the park')
  const [rewardCost, setRewardCost] = useState(500)
  const [childName, setChildName] = useState('')
  const [hero, setHero] = useState<Hero>('yusuf')
  const [age, setAge] = useState<AgeGroup>('7-8')

  useEffect(() => {
    if (!open || !child) return
    void fetchReport(child, plansThisWeek(child.id), lang).then((result) => {
      setReport(result.text)
      setBars(result.bars)
    })
  }, [open, child, lang])

  async function unlock(pin: string) {
    const hash = await hashPin(pin)
    if (hash !== pinHash) {
      setError(t('wrong_pin'))
      return
    }
    useSession.getState().unlockParent()
    setError('')
  }

  if (!open) {
    return (
      <ScreenShell>
        <TopBar />
        <PinPad title={t('enter_pin')} error={error} onDone={(pin) => void unlock(pin)} onCancel={() => navigate('/me')} />
      </ScreenShell>
    )
  }

  if (!child) return null
  const max = Math.max(1, ...bars.map((bar) => bar.count))

  return (
    <ScreenShell>
      <TopBar />
      <h2>{t('parent_area')}</h2>
      <Card>
        <h3>{t('week_report')}</h3>
        <div className="chart">
          {bars.map((bar) => (
            <div key={bar.value}>
              <i style={{ height: `${(bar.count / max) * 100}%` }} />
              <div className="tiny">{bar.count}</div>
            </div>
          ))}
        </div>
        <p>{report || t('reports_soon')}</p>
      </Card>
      <Card>
        <h3>{t('tell_agent')}</h3>
        <textarea className="field" value={note} placeholder={t('tell_placeholder')} onChange={(event) => setNote(event.target.value)} />
        <Button onClick={() => { void tellAgent(note); setSent(true); setNote('') }}>{t('save')}</Button>
        {sent ? <p>{t('tell_sent')}</p> : null}
      </Card>
      <Card>
        <h3>{t('together')}</h3>
        {plan?.together ? (
          <>
            <p>{plan.together.icon} {plan.together.title}</p>
            <Button onClick={() => void completeMission(plan.together!.id, 'proud', undefined, true)}>{t('parent_tick')}</Button>
          </>
        ) : <p>{t('empty_missions')}</p>}
      </Card>
      <Card>
        <h3>{t('custom_mission')}</h3>
        <input className="field" value={title} placeholder={t('custom_title')} onChange={(event) => setTitle(event.target.value)} />
        <select className="field" value={value} onChange={(event) => setValue(event.target.value)}>
          {VALUES.map((item) => <option key={item} value={item}>{t(`val_${item}`)}</option>)}
        </select>
        <Button onClick={() => { addCustomMission(title, value); setTitle('') }}>{t('add')}</Button>
      </Card>
      <Card>
        <h3>{t('real_rewards')}</h3>
        {settings.realRewards.map((reward) => (
          <p key={reward.id}>{reward.title} · {reward.cost} {bag?.redeemed.includes(reward.id) ? t('redeemed') : ''}</p>
        ))}
        <input className="field" value={rewardTitle} onChange={(event) => setRewardTitle(event.target.value)} />
        <input className="field" inputMode="numeric" value={rewardCost} onChange={(event) => setRewardCost(Number(event.target.value) || 0)} />
        <Button onClick={() => useSettings.getState().setRewards([...settings.realRewards, { id: uid('reward'), title: rewardTitle, cost: rewardCost }])}>{t('add')}</Button>
        <Button variant="gold" onClick={() => {
          const reward = settings.realRewards[0]
          if (!reward || !bag || bag.coins < reward.cost || bag.redeemed.includes(reward.id)) return
          useRewards.getState().write(activeId, { ...bag, coins: bag.coins - reward.cost, redeemed: [...bag.redeemed, reward.id] })
        }}>{t('redeem')}</Button>
      </Card>
      <Card>
        <Button variant={settings.gamesOn ? 'gold' : 'ghost'} onClick={() => useSettings.getState().setGamesOn(!settings.gamesOn)}>{t('games_toggle')}</Button>
        <p>{t('screen_time')}</p>
        <input className="field" inputMode="numeric" value={settings.screenLimitMin} onChange={(event) => useSettings.getState().setScreenLimit(Number(event.target.value) || 0)} />
        <Button variant="ghost" onClick={() => useSettings.getState().allowMore(600)}>{t('allow_time')}</Button>
        <Button variant={settings.notifications ? 'gold' : 'ghost'} onClick={() => {
          const next = !settings.notifications
          useSettings.getState().setNotifications(next)
          if (next && typeof Notification !== 'undefined') void Notification.requestPermission()
        }}>{t('notifications')}</Button>
      </Card>
      <div className="row">
        {(['en', 'ur', 'roman'] as Lang[]).map((code) => (
          <Button key={code} variant={lang === code ? 'gold' : 'ghost'} onClick={() => { useProfile.getState().setLanguage(code); applyLang(code) }}>{t(`lang_${code}`)}</Button>
        ))}
      </div>
      <Card>
        <h3>{t('add_child')}</h3>
        <input className="field" value={childName} placeholder={t('name_placeholder')} onChange={(event) => setChildName(event.target.value)} />
        <div className="grid-2">
          <Button variant={hero === 'yusuf' ? 'gold' : 'ghost'} onClick={() => setHero('yusuf')}>{t('boy')}</Button>
          <Button variant={hero === 'mariyam' ? 'gold' : 'ghost'} onClick={() => setHero('mariyam')}>{t('girl')}</Button>
        </div>
        <select className="field" value={age} onChange={(event) => setAge(event.target.value as AgeGroup)}>
          {(['5-6', '7-8', '9-10', '11-12'] as AgeGroup[]).map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
        <Button onClick={() => {
          if (!childName.trim()) return
          useProfile.getState().addChild({
            id: uid('child'),
            name: childName.trim(),
            hero,
            ageGroup: age,
            family: child.family,
            animals: child.animals,
            goalMinutes: child.goalMinutes,
            focusValues: child.focusValues,
            valueScores: {},
            created: new Date().toISOString(),
            parentMessage: null,
            customMissions: [],
          })
          setChildName('')
        }}>{t('add_child')}</Button>
      </Card>
      <Button onClick={() => { void runDemo().then(() => navigate('/thinking')) }}>{t('demo_mode')}</Button>
      <Button variant="ghost" onClick={() => navigate('/thinking')}>{t('thinking_title')}</Button>
    </ScreenShell>
  )
}
