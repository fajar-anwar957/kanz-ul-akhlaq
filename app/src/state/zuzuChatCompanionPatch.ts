import { useZuzuCompanion } from './zuzuCompanion'

type CompanionChat = {
  chatOpen?: boolean
  openChat?: () => void
  closeChat?: () => void
  toggleChat?: () => void
}

let patched = false

/** Runtime chat fields on the companion store (when zuzuCompanion.ts cannot be edited). */
export function ensureZuzuCompanionChat(): void {
  if (patched) return
  patched = true
  const c = useZuzuCompanion.getState() as CompanionChat
  if (c.openChat && c.closeChat) return

  useZuzuCompanion.setState({
    chatOpen: false,
    openChat: () => useZuzuCompanion.setState({ chatOpen: true }),
    closeChat: () => useZuzuCompanion.setState({ chatOpen: false }),
    toggleChat: () => {
      const open = Boolean((useZuzuCompanion.getState() as CompanionChat).chatOpen)
      useZuzuCompanion.setState({ chatOpen: !open })
    },
  } as Partial<CompanionChat>)
}