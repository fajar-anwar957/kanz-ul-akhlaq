import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import type { Hero, Story } from '../types'
import { isGirlHero } from '../types'
import { SHOTS, safeMood, safePlace, safeShot, type ShotName } from './shots'
import { speak } from '../speech'
import { play, startMusic, stopMusic, type SoundName } from '../sound'
import { celebrate } from '../fx'
import { useT } from '../i18n'
import { Button } from '../design/Button'
import { OptionButton } from '../design/OptionButton'

type Props = {
  story: Story
  hero: Hero
  onDone?: (score: number) => void
  demo?: boolean
}

function portraitHero(hero: Hero): 'yusuf' | 'mariyam' {
  return isGirlHero(hero) || hero === 'shamma' ? 'mariyam' : 'yusuf'
}

const SFX: SoundName[] = ['tap', 'coin', 'success', 'page', 'meow']

export function MotionStoryPlayer({ story, hero, onDone, demo = false }: Props) {
  const { t, lang } = useT()
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'play' | 'quiz' | 'done'>('play')
  const [quizAt, setQuizAt] = useState(0)
  const [score, setScore] = useState(0)
  const [paused, setPaused] = useState(false)
  const [word, setWord] = useState(0)
  const page = story.pages[index]
  const shot: ShotName = safeShot(page?.shot ?? 'two_shot')
  const shotMotion = SHOTS[shot]
  const place = safePlace(page?.place ?? 'home_room')
  const words = useMemo(() => (page?.line ?? '').split(' ').filter(Boolean), [page?.line])

  useEffect(() => {
    startMusic()
    return () => stopMusic()
  }, [])

  useEffect(() => {
    if (!page || phase !== 'play') return
    setWord(0)
    speak(page.line, lang)
    if (page.sfx && (SFX as string[]).includes(page.sfx)) play(page.sfx as SoundName)
    else play('page')
    if (shotMotion.confetti) celebrate()
  }, [index, phase, page, lang, shotMotion.confetti])

  useEffect(() => {
    if (paused || phase !== 'play' || !page || shotMotion.freeze || page.choice) return
    const step = window.setInterval(() => {
      setWord((value) => Math.min(words.length, value + 1))
    }, Math.max(180, (shotMotion.duration * 1000) / Math.max(1, words.length)))
    const timer = window.setTimeout(() => goNext(index), shotMotion.duration * 1000)
    return () => {
      window.clearInterval(step)
      window.clearTimeout(timer)
    }
    // goNext is stable enough for this page index
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, paused, phase, shotMotion.duration, shotMotion.freeze, words.length])

  function goNext(from: number) {
    const current = story.pages[from]
    if (!current || current.choice) return
    const choiceAt = story.pages.findIndex((item) => item.choice)
    if (choiceAt >= 0 && story.pages[choiceAt].choice) {
      const targets = story.pages[choiceAt].choice?.options.map((option) => option.next_page) ?? []
      const join = Math.max(...targets, choiceAt) + 1
      if (targets.includes(from)) {
        if (join >= story.pages.length) {
          setPhase(demo ? 'done' : 'quiz')
          return
        }
        setIndex(join)
        return
      }
    }
    if (from + 1 >= story.pages.length) setPhase(demo ? 'done' : 'quiz')
    else setIndex(from + 1)
  }

  function choose(next: number) {
    const safe = Math.max(0, Math.min(story.pages.length - 1, next))
    setIndex(safe)
    setPaused(false)
  }

  if (!page) return null

  return (
    <div className="story-player">
      <div className={`story-stage ${shotMotion.shake ? 'shake' : ''} ${shotMotion.night ? 'to-night' : ''}`}>
        <motion.img
          key={`${place}-${index}`}
          className="story-bg"
          src={`/scenes/${place}_day.svg`}
          alt=""
          initial={{ x: shotMotion.bgX[0], scale: shotMotion.bgScale[0] }}
          animate={paused ? undefined : { x: shotMotion.bgX[1], scale: shotMotion.bgScale[1] }}
          transition={{ duration: shotMotion.duration, ease: 'easeInOut' }}
          onError={(event) => {
            ;(event.target as HTMLImageElement).style.display = 'none'
          }}
        />
        {shotMotion.rain ? <div className="rain" /> : null}
        {shotMotion.pet ? (
          <motion.img
            className="story-actor pet"
            src={`/portraits/billu_${safeMood(page.pet_mood ?? 'happy')}.svg`}
            alt=""
            initial={{ left: shotMotion.pet.x[0], top: shotMotion.pet.y[0], scale: shotMotion.pet.scale[0] }}
            animate={paused ? undefined : { left: shotMotion.pet.x[1], top: shotMotion.pet.y[1], scale: shotMotion.pet.scale[1] }}
            transition={{ duration: shotMotion.duration, ease: 'easeInOut' }}
          />
        ) : null}
        <motion.img
          className="story-actor hero"
          src={`/portraits/${portraitHero(hero)}_${safeMood(page.hero_mood)}.svg`}
          alt=""
          initial={{ left: shotMotion.hero.x[0], top: shotMotion.hero.y[0], scale: shotMotion.hero.scale[0] }}
          animate={paused ? undefined : { left: shotMotion.hero.x[1], top: shotMotion.hero.y[1], scale: shotMotion.hero.scale[1] }}
          transition={{ duration: shotMotion.duration, ease: 'easeInOut' }}
        />
        <button type="button" className="story-tap" onClick={() => { if (!page.choice) goNext(index) }} aria-label={t('next_page')} />
      </div>
      <div className="story-side">
        <div className="subtitle">
          {words.map((part, i) => (
            <span key={`${index}-${i}`} className={i <= word ? 'on' : ''}>
              {part}{' '}
            </span>
          ))}
        </div>
        <div className="story-controls">
          <Button variant="ghost" onClick={() => setPaused((value) => !value)}>
            {paused ? t('resume') : t('pause')}
          </Button>
        </div>
        {page.choice ? (
          <div className="choice-box">
            <h3>{page.choice.prompt}</h3>
            {page.choice.options.map((option) => (
              <OptionButton key={option.text} label={option.text} onClick={() => choose(option.next_page)} />
            ))}
          </div>
        ) : null}
        {phase === 'quiz' && story.quiz[quizAt] ? (
          <div className="choice-box">
            <h3>{story.quiz[quizAt].q}</h3>
            {story.quiz[quizAt].options.map((option, optionIndex) => (
              <OptionButton
                key={option}
                label={option}
                onClick={() => {
                  const nextScore = score + (optionIndex === story.quiz[quizAt].answer ? 1 : 0)
                  setScore(nextScore)
                  if (quizAt + 1 >= story.quiz.length) {
                    setPhase('done')
                    onDone?.(nextScore)
                  } else setQuizAt(quizAt + 1)
                }}
              />
            ))}
          </div>
        ) : null}
        {phase === 'done' ? (
          <div className="choice-box">
            <h3>{t('quiz_score', { n: score })}</h3>
            {demo ? <Button onClick={() => { setIndex(0); setPhase('play') }}>{t('replay')}</Button> : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
