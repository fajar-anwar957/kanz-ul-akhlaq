import type { ReactNode, MouseEventHandler, FocusEventHandler } from 'react'
import { motion } from 'framer-motion'

type Props = {
  children: ReactNode
  className?: string
  onClick?: () => void
  onMouseEnter?: MouseEventHandler<HTMLDivElement>
  onFocus?: FocusEventHandler<HTMLDivElement>
}

export function Card({ children, className = '', onClick, onMouseEnter, onFocus }: Props) {
  return (
    <motion.div
      className={`card ${className}`.trim()}
      initial={{ scale: 0.96, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {children}
    </motion.div>
  )
}
