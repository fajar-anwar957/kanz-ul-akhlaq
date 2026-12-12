import type { ReactNode } from 'react'
import { speak } from '../speech'
import { useT } from '../i18n'

export function ReadAloud({ text, children }: { text: string; children: ReactNode }) {
  const { lang, t } = useT()
  return (
    <div className="read">
      <div>{children}</div>
      <button type="button" className="speaker" aria-label={t('read_aloud')} onClick={() => speak(text, lang)}>
        {'\u{1F50A}'}
      </button>
    </div>
  )
}
