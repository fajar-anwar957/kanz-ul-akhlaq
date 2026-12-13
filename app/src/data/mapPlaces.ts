import { FAITH_PLACES, faithOn } from '../lib/faith'
/** Interactive neighbourhood hubs: positions tuned to world_hub.jpg */

export type MapPlaceId = 'mosque' | 'home' | 'school' | 'park' | 'kitchen' | 'city' | 'yard' | 'stories'

export type MapActivity = {
  id: string
  title: string
  blurb: string
  to: string
  icon: string
}

export type MapPlace = {
  id: MapPlaceId
  label: string
  labelUr: string
  labelRoman: string
  color: string
  description: string
  left: number
  top: number
  scene: string
  emoji: string
  unlockAt: number
  route: string
  activities: MapActivity[]
  npcs: string[]
  spots: { id: string; label: string; reward: number }[]
}

export const MAP_PLACES: MapPlace[] = [
  {
    id: 'mosque',
    label: 'Mosque',
    labelUr: 'مسجد',
    labelRoman: 'Masjid',
    color: '#9b59d0',
    description: 'Golden domes and quiet courtyards. Learn wudu, salah, and kind manners.',
    left: 18,
    top: 36,
    scene: 'masjid_courtyard_day',
    emoji: '🕌',
    unlockAt: 0,
    route: '/world/mosque',
    npcs: ['Bilal', 'Dada'],
    activities: [
      { id: 'wudu', title: 'Wudu steps', blurb: 'Wash in the right order', to: '/play/wudu', icon: '💧' },
      { id: 'salah', title: 'Salah order', blurb: 'Practice the prayer steps', to: '/play/salah', icon: '🙏' },
      { id: 'dua', title: 'Dua memory', blurb: 'Match Arabic and meaning', to: '/play/dua-memory', icon: '📿' },
      { id: 'prayers', title: 'Five lamps', blurb: 'Light today’s prayers', to: '/prayers', icon: '🕯️' },
    ],
    spots: [
      { id: 'minaret', label: 'Look up the minaret', reward: 8 },
      { id: 'fountain', label: 'Splash the courtyard fountain', reward: 6 },
      { id: 'mat', label: 'Straighten a prayer mat', reward: 10 },
    ],
  },
  {
    id: 'home',
    label: 'Home',
    labelUr: 'گھر',
    labelRoman: 'Ghar',
    color: '#e0569a',
    description: 'Our red-roof house. Say salam, tidy rooms, and spend time with family.',
    left: 48,
    top: 26,
    scene: 'home_courtyard_day',
    emoji: '🏠',
    unlockAt: 0,
    route: '/world/home',
    npcs: ['Ammi', 'Abbu', 'Billu'],
    activities: [
      { id: 'room', title: 'My room', blurb: 'Decorate and dress up', to: '/room', icon: '🛏️' },
      { id: 'lost', title: 'Lost & found', blurb: 'Find missing things', to: '/play/lost-found', icon: '🔍' },
      { id: 'story', title: 'Family story', blurb: 'Read today’s story', to: '/story', icon: '📖' },
      { id: 'night', title: 'Good night', blurb: 'Wind down kindly', to: '/night', icon: '🌙' },
    ],
    spots: [
      { id: 'door', label: 'Knock on the door', reward: 5 },
      { id: 'garden', label: 'Water the front flowers', reward: 8 },
      { id: 'window', label: 'Wave from the window', reward: 6 },
    ],
  },
  {
    id: 'school',
    label: 'School',
    labelUr: 'اسکول',
    labelRoman: 'School',
    color: '#f0c419',
    description: 'Clock tower, yellow bus, and classrooms full of learning adventures.',
    left: 78,
    top: 30,
    scene: 'classroom_day',
    emoji: '📚',
    unlockAt: 0,
    route: '/world/school',
    npcs: ['Professor Aslam', 'Friends'],
    activities: [
      { id: 'stories', title: 'Story stall', blurb: 'Classic library tales', to: '/stories', icon: '📚' },
      { id: 'letters', title: 'Arabic letters', blurb: 'Trace beautiful letters', to: '/play/letters', icon: 'ا' },
      { id: 'good', title: 'Good or not', blurb: 'Choose the kind choice', to: '/play/good-or-not', icon: '✅' },
      { id: 'thinking', title: 'Thinking log', blurb: 'See what you learned', to: '/thinking', icon: '🧠' },
      { id: 'yard', title: 'School yard', blurb: 'Run and play', to: '/play/runner', icon: '🏃' },
    ],
    spots: [
      { id: 'bus', label: 'Board the yellow bus', reward: 8 },
      { id: 'bell', label: 'Ring the school bell', reward: 7 },
      { id: 'desk', label: 'Sharpen a pencil', reward: 5 },
    ],
  },
  {
    id: 'park',
    label: 'Park',
    labelUr: 'پارک',
    labelRoman: 'Park',
    color: '#3ecf6e',
    description: 'Gazebo, pond, swan, and soft grass, perfect for games with friends.',
    left: 20,
    top: 58,
    scene: 'park_day',
    emoji: '🌳',
    unlockAt: 0,
    route: '/world/park',
    npcs: ['Billu', 'Friends'],
    activities: [
      { id: 'stories', title: 'Story tent', blurb: 'Play a library adventure', to: '/stories', icon: '📖' },
      { id: 'find', title: 'Find Billu', blurb: 'Where is the cat hiding?', to: '/play/find-billu', icon: '🐱' },
      { id: 'run', title: 'Park runner', blurb: 'Jump and collect stars', to: '/play/runner', icon: '⭐' },
      { id: 'garden', title: 'Garden plot', blurb: 'Grow your plants', to: '/garden', icon: '🌸' },
      { id: 'billu', title: 'Care for Billu', blurb: 'Feed and play', to: '/billu', icon: '🐾' },
    ],
    spots: [
      { id: 'swing', label: 'Push the swing', reward: 6 },
      { id: 'swan', label: 'Greet the swan', reward: 8 },
      { id: 'bridge', label: 'Cross the little bridge', reward: 7 },
    ],
  },
  {
    id: 'kitchen',
    label: 'Kitchen',
    labelUr: 'باورچی خانہ',
    labelRoman: 'Kitchen',
    color: '#6c63ff',
    description: 'Open kitchen with fridge, stove, and a table ready for helping Ammi.',
    left: 80,
    top: 56,
    scene: 'home_kitchen_day',
    emoji: '🍳',
    unlockAt: 0,
    route: '/world/kitchen',
    npcs: ['Ammi', 'Mariyam'],
    activities: [
      { id: 'cook', title: 'Make roti', blurb: 'Knead, roll, and flip', to: '/play/kitchen', icon: '🫓' },
      { id: 'lostk', title: 'Kitchen find', blurb: 'Spot missing tools', to: '/play/lost-found', icon: '🥄' },
      { id: 'missions', title: 'Help missions', blurb: 'Today’s kind deeds', to: '/missions', icon: '⭐' },
      { id: 'shop', title: 'Grocery shop', blurb: 'Spend coins on treats', to: '/shop', icon: '🛒' },
    ],
    spots: [
      { id: 'fridge', label: 'Open the fridge carefully', reward: 6 },
      { id: 'table', label: 'Set one plate', reward: 8 },
      { id: 'steam', label: 'Smell the warm steam', reward: 5 },
    ],
  },
  {
    id: 'city',
    label: 'City',
    labelUr: 'شہر',
    labelRoman: 'Shehar',
    color: '#4aa8ff',
    description: 'Tall glass towers, palm trees, busy roads, and friendly neighbours.',
    left: 22,
    top: 80,
    scene: 'street_day',
    emoji: '🏙️',
    unlockAt: 1,
    route: '/world/city',
    npcs: ['Uncle Saeed', 'Aunty Amina'],
    activities: [
      { id: 'goodc', title: 'City choices', blurb: 'Stay safe and kind', to: '/play/good-or-not', icon: '🚦' },
      { id: 'run2', title: 'Street dash', blurb: 'Dodge and collect', to: '/play/runner', icon: '🏎️' },
      { id: 'story2', title: 'City story', blurb: 'A tale from town', to: '/story', icon: '📘' },
      { id: 'friends', title: 'Meet friends', blurb: 'Say salam to pals', to: '/friends', icon: '👋' },
    ],
    spots: [
      { id: 'car', label: 'Wave at a passing car', reward: 5 },
      { id: 'shopfront', label: 'Peek in a shop window', reward: 7 },
      { id: 'palm', label: 'Count the palm trees', reward: 6 },
    ],
  },
  {
    id: 'stories',
    label: 'Stories',
    labelUr: 'کہانیاں',
    labelRoman: 'Kahaniyan',
    color: '#ff7eb9',
    description: 'A bright story tent with shelves of classic adventures to play.',
    left: 14,
    top: 64,
    scene: 'park_day',
    emoji: '📖',
    unlockAt: 0,
    route: '/stories',
    npcs: ['Zuzu'],
    activities: [
      { id: 'browse', title: 'Pick a story', blurb: 'Ten library episodes', to: '/stories', icon: '📚' },
      { id: 'today', title: "Today's story", blurb: 'Motion story in app', to: '/story', icon: '✨' },
    ],
    spots: [
      { id: 'books', label: 'Straighten the story books', reward: 8 },
      { id: 'bench', label: 'Sit and listen', reward: 6 },
      { id: 'lamp', label: 'Polish the reading lamp', reward: 7 },
    ],
  },
  {
    id: 'yard',
    label: 'Shop',
    labelUr: 'دکان',
    labelRoman: 'Dukan',
    color: '#e67e22',
    description: 'Change your character, dress up, and pick fun things for your world.',
    left: 76,
    top: 80,
    scene: 'farm_day',
    emoji: '🛒',
    unlockAt: 0,
    route: '/shop',
    npcs: ['Zuzu'],
    activities: [
      { id: 'hero', title: 'Change character', blurb: 'Play as Yusuf, Bilal, or Shamma', to: '/choose-hero', icon: '🎭' },
      { id: 'dress', title: 'Dressing room', blurb: 'Kurta, cap, and colours', to: '/room', icon: '👗' },
      { id: 'buy', title: 'Buy treats', blurb: 'Furniture, toys, and more', to: '/shop', icon: '🛍️' },
      { id: 'garden2', title: 'Garden shelf', blurb: 'Plant something new', to: '/garden', icon: '🪴' },
    ],
    spots: [
      { id: 'mirror', label: 'Check the dressing mirror', reward: 8 },
      { id: 'rack', label: 'Straighten the clothes rack', reward: 6 },
      { id: 'counter', label: 'Tap the shop counter', reward: 7 },
    ],
  },
]

/** Places shown in this build. The mosque only appears when faith features are on. */
export function visiblePlaces(): MapPlace[] {
  return MAP_PLACES.filter((p) => faithOn() || !FAITH_PLACES.has(p.id))
}

export function placeById(id: string): MapPlace | undefined {
  return visiblePlaces().find((p) => p.id === id)
}
