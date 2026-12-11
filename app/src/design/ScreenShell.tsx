import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { WorldNav } from './WorldNav'

type Props = {
  children: ReactNode
  tabs?: boolean
  className?: string
}

export function ScreenShell({ children, tabs = true, className = '' }: Props) {
  return (
    <motion.div
      className={`screen ${tabs ? 'with-tabs' : ''} ${className}`.trim()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {tabs ? <WorldNav /> : null}
      <div className="screen-body">{children}</div>
    </motion.div>
  )
}
