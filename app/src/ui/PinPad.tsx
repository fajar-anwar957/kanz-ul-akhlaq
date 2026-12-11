import { useState } from 'react'
import { Button } from '../design/Button'
import { useT } from '../i18n'

type Props = {
  title: string
  onDone: (pin: string) => void
  onCancel?: () => void
  error?: string
}

export function PinPad({ title, onDone, onCancel, error }: Props) {
  const { t } = useT()
  const [pin, setPin] = useState('')

  function push(digit: string) {
    const next = (pin + digit).slice(0, 4)
    setPin(next)
    if (next.length === 4) onDone(next)
  }

  return (
    <div className="pinpad">
      <h2 className="title">{title}</h2>
      <div className="pin-dots" aria-label={pin.length ? pin.replace(/\d/g, '•') : t('pin_prompt')}>
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className={index < pin.length ? 'dot on' : 'dot'} />
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="pin-grid">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((key) => (
          <button
            key={key}
            type="button"
            className="pin-key"
            onClick={() => {
              if (key === '⌫') setPin((value) => value.slice(0, -1))
              else if (key === 'OK') {
                if (pin.length === 4) onDone(pin)
              } else push(key)
            }}
          >
            {key}
          </button>
        ))}
      </div>
      {onCancel ? (
        <Button variant="ghost" onClick={onCancel}>
          {t('back')}
        </Button>
      ) : null}
    </div>
  )
}
