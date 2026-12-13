import { FAITH_STORIES, faithOn } from '../lib/faith'

export type LibraryStory = {
  id: string
  title: string
  /** One sentence a child can read before they tap play. */
  hook: string
  value: string
  place: string
  picture: string
}

const PLACE_PICTURE: Record<string, string> = {
  school: '/scenes/classroom_day.svg',
  home: '/scenes/home_courtyard_day.svg',
  city: '/scenes/street_day.svg',
  outdoor: '/scenes/farm_day.svg',
  kitchen: '/scenes/home_kitchen_day.svg',
  mosque: '/scenes/masjid_courtyard_day.svg',
}

/** Authored library episodes (old 3D game), lib_001 first. */
const ALL_LIBRARY_STORIES: LibraryStory[] = [
  { id: 'lib_001_missing_pencil', title: 'The Missing Pencil', hook: 'A pencil vanished from the desk. Can you find it and tell the truth?', value: 'honesty', place: 'school', picture: PLACE_PICTURE.school },
  { id: 'lib_002_billu_bookcase', title: 'Billu on the Bookcase', hook: 'Billu climbed too high! Help him down with gentle hands.', value: 'kindness_to_animals', place: 'home', picture: '🐱' },
  { id: 'lib_003_dada_glasses', title: "Dada Jan's Lost Glasses", hook: 'Dada Jan cannot read his book. His glasses are hiding — will you look?', value: 'respect_for_elders', place: 'home', picture: PLACE_PICTURE.home },
  { id: 'lib_004_too_much_change', title: 'Too Much Change', hook: 'The shopkeeper gave extra coins. What does an honest heart do?', value: 'honesty', place: 'city', picture: PLACE_PICTURE.city },
  { id: 'lib_005_missing_eggs', title: 'The Case of the Missing Eggs', hook: 'The eggs are gone from the coop. Follow the clues around the farm.', value: 'honesty', place: 'outdoor', picture: PLACE_PICTURE.outdoor },
  { id: 'lib_006_thirsty_calf', title: 'The Thirsty Calf', hook: 'You promised the calf a drink of water. Will you keep your word?', value: 'keeping_promises', place: 'outdoor', picture: '🐄' },
  { id: 'lib_007_last_slice', title: 'The Last Slice of Cake', hook: 'One slice of cake is left. Can you share it fairly?', value: 'sharing', place: 'kitchen', picture: PLACE_PICTURE.kitchen },
  { id: 'lib_008_lost_wallet', title: 'The Wallet by the Bench', hook: 'A wallet sits on the bench and nobody is watching. What will you do?', value: 'honesty', place: 'city', picture: PLACE_PICTURE.city },
  { id: 'lib_009_quiet_masjid', title: 'Quiet in the Masjid', hook: 'The masjid is a quiet place. Help everyone listen and be still.', value: 'respect_for_elders', place: 'mosque', picture: PLACE_PICTURE.mosque },
  { id: 'lib_010_masked_man', title: 'The Stranger by the Shop', hook: 'Someone you do not know asks you to come closer. Stay with your grown-up.', value: 'staying_safe', place: 'city', picture: '🛡️' },
]

/** Faith stories (Quiet in the Masjid) only show when faith features are on. */
export const LIBRARY_STORIES: LibraryStory[] = ALL_LIBRARY_STORIES.filter(
  (story) => faithOn() || !FAITH_STORIES.has(story.id),
)
