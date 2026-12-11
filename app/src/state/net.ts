import { create } from 'zustand'

type NetState = {
  online: boolean
  checked: boolean
  setOnline: (online: boolean) => void
}

export const useNet = create<NetState>()((set) => ({
  online: false,
  checked: false,
  setOnline: (online) => set({ online, checked: true }),
}))
