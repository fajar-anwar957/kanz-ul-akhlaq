import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ScreenShell } from '../../design/ScreenShell'
import { Button } from '../../design/Button'
import { HeroThumb, HERO_THUMB_META } from '../../three/HeroThumb'
import { useT } from '../../i18n'
import { PLAY_HEROES, type PlayHero } from '../../types'
import { useProfile } from '../../state/profile'
import { play } from '../../sound'
import { haptic } from '../../haptics'
import { primeVoices, speakCute, stopSpeaking } from '../../speech'

/**
 * Play-as picker — same colorful app sky as the rest of the app.
 * Bright solid color only behind each character stage.
 */
export function ChooseHeroScreen() {
  const { t } = useT()
  const navigate = useNavigate()
  const current = useProfile((state) => state.children.find((c) => c.id === state.activeId)?.hero)
  const [picked, setPicked] = useState<PlayHero | null>(
    current === 'bilal' || current === 'shamma' || current === 'yusuf' ? current : null,
  )

  useEffect(() => {
    primeVoices()
    speakCute('Who do you want to play as?', { lang: 'en' })
    return () => stopSpeaking()
  }, [])

  function label(key: string, fallback: string) {
    const value = t(key)
    return !value || value === key ? fallback : value
  }

  function choose(id: PlayHero) {
    play('tap')
    haptic(12)
    setPicked(id)
    speakCute(`Yay! ${HERO_THUMB_META[id].name} is ready to play!`, { lang: 'en' })
  }

  function continueWithHero() {
    if (!picked) return
    play('success')
    useProfile.getState().patchActive({ hero: picked })
    navigate('/', { replace: true })
  }

  return (
    <ScreenShell tabs={false} className="choose-hero-screen zuzu-world-bg">
      <div className="choose-hero">
        <div className="hero-pick-grid">
          {PLAY_HEROES.map((id) => {
            const meta = HERO_THUMB_META[id]
            const selected = picked === id
            const name = label(`hero_${id}`, meta.name)
            return (
              <button
                key={id}
                type="button"
                className={`hero-pick-card${selected ? ' is-selected' : ''}`}
                style={{
                  ['--hero-color' as string]: meta.color,
                  ['--hero-stage' as string]: meta.stage,
                }}
                onClick={() => choose(id)}
              >
                <HeroThumb id={id} active={selected || !picked} stageColor={meta.stage} />
                <div className="hero-pick-namebox" style={{ background: meta.nameBox }}>
                  <strong className="hero-pick-name" style={{ color: meta.nameColor }}>
                    {name}
                  </strong>
                  <span className="hero-pick-blurb" style={{ color: meta.blurbColor }}>
                    {label(`hero_${id}_blurb`, meta.blurb)}
                  </span>
                </div>
              </button>
            )
          })}
        </div>

        <Button disabled={!picked} onClick={continueWithHero}>
          {label('get_started', 'Get started')}
        </Button>
      </div>
    </ScreenShell>
  )
}
