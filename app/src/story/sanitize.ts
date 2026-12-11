import type { Story, StoryPage } from '../types'
import { safeMood, safePlace, safeShot, trimLine } from './shots'

export function sanitizeStory(input: Story): Story {
  const pages: StoryPage[] = (input.pages ?? []).slice(0, 8).map((page) => ({
    shot: safeShot(page.shot),
    place: safePlace(page.place),
    hero_mood: safeMood(page.hero_mood),
    pet_mood: page.pet_mood ? safeMood(page.pet_mood) : null,
    line: trimLine(page.line || '...'),
    sfx: page.sfx ?? null,
    choice: page.choice && page.choice.options.length > 0
      ? {
          prompt: trimLine(page.choice.prompt || page.line || 'What would you do?'),
          options: page.choice.options.slice(0, 3).map((option) => ({
            text: trimLine(option.text || 'Continue'),
            next_page: Number.isFinite(option.next_page) ? option.next_page : 0,
          })),
        }
      : null,
  }))
  while (pages.length < 5) {
    pages.push({
      shot: 'two_shot',
      place: 'home_room',
      hero_mood: 'happy',
      pet_mood: 'happy',
      line: 'Billu stays close and listens.',
      sfx: null,
      choice: null,
    })
  }
  if (!pages.some((page) => page.choice)) {
    pages[2] = {
      ...pages[2],
      shot: 'choice_freeze',
      choice: {
        prompt: 'What would you do?',
        options: [
          { text: 'Be kind and honest', next_page: 3 },
          { text: 'Stop and think', next_page: Math.min(4, pages.length - 1) },
        ],
      },
    }
  }
  pages.forEach((page) => {
    if (!page.choice) return
    page.choice.options = page.choice.options.map((option) => ({
      ...option,
      next_page: Math.max(0, Math.min(pages.length - 1, option.next_page)),
    }))
  })
  const quiz = (input.quiz ?? []).slice(0, 3).map((item) => {
    const options = item.options?.length ? item.options.slice(0, 4) : ['Be kind', 'Hide it', 'Not sure']
    return {
      q: trimLine(item.q || 'What is the kind choice?'),
      options,
      answer: Math.max(0, Math.min(options.length - 1, item.answer || 0)),
    }
  })
  while (quiz.length < 3) {
    quiz.push({ q: 'What is the kind choice?', options: ['Be honest', 'Hide it', 'Blame someone'], answer: 0 })
  }
  return {
    story_id: input.story_id || 'story',
    title: trimLine(input.title || 'Today story'),
    value: input.value || 'kindness',
    pages: pages.slice(0, 8),
    quiz,
  }
}
