import { play } from '../sound'
import { haptic } from '../haptics'
import { useZuzuCompanion } from '../state/zuzuCompanion'
import type { ZuzuReact } from '../state/zuzuCompanion'
import { ensureZuzuChatUi } from '../design/zuzuChatBootstrap'
import { zuzuChatOpen } from '../state/zuzuChatState'

export function openZuzuChat(reactKind: ZuzuReact = 'wave'): void {
  ensureZuzuChatUi()
  play('tap')
  haptic(10)
  useZuzuCompanion.getState().react(reactKind)
  zuzuChatOpen()
}