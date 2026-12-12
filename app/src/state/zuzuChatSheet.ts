import { create } from 'zustand'

type ZuzuChatSheetState = {
  chatOpen: boolean
  openChat: () => void
  closeChat: () => void
  toggleChat: () => void
}

export const useZuzuChatSheet = create<ZuzuChatSheetState>()((set, get) => ({
  chatOpen: false,
  openChat: () => set({ chatOpen: true }),
  closeChat: () => set({ chatOpen: false }),
  toggleChat: () => set({ chatOpen: !get().chatOpen }),
}))