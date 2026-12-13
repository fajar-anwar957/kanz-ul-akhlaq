/**
 * Calm full-screen hadith / ayah card shown after the ending, before Continue.
 * Arabic (RTL) on top, English below, reference small at bottom.
 * Then reflection_question with ≥5s "Think about it" pause.
 */
import { hadithFromAhadees, type AgentClient } from '../agent/AgentClient'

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
      if (res.ok) {
        const data = (await res.json()) as HadithPayload & { verified?: boolean }
        if (data?.arabic && data?.english && data.verified !== false) {
          return {
            id: data.id || id,
            arabic: data.arabic,
            english: data.english,
            reference: data.reference || '',
            type: data.type,
          }
        }
      }
    } catch {
      /* the pdf copy is next */
    }
    const local = await hadithFromAhadees(id)
    if (local) return { id, ...local }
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
      'background:linear-gradient(165deg,#7ec8f5 0%,#b8e4ff 38%,#ffe9a8 72%,#ffd0e0 100%);' +
      'padding:20px;opacity:0;transition:opacity .45s ease;'

    const card = document.createElement('div')
    card.style.cssText =
      'max-width:560px;width:100%;text-align:center;color:#1f3a8a;' +
      'font-family:Nunito,Fredoka,\"Segoe UI\",system-ui,sans-serif;' +
      'background:linear-gradient(180deg,#fffef8,#fff6d8);' +
      'border:4px solid #1f3a8a;border-radius:28px;padding:22px 22px 20px;' +
      'box-shadow:0 8px 0 rgba(31,58,138,0.22),0 18px 40px rgba(31,58,138,0.18);'

    if (opts.hadith) {
      const badge = document.createElement('p')
      badge.textContent = '✨ A beautiful hadith'
      badge.style.cssText =
        'margin:0 0 12px;font-size:13px;font-weight:900;letter-spacing:0.04em;' +
        'text-transform:uppercase;color:#e0569a;'

      const arabic = document.createElement('p')
      arabic.lang = 'ar'
      arabic.dir = 'rtl'
      arabic.textContent = opts.hadith.arabic
      arabic.style.cssText =
        'font-family:\"Amiri\",\"Noto Naskh Arabic\",serif;font-size:clamp(1.55rem,4vw,2.2rem);' +
        'line-height:1.85;margin:0 0 1rem;font-weight:700;color:#1f3a8a;'

      const english = document.createElement('p')
      english.textContent = opts.hadith.english
      english.style.cssText =
        'font-size:clamp(1.05rem,2.4vw,1.28rem);line-height:1.55;margin:0 0 0.85rem;' +
        'color:#1f3a8a;font-weight:800;'

      const ref = document.createElement('p')
      ref.textContent = opts.hadith.reference
      ref.style.cssText =
        'font-size:0.85rem;letter-spacing:0.03em;margin:0 0 1.4rem;color:#4a5f8f;font-weight:700;'

      card.append(badge, arabic, english, ref)
    }

    if (opts.reflectionQuestion) {
      const label = document.createElement('p')
      label.textContent = '💭 Think about it'
      label.style.cssText =
        'display:inline-block;margin:0 0 0.55rem;padding:5px 12px;border-radius:999px;' +
        'background:#ffe08a;border:2px solid #1f3a8a;font-size:0.8rem;font-weight:900;' +
        'letter-spacing:0.06em;text-transform:uppercase;color:#1f3a8a;'

      const q = document.createElement('p')
      q.textContent = opts.reflectionQuestion
      q.style.cssText =
        'font-size:clamp(1.15rem,2.8vw,1.45rem);line-height:1.45;margin:0 0 1.35rem;' +
        'color:#1f3a8a;font-weight:900;'

      card.append(label, q)
    }

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = 'Continue'
    btn.disabled = true
    btn.style.cssText =
      'appearance:none;border:3px solid #1f3a8a;border-radius:999px;padding:12px 28px;' +
      'font:900 16px Nunito,Fredoka,system-ui,sans-serif;background:linear-gradient(180deg,#ffe08a,#f6c343);' +
      'color:#1f3a8a;cursor:default;opacity:0;transition:opacity .35s ease;box-shadow:0 4px 0 #c9971a;'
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
