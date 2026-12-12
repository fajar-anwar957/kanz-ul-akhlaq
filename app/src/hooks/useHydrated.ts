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

/** Never hang on a blank/skeleton forever if a store misses hydration. */
const HYDRATE_TIMEOUT_MS = 1200

export function useHydrated(): boolean {
  const [ok, setOk] = useState(() => stores.every((store) => store.persist.hasHydrated()))

  useEffect(() => {
    if (stores.every((store) => store.persist.hasHydrated())) {
      setOk(true)
      return
    }

    let left = stores.filter((store) => !store.persist.hasHydrated()).length
    const finish = () => setOk(true)

    const stops = stores.map((store) =>
      store.persist.onFinishHydration(() => {
        left -= 1
        if (left <= 0) finish()
      }),
    )

    // Safety: localStorage races / missing callbacks must not leave a white screen.
    const timeout = window.setTimeout(finish, HYDRATE_TIMEOUT_MS)

    return () => {
      window.clearTimeout(timeout)
      stops.forEach((stop) => stop())
    }
  }, [])

  return ok
}
