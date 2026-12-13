import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ZuzuStage } from '../../three/ZuzuStage'
import { Button } from '../../design/Button'
import { PinPad } from '../../ui/PinPad'
import { useT } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useSettings } from '../../state/settings'
import { useLog } from '../../state/log'
import { hashPin } from '../../lib/pin'
import { todayKey } from '../../lib/date'
import { postScreenTime } from '../../agent/client'

const LIMITS = [0, 20, 30, 45, 60, 90]

export function screenLimitChoices(): number[] {
  return LIMITS
}

function logRest(limit: number) {
  const day = todayKey()
  const settings = useSettings.getState()
  if (settings.screenRestLoggedDay === day) return
  useSettings.getState().markRestLogged(day)
  const childId = useProfile.getState().activeId
  const text = `Screen time reached ${limit} minutes. Time to rest.`
  if (childId) {
    useLog.getState().add(childId, { at: new Date().toISOString(), role: 'Coach', text, day })
  }
  const minutes = Math.floor(settings.screenUsedSec / 60)
  void postScreenTime({
    child_id: childId,
    date: day,
    minutes,
    limit_minutes: limit,
    reached: true,
  })
}

export function RestGate() {
  const location = useLocation()
  const { t } = useT()
  const limit = useSettings((state) => state.screenLimitMin)
  const used = useSettings((state) => state.screenUsedSec)
  const extra = useSettings((state) => state.screenAllowanceSec)
  const unlockDay = useSettings((state) => state.screenUnlockDay)
  const screenDay = useSettings((state) => state.screenDay)
  const [pinMode, setPinMode] = useState<'more' | 'unlock' | null>(null)
  const [error, setError] = useState('')
  const unlocked = Boolean(unlockDay) && unlockDay === (screenDay || todayKey())
  const locked = limit > 0 && !unlocked && used >= limit * 60 + extra

  useEffect(() => {
    if (locked) logRest(limit)
  }, [locked, limit])

  if (location.pathname.startsWith('/feedback')) return null
  if (!locked) return null

  async function checkPin(pin: string, mode: 'more' | 'unlock') {
    if (!/^\d{4}$/.test(pin)) {
      setError(t('wrong_pin'))
      return
    }
    const hash = await hashPin(pin)
    if (hash !== useProfile.getState().pinHash) {
      setError(t('wrong_pin'))
      setPinMode(mode)
      return
    }
    setError('')
    setPinMode(null)
    if (mode === 'more') useSettings.getState().allowMore(15 * 60)
    else useSettings.getState().unlockScreenDay(todayKey())
  }

  return (
    <div className="rest-gate" role="dialog" aria-modal="true" aria-labelledby="rest-title">
      <div className="rest-card">
        <div className="rest-zuzu">
          <ZuzuStage size="md" mood="sleep" />
        </div>
        <h2 id="rest-title">{t('time_to_rest')}</h2>
        <p>{t('rest_kind')}</p>
        {pinMode ? (
          <PinPad
            title={t('enter_pin')}
            error={error}
            onCancel={() => { setPinMode(null); setError('') }}
            onDone={(pin) => { void checkPin(pin, pinMode) }}
          />
        ) : (
          <div className="stack">
            <Button onClick={() => { setError(''); setPinMode('more') }}>{t('allow_time')}</Button>
            <Button variant="ghost" onClick={() => { setError(''); setPinMode('unlock') }}>{t('unlock_today')}</Button>
          </div>
        )}
      </div>
    </div>
  )
}

export function MovementBreak() {
  const location = useLocation()
  const { t } = useT()
  const used = useSettings((state) => state.screenUsedSec)
  const noted = useSettings((state) => state.movementNoted)
  const limit = useSettings((state) => state.screenLimitMin)
  const extra = useSettings((state) => state.screenAllowanceSec)
  const unlockDay = useSettings((state) => state.screenUnlockDay)
  const screenDay = useSettings((state) => state.screenDay)
  const unlocked = Boolean(unlockDay) && unlockDay === (screenDay || todayKey())
  const locked = limit > 0 && !unlocked && used >= limit * 60 + extra
  const block = Math.floor(used / 60 / 20)
  const show = !locked && block >= 1 && block > noted
  const [left, setLeft] = useState(30)

  useEffect(() => {
    if (!show) return
    setLeft(30)
    const id = window.setInterval(() => {
      setLeft((value) => (value <= 1 ? 0 : value - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [show, block])

  if (location.pathname.startsWith('/feedback')) return null
  if (!show) return null

  function close() {
    useSettings.getState().noteMovement(block)
  }

  return (
    <div className="movement-break" role="dialog" aria-modal="true" aria-labelledby="move-title">
      <div className="rest-card">
        <div className="rest-zuzu">
          <ZuzuStage size="sm" mood="cheer" gesture="wave" />
        </div>
        <h2 id="move-title">{t('move_title')}</h2>
        <p>{t('move_body')}</p>
        <p className="move-count">{t('move_left', { n: left })}</p>
        <div className="row">
          <Button onClick={close}>{t('move_done')}</Button>
          <Button variant="ghost" onClick={close}>{t('move_later')}</Button>
        </div>
      </div>
    </div>
  )
}
