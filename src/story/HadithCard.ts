/**
 * Calm full-screen hadith / ayah card shown after the ending, before Continue.
 * Arabic (RTL) on top, English below, reference small at bottom.
 * Then reflection_question with ≥5s "Think about it" pause.
 */
import type { AgentClient } from '../agent/AgentClient'

export interface HadithPayload {
  id: string
  arabic: string
  english: string
  reference: string
  type?: string
}

export async function fetchFirstVerifiedHadith(
  agent: AgentClient,
  hadithIds: string[] | undefined,
): Promise<HadithPayload | null> {
  if (!hadithIds?.length) return null
  for (const id of hadithIds) {
    try {
      const res = await fetch(`${agent.baseUrl}/hadith/${encodeURIComponent(id)}`)
      if (!res.ok) continue
      const data = (await res.json()) as HadithPayload & { verified?: boolean }
      if (data?.arabic && data?.english) {
        return {
          id: data.id || id,
          arabic: data.arabic,
          english: data.english,
          reference: data.reference || '',
          type: data.type,
        }
      }
    } catch {
      /* skip */
    }
  }
  return null
}

export function showHadithAndReflection(opts: {
  hadith: HadithPayload | null
  reflectionQuestion?: string
  minThinkSeconds?: number
}): Promise<void> {
  const minThink = Math.max(5, opts.minThinkSeconds ?? 5)
  return new Promise((resolve) => {
    if (!opts.hadith && !opts.reflectionQuestion) {
      resolve()
      return
    }

    const overlay = document.createElement('div')
    overlay.id = 'hadith-card-overlay'
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;' +
      'background:radial-gradient(ellipse at 50% 30%,#f7f1e3 0%,#e8dcc8 55%,#d4c4a8 100%);' +
      'padding:24px;opacity:0;transition:opacity .45s ease;'

    const card = document.createElement('div')
    card.style.cssText =
      'max-width:560px;width:100%;text-align:center;color:#2c2418;' +
      'font-family:Georgia,\"Times New Roman\",serif;'

    if (opts.hadith) {
      const arabic = document.createElement('p')
      arabic.lang = 'ar'
      arabic.dir = 'rtl'
      arabic.textContent = opts.hadith.arabic
      arabic.style.cssText =
        'font-family:\"Amiri\",\"Noto Naskh Arabic\",serif;font-size:clamp(1.6rem,4.2vw,2.35rem);' +
        'line-height:1.85;margin:0 0 1.1rem;font-weight:700;color:#1a1510;'

      const english = document.createElement('p')
      english.textContent = opts.hadith.english
      english.style.cssText =
        'font-size:clamp(1.05rem,2.4vw,1.25rem);line-height:1.55;margin:0 0 1.4rem;color:#3d3428;'

      const ref = document.createElement('p')
      ref.textContent = opts.hadith.reference
      ref.style.cssText =
        'font-size:0.85rem;letter-spacing:0.04em;margin:0 0 2rem;color:#6b5e4e;opacity:0.9;'

      card.append(arabic, english, ref)
    }

    if (opts.reflectionQuestion) {
      const label = document.createElement('p')
      label.textContent = 'Think about it'
      label.style.cssText =
        'font-size:0.78rem;text-transform:uppercase;letter-spacing:0.14em;margin:0 0 0.5rem;color:#8a7355;'

      const q = document.createElement('p')
      q.textContent = opts.reflectionQuestion
      q.style.cssText =
        'font-size:clamp(1.15rem,2.8vw,1.45rem);line-height:1.45;margin:0 0 1.6rem;color:#2c2418;font-weight:600;'

      card.append(label, q)
    }

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = 'Continue'
    btn.disabled = true
    btn.style.cssText =
      'appearance:none;border:0;border-radius:999px;padding:12px 28px;font:600 15px Georgia,serif;' +
      'background:#5c4a32;color:#f7f1e3;cursor:default;opacity:0;transition:opacity .35s ease;'
    card.appendChild(btn)
    overlay.appendChild(card)
    document.body.appendChild(overlay)
    requestAnimationFrame(() => {
      overlay.style.opacity = '1'
    })

    window.setTimeout(() => {
      btn.disabled = false
      btn.style.opacity = '1'
      btn.style.cursor = 'pointer'
    }, minThink * 1000)

    btn.addEventListener('click', () => {
      if (btn.disabled) return
      overlay.style.opacity = '0'
      window.setTimeout(() => {
        overlay.remove()
        resolve()
      }, 400)
    })
  })
}
