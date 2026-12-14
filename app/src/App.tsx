import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ZuzuCompanion } from './design/ZuzuCompanion'
import { ZuzuChatTab } from './design/ZuzuChatTab'
import { ThemedBack } from './design/ThemedBack'
import { RouteErrorBoundary, RouteErrorBoundaryWithReset } from './design/RouteErrorBoundary'
import { useProfile } from './state/profile'
import { useSettings } from './state/settings'
import { useBillu } from './state/billu'
import { useHydrated } from './hooks/useHydrated'
import { applyLang } from './i18n'
import { primeVoices } from './speech'
import { ping, postScreenTime } from './agent/client'
import { todayKey } from './lib/date'
import { MovementBreak, RestGate } from './screens/rest/RestGate'
import { Onboarding } from './screens/onboarding/Onboarding'
import { ChooseHeroScreen } from './screens/hero/ChooseHero'
import { Home } from './screens/home/Home'
import { Missions } from './screens/missions/Missions'
import { PlayScreen, GamePage } from './screens/play/Play'
import { BilluScreen } from './screens/billu/Billu'
import { RoomScreen, GardenScreen, ShopScreen } from './screens/room/Decor'
import { StoryScreen } from './screens/story/Story'
import { LibraryStoriesScreen } from './screens/stories/LibraryStories'
import { LibraryStoryPlayScreen } from './screens/stories/LibraryStoryPlay'
import { ParentSetupScreen } from './screens/parent/ParentSetup'
import { PrayersScreen } from './screens/prayers/Prayers'
import { faithOn } from './lib/faith'
import { NightScreen } from './screens/night/Night'
import { BadgesScreen, MeScreen } from './screens/me/Me'
import { ParentScreen } from './screens/parent/Parent'
import { ThinkingScreen } from './screens/thinking/Thinking'
import { FeedbackScreen } from './screens/feedback/Feedback'
import { LocationScreen } from './screens/world/Location'
import { FriendsScreen } from './screens/friends/Friends'
import { DevLab, DevMascot, DevShots } from './screens/dev/Dev'

function HomeGate() {
  const onboarded = useProfile((state) => state.onboarded)
  if (!onboarded) return <Navigate to="/onboarding" replace />
  return <Home />
}

export function App() {
  const hydrated = useHydrated()
  const lang = useProfile((state) => state.language)
  useEffect(() => {
    applyLang(lang)
  }, [lang])
  useEffect(() => {
    primeVoices()
    void ping()
    let sentMinute = -1
    const id = window.setInterval(() => {
      if (document.hidden || !document.hasFocus()) return
      const day = todayKey()
      const before = useSettings.getState()
      const limit = before.screenLimitMin
      const unlocked = before.screenUnlockDay === day && Boolean(before.screenUnlockDay)
      const alreadyLocked = limit > 0 && !unlocked && before.screenUsedSec >= limit * 60 + before.screenAllowanceSec
      if (!alreadyLocked) useSettings.getState().tickScreen(15, day)
      const childId = useProfile.getState().activeId
      if (childId) useBillu.getState().tick(childId)
      const minutes = Math.floor(useSettings.getState().screenUsedSec / 60)
      if (childId && minutes !== sentMinute) {
        sentMinute = minutes
        void postScreenTime({
          child_id: childId,
          date: day,
          minutes,
          limit_minutes: useSettings.getState().screenLimitMin,
          reached: false,
        })
      }
    }, 15000)
    return () => window.clearInterval(id)
  }, [])
  if (!hydrated) {
    return (
      <div className="app-frame">
        <div className="screen screen-enter">
          <div className="screen-body">
            <p className="tiny" style={{ marginTop: 24 }}>Loading Kanz…</p>
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        </div>
      </div>
    )
  }
  return (
    <BrowserRouter>
      <div className="app-frame">
        {/* Routes isolated: a Zuzu/WebGL chrome hiccup must not blank Daily Tasks etc. */}
        <RouteErrorBoundaryWithReset>
          <Routes>
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/choose-hero" element={<ChooseHeroScreen />} />
            <Route path="/dev/mascot" element={<DevMascot />} />
            <Route path="/dev/lab" element={<DevLab />} />
            <Route path="/dev/shots" element={<DevShots />} />
            <Route path="/" element={<HomeGate />} />
            <Route path="/world/:placeId" element={<LocationScreen />} />
            <Route path="/friends" element={<FriendsScreen />} />
            <Route path="/missions" element={<Missions />} />
            <Route path="/daily-tasks" element={<Navigate to="/missions" replace />} />
            <Route path="/play" element={<PlayScreen />} />
            <Route path="/play/:gameId" element={<GamePage />} />
            <Route path="/billu" element={<BilluScreen />} />
            <Route path="/room" element={<RoomScreen />} />
            <Route path="/garden" element={<GardenScreen />} />
            <Route path="/shop" element={<ShopScreen />} />
            <Route path="/story" element={<StoryScreen />} />
            <Route path="/stories" element={<LibraryStoriesScreen />} />
            <Route path="/stories/:storyId" element={<LibraryStoryPlayScreen />} />
            <Route path="/parent-setup" element={<ParentSetupScreen />} />
            <Route path="/prayers" element={faithOn() ? <PrayersScreen /> : <Navigate to="/" replace />} />
            <Route path="/night" element={<NightScreen />} />
            <Route path="/me" element={<MeScreen />} />
            <Route path="/badges" element={<BadgesScreen />} />
            <Route path="/parent" element={<ParentScreen />} />
            <Route path="/thinking" element={<ThinkingScreen />} />
            <Route path="/feedback" element={<FeedbackScreen />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </RouteErrorBoundaryWithReset>
        <RouteErrorBoundary soft resetKey="chrome">
          <ThemedBack />
          <ZuzuCompanion />
          <ZuzuChatTab />
          <MovementBreak />
          <RestGate />
        </RouteErrorBoundary>
      </div>
    </BrowserRouter>
  )
}
