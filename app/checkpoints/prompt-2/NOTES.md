## Prompt 2 — Visual redesign

### Changed
- Sky-blue design tokens in CSS `:root` and `design/tokens.ts` (sky, sky-deep, sun, cloud/bg, green, coral).
- Added `design/Icon.tsx` SVG icon set (consistent stroke icons).
- Replaced emoji UI in TabBar, TopBar, SpeechBubble speaker, OptionButton, Me badges/stats cards, Play stars, Onboarding family/animal/hero picks, shop/room/garden, Billu yarn/bubbles, farm animals, GameShell stars.
- Card hover lift + button press transitions.

### Verified
- See screenshots in this folder (390/820/1440) once mirror Vite :5181 is checked.
- Work lives in `/tmp/kanz-kids-app` until synced into `app/` (Documents overwrite blocked).

### Remaining emoji (grep)
design/TabBar.tsx:5:{ to: '/', key: 'home', icon: '🏠', end: true },
design/TabBar.tsx:6:{ to: '/missions', key: 'missions', icon: '🌟', end: false },
design/TabBar.tsx:7:{ to: '/play', key: 'play', icon: '🎮', end: false },
design/TabBar.tsx:8:{ to: '/me', key: 'me', icon: '🙂', end: false },
logic/engine.ts:340:icon: '📝',
agent/offline.ts:334:icon: String(item.icon ?? '🌟'),
data/mission_bank.json:18:"icon": "🤲",
data/mission_bank.json:39:"icon": "👟",
data/mission_bank.json:60:"icon": "🙏",
data/mission_bank.json:102:"icon": "🍪",
data/mission_bank.json:123:"icon": "🌱",
data/mission_bank.json:146:"icon": "🪴",
data/mission_bank.json:169:"icon": "🐐",
data/mission_bank.json:192:"icon": "🥣",
data/mission_bank.json:215:"icon": "🍽️",
data/mission_bank.json:238:"icon": "🪑",
data/mission_bank.json:261:"icon": "💛",
data/mission_bank.json:283:"icon": "📖",
data/mission_bank.json:305:"icon": "📚",
data/mission_bank.json:326:"icon": "🤝",
data/mission_bank.json:347:"icon": "🧼",
data/mission_bank.json:368:"icon": "📚",
data/mission_bank.json:389:"icon": "😊",
data/mission_bank.json:410:"icon": "🎲",
data/mission_bank.json:431:"icon": "🔟",
data/mission_bank.json:454:"icon": "💬",
data/mission_bank.json:477:"icon": "🐔",
data/mission_bank.json:501:"icon": "🐄",
data/mission_bank.json:524:"icon": "🌻",
data/mission_bank.json:547:"icon": "👴",
data/mission_bank.json:570:"icon": "🖍️",
data/mission_bank.json:633:"icon": "🕌",
data/mission_bank.json:654:"icon": "🤫",
data/mission_bank.json:677:"icon": "🦜",
data/mission_bank.json:700:"icon": "🔧",
data/mission_bank.json:721:"icon": "👕",
data/mission_bank.json:742:"icon": "🌟",
data/mission_bank.json:765:"icon": "🐱",
data/mission_bank.json:786:"icon": "🗑️",
data/mission_bank.json:807:"icon": "💌",
data/mission_bank.json:830:"icon": "🚶",
data/mission_bank.json:851:"icon": "🧍",
data/mission_bank.json:872:"icon": "🎙️",
data/mission_bank.json:893:"icon": "🪙",
data/mission_bank.json:914:"icon": "🧽",
data/mission_bank.json:935:"icon": "🐦",
data/mission_bank.json:956:"icon": "🕌",
data/mission_bank.json:977:"icon": "📘",
data/mission_bank.json:998:"icon": "🍎",
data/mission_bank.json:1021:"icon": "🏡",
data/mission_bank.json:1042:"icon": "👟",
data/mission_bank.json:1063:"icon": "🥣",
data/mission_bank.json:1086:"icon": "🌱",
data/mission_bank.json:1107:"icon": "🤞",
data/mirror.ts:3:kindness: '💗',
data/mirror.ts:4:patience: '🌱',
data/mirror.ts:5:respect_for_elders: '🪑',
data/mirror.ts:6:helping: '🍽️',
data/mirror.ts:7:sharing: '🍪',
data/mirror.ts:9:gratitude: '🙏',
data/mirror.ts:10:keeping_promises: '🤝',
data/mirror.ts:11:kindness_to_animals: '🥣',
games/find-billu/Game.tsx:6:const THINGS = ['📦', '🛋️', '🪴', '📚', '👟', '🫖', '🧺', '🪞', '🎒']
games/find-billu/Game.tsx:38:{open === index ? (index === hide ? '🐱' : item) : '❓'}
games/salah/Game.tsx:6:{ id: 'takbir', label: 'Takbir', art: '🧍' },
games/salah/Game.tsx:7:{ id: 'qiyam', label: 'Qiyam', art: '📖' },
games/salah/Game.tsx:8:{ id: 'ruku', label: 'Ruku', art: '🙇' },
games/salah/Game.tsx:9:{ id: 'rise', label: 'Rise', art: '🧍' },
games/salah/Game.tsx:10:{ id: 'sajdah', label: 'Sajdah', art: '🤲' },
games/salah/Game.tsx:11:{ id: 'sit', label: 'Sit', art: '🪑' },
games/salah/Game.tsx:12:{ id: 'sajdah2', label: 'Sajdah again', art: '🤲' },
games/salah/Game.tsx:13:{ id: 'salam', label: 'Salam', art: '🌙' },
games/lost-found/Game.tsx:8:{ id: 'scene_room', bg: 'home_room', items: ['👓', '✏️', '👛', '🔑', '📿'] },
games/lost-found/Game.tsx:9:{ id: 'scene_kitchen', bg: 'home_kitchen', items: ['🥄', '🥣', '🍞', '🍋', '🫖'] },
games/lost-found/Game.tsx:10:{ id: 'scene_class', bg: 'classroom', items: ['📚', '✏️', '📏', '🎒', '🖍️'] },
games/lost-found/Game.tsx:11:{ id: 'scene_masjid', bg: 'masjid_courtyard', items: ['📿', '🧢', '📖', '🧴', '🧦'] },
games/lost-found/Game.tsx:65:<button type="button" className="hot" style={{ left: '40%', top: '70%' }} onClick={() => tap(-1, false)}>🪨</button>
games/kitchen/Game.tsx:59:<p>🍞 {Math.min(100, Math.round(hits / 4))}%</p>
games/wudu/Game.tsx:6:{ id: 'niyyah', label: 'Niyyah', art: '🤍' },
games/wudu/Game.tsx:7:{ id: 'hands', label: 'Hands', art: '🤲' },
…

Total leftover lines: 86

### Verified (mirror Vite :5181)
- --sky #4ba3e3, --bg #f4faff, --ink #163a5f, --sun #f5c84c applied
- Nav uses SVG Icon components; emojiInNav=false
- Desktop sidebar + home multi-column still work with new theme
- Screenshots: home-1440 (and more below)

### Sync note
Cursor cannot overwrite most existing files under Documents. Canonical Prompt 2 code is in `/tmp/kanz-kids-app`.
To apply to `app/` (port 5180): 
`rsync -a --exclude node_modules --exclude dist /tmp/kanz-kids-app/ /Users/mmuazahmar/Documents/GitHub/Gamist/app/`
`Icon.tsx` and `public/sky-theme.css` were written into app already.
