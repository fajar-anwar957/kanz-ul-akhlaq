import { useEffect, useState } from 'react'
import { useProfile } from '../state/profile'
import { useDay } from '../state/day'
import { useRewards } from '../state/rewards'
import { useBillu } from '../state/billu'
import { useWorld } from '../state/world'
import { useSettings } from '../state/settings'
import { useLog } from '../state/log'

type PersistStore = {
  persist: {
    hasHydrated: () => boolean
    onFinishHydration: (fn: () => void) => () => void
  }
}

const stores = [useProfile, useDay, useRewards, useBillu, useWorld, useSettings, useLog] as unknown as PersistStore[]

export function useHydrated(): boolean {
  const [ok, setOk] = useState(() => stores.every((store) => store.persist.hasHydrated()))
  useEffect(() => {
    if (stores.every((store) => store.persist.hasHydrated())) {
      setOk(true)
      return
    }
    let left = stores.filter((store) => !store.persist.hasHydrated()).length
    const stops = stores.map((store) =>
      store.persist.onFinishHydration(() => {
        left -= 1
        if (left <= 0) setOk(true)
      }),
    )
    return () => stops.forEach((stop) => stop())
  }, [])
  return ok
}
