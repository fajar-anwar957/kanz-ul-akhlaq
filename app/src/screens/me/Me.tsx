import { ZuzuAvatar } from '../../design/ZuzuAvatar'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { TopBar } from '../../design/TopBar'
import { Button } from '../../design/Button'
import { Card } from '../../design/Card'
import { useT } from '../../i18n'
import { applyLang } from '../../i18n'
import { useProfile } from '../../state/profile'
import { useSettings } from '../../state/settings'
import { useRewards } from '../../state/rewards'
import { useNet } from '../../state/net'
import { BADGES } from '../../data/badges'
import { hashPin } from '../../lib/pin'
import { resetAll } from '../../logic/engine'
import { PinPad } from '../../ui/PinPad'
import { levelFromXp } from '../../lib/level'
import type { Lang } from '../../types'
import type { GraphicsMode } from '../../three/qualityTypes'
import { EMPTY_STRINGS } from '../../lib/empty'

const GFX_LABEL: Record<GraphicsMode, string> = {
  auto: 'gfx_auto',
  low: 'gfx_low',
  medium: 'gfx_medium',
  high: 'gfx_high',
}

export function MeScreen() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const child = useProfile((state) => state.children.find((item) => item.id === state.activeId))
  const activeId = useProfile((state) => state.activeId)
  const children = useProfile((state) => state.children)
  const sound = useSettings((state) => state.sound)
  const music = useSettings((state) => state.music)
  const graphics = useSettings((state) => state.graphics)
  const bag = useRewards((state) => state.byChild[activeId])
  const online = useNet((state) => state.online)
  const checked = useNet((state) => state.checked)
  const [pinMode, setPinMode] = useState(false)
  const [error, setError] = useState('')
  const level = levelFromXp(bag?.xp ?? 0)
  const owned = bag?.badges ?? []

  async function confirmReset(pin: string) {
    const hash = await hashPin(pin)
    if (hash !== useProfile.getState().pinHash) {
      setError(t('wrong_pin'))
      return
    }
    await resetAll()
    navigate('/onboarding')
  }

  async function install() {
    const prompt = window.__kanzInstall
    if (!prompt) return
    await prompt.prompt()
    window.__kanzInstall = undefined
  }

  if (!child) return null
  return (
    <ScreenShell className="companion-rail me-screen">
      <div className="me-layout">
        <TopBar />
        <div className="me-header">
          <h2>{t('me_hello', { name: child.name })}</h2>
          <Link to="/parent-setup" className="for-parents-chip me-parents-chip">
            <span className="for-parents-lock" aria-hidden>🔒</span>
            <span>{t('for_parents')}</span>
          </Link>
        </div>
        <div className="me-profile">
          <Card className="me-id-card">
            <div className="me-id-row">
              <ZuzuAvatar className="me-avatar" />
              <div className="me-id-text">
                <strong>{child.name}</strong>
                <span>{t('level')} {level.level}</span>
              </div>
            </div>
            <p>{t('coins')}: {bag?.coins ?? 0}</p>
            <p>{t('family_goal')}: {bag?.missionPoints ?? 0}/20 {bag?.partyDone ? t('party') : ''}</p>
            <p>{checked ? (online ? t('agent_online') : t('agent_offline')) : t('agent_offline')}</p>
          </Card>
          <div className="badge-grid">
            {BADGES.slice(0, 6).map((badge) => (
              <Card key={badge.id}>
                <div>{owned.includes(badge.id) ? badge.emoji : '🔒'}</div>
                <strong className="tiny">{t(badge.titleKey)}</strong>
              </Card>
            ))}
          </div>
          <Button variant="ghost" onClick={() => navigate('/badges')}>{t('badges')} ({owned.length}/{BADGES.length})</Button>
        </div>
        <div className="me-panel">
          <section className="me-section">
            <h3 className="me-section-title">{t('me_places')}</h3>
            <div className="me-actions">
              <Button variant="ghost" onClick={() => navigate('/daily-tasks')}>Daily Tasks</Button>
              <Button variant="ghost" onClick={() => navigate('/stories')}>Library</Button>
              <Button variant="ghost" onClick={() => navigate('/parent')}>{t('parent_area')}</Button>
              <Button variant="ghost" onClick={() => navigate('/thinking')}>{t('thinking_title')}</Button>
              <Button variant="ghost" onClick={() => navigate('/room')}>{t('open_room')}</Button>
              <Button variant="ghost" onClick={() => navigate('/night')}>{t('open_night')}</Button>
            </div>
          </section>

          <section className="me-section">
            <h3 className="me-section-title">{t('me_sound')}</h3>
            <div className="me-chip-row">
              <Button variant={sound ? 'gold' : 'ghost'} onClick={() => useSettings.getState().setSound(!sound)}>{t('sound')}</Button>
              <Button variant={music ? 'gold' : 'ghost'} onClick={() => useSettings.getState().setMusic(!music)}>{t('music')}</Button>
            </div>
          </section>

          <section className="me-section">
            <h3 className="me-section-title">{t('graphics')}</h3>
            <div className="me-chip-row me-gfx-row">
              {(['auto', 'low', 'medium', 'high'] as GraphicsMode[]).map((mode) => (
                <Button
                  key={mode}
                  variant={graphics === mode ? 'gold' : 'ghost'}
                  onClick={() => useSettings.getState().setGraphics(mode)}
                >
                  {t(GFX_LABEL[mode])}
                </Button>
              ))}
            </div>
          </section>

          <section className="me-section">
            <h3 className="me-section-title">{t('me_language')}</h3>
            <div className="me-chip-row">
              {(['en', 'ur', 'roman'] as Lang[]).map((code) => (
                <Button key={code} variant={lang === code ? 'gold' : 'ghost'} onClick={() => { useProfile.getState().setLanguage(code); applyLang(code) }}>{t(`lang_${code}`)}</Button>
              ))}
            </div>
          </section>

          {children.length > 1 ? (
            <section className="me-section">
              <h3 className="me-section-title">{t('me_profiles')}</h3>
              <div className="me-chip-row">
                {children.map((item) => (
                  <Button key={item.id} variant={item.id === activeId ? 'gold' : 'ghost'} onClick={() => useProfile.getState().setActive(item.id)}>{item.name}</Button>
                ))}
              </div>
            </section>
          ) : null}

          <section className="me-section me-section--danger">
            <Button variant="ghost" onClick={() => void install()}>{t('install')}</Button>
            {pinMode ? <PinPad title={t('enter_pin')} error={error} onCancel={() => setPinMode(false)} onDone={(pin) => void confirmReset(pin)} /> : (
              <Button variant="pink" onClick={() => setPinMode(true)}>{t('reset_profile')}</Button>
            )}
          </section>
        </div>
      </div>
    </ScreenShell>
  )
}

export function BadgesScreen() {
  const { t } = useT()
  const activeId = useProfile((state) => state.activeId)
  const have = useRewards((state) => state.byChild[activeId]?.badges) ?? EMPTY_STRINGS
  return (
    <ScreenShell className="companion-rail">
      <TopBar />
      <h2>{t('badges')}</h2>
      <div className="badge-grid">
        {BADGES.map((badge) => (
          <Card key={badge.id}>
            <div>{have.includes(badge.id) ? badge.emoji : '🔒'}</div>
            <strong>{t(badge.titleKey)}</strong>
          </Card>
        ))}
      </div>
    </ScreenShell>
  )
}
