import type { ReactNode, MouseEventHandler, FocusEventHandler } from 'react'

type Props = {
  children: ReactNode
  className?: string
  onClick?: () => void
  onMouseEnter?: MouseEventHandler<HTMLDivElement>
  onFocus?: FocusEventHandler<HTMLDivElement>
}

/** Plain card — no opacity-0 entrance that can stick blank on first paint. */
export function Card({ children, className = '', onClick, onMouseEnter, onFocus }: Props) {
  return (
    <div
      className={`card card-enter ${className}`.trim()}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onClick()
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  )
}
