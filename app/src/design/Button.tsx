import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { play } from '../sound'
import { haptic } from '../haptics'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'gold' | 'ghost' | 'pink'
  children: ReactNode
}

export function Button({ variant = 'primary', children, onClick, type = 'button', className = '', ...rest }: Props) {
  return (
    <button
      type={type}
      className={`btn ${variant} ${className}`.trim()}
      onClick={(event) => {
        play('tap')
        haptic(8)
        onClick?.(event)
      }}
      {...rest}
    >
      {children}
    </button>
  )
}
