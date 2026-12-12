import type { ReactNode } from 'react'
import { WorldNav } from './WorldNav'

type Props = {
  children: ReactNode
  tabs?: boolean
  className?: string
}

/**
 * Visible immediately — never fade from opacity 0.
 * Most kid screens share the warm onboarding sky; hub / location keep their own world art.
 */
export function ScreenShell({ children, tabs = true, className = '' }: Props) {
  const keepOwnBg =
    className.includes('hub-shell') ||
    className.includes('loc-shell') ||
    className.includes('choose-hero') ||
    className.includes('zuzu-world-bg')
  const classes = [
    'screen',
    'screen-enter',
    tabs ? 'with-tabs' : '',
    keepOwnBg ? '' : 'zuzu-world-bg',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes} style={{ opacity: 1 }}>
      {tabs ? <WorldNav /> : null}
      <div className="screen-body" style={{ opacity: 1 }}>{children}</div>
    </div>
  )
}
