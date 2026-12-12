## Desktop layout (responsive shell) — 2026-12-11 07:20

### Changed
- Removed phone-column `max-width: 480px` gutters. `.app-frame` is full width; desktop shell max ~1280–1440px.
- `ScreenShell` wraps content in `.screen-body`; `TabBar` becomes a left sidebar at >=1024px (Home, Missions, Play, Billu, Me) and stays bottom tabs below that.
- Desktop grids: Home (hero | plan), Missions (2-col cards), Play (4–5 col tiles), Me (profile | actions), Billu (stage | care), Story/Onboarding cinematic 16:9 stage + side copy.
- Tablet (768–1023): full-width single column, bottom tabs, 2–3 col card grids.
- Container queries on `.screen-body` for plan/game grids.

### Verified
- Geometry checks at 390 / 820 / 1440 for Home, Missions, Play, Billu, Me, Story, Onboarding.
- Screenshots saved under `checkpoints/prompt-1/`.

### Gaps
- Cursor sandbox cannot overwrite existing files under Documents (TCC). Edits live in `/tmp/kanz-kids-app` until synced into `app/`. Live Vite may still show `--app-max: 1440px` until CSS is copied.

### Screenshot set
- home-390, home-820, home-1440
- missions-390, play-390, onboarding-390, story-1440
- Geometry: 390 bottom tabs + single column; 820 full-width bottom tabs + 2–3 col grids; 1440 sidebar 220 + content, Home/Me/Billu multi-col, Play 5-col, Story 16:9 + side panel.

### Known follow-ups for later prompts
- Emoji icons and purple palette → Prompt 2
- Yusuf head crop / Billu scale → Prompt 3
- Empty icon-btn placeholder on onboarding step 0 → Prompt 5
