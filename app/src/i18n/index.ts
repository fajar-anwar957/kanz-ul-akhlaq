import en from './en.json'
import ur from './ur.json'
import roman from './roman.json'
import type { Lang } from '../types'
import { useProfile } from '../state/profile'
import { useCallback } from 'react'

const packs = { en, ur, roman } as Record<Lang, Record<string, string>>

export function t(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let text = packs[lang]?.[key] ?? packs.en[key] ?? key
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value))
    }
  }
  return text
}

export function applyLang(lang: Lang): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang === 'ur' ? 'ur' : 'en'
  document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr'
}

export function useT() {
  const lang = useProfile((state) => state.language)
  const tr = useCallback((key: string, vars?: Record<string, string | number>) => t(lang, key, vars), [lang])
  return { lang, t: tr }
}
