import { useZuzuCompanion } from './zuzuCompanion'
import { useZuzuChatSheet } from './zuzuChatSheet'
import { ensureZuzuCompanionChat } from './zuzuChatCompanionPatch'

type CompanionChat = {
  chatOpen?: boolean
  openChat?: () => void
  closeChat?: () => void
  toggleChat?: () => void
}

function companion(): CompanionChat {
  return useZuzuCompanion.getState() as CompanionChat
}

export function zuzuChatOpen(): void {
  ensureZuzuCompanionChat()
  const c = companion()
  if (c.openChat) c.openChat()
  else useZuzuChatSheet.getState().openChat()
}

export function zuzuChatClose(): void {
  const c = companion()
  if (c.closeChat) c.closeChat()
  else useZuzuChatSheet.getState().closeChat()
}

export function useZuzuChatOpen(): boolean {
  const sheetOpen = useZuzuChatSheet((s) => s.chatOpen)
  const companionOpen = useZuzuCompanion((s) => (s as CompanionChat).chatOpen)
  return companionOpen ?? sheetOpen
}

export function useZuzuChatClose(): () => void {
  const sheetClose = useZuzuChatSheet((s) => s.closeChat)
  return () => {
    const c = companion()
    if (c.closeChat) c.closeChat()
    else sheetClose()
  }
}