export type LibraryStory = {
  id: string
  title: string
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
export const LIBRARY_STORIES: LibraryStory[] = [
  { id: 'lib_001_missing_pencil', title: 'The Missing Pencil', value: 'honesty', place: 'school', picture: PLACE_PICTURE.school },
  { id: 'lib_002_billu_bookcase', title: 'Billu on the Bookcase', value: 'kindness_to_animals', place: 'home', picture: '🐱' },
  { id: 'lib_003_dada_glasses', title: "Dada Jan's Lost Glasses", value: 'respect_for_elders', place: 'home', picture: PLACE_PICTURE.home },
  { id: 'lib_004_too_much_change', title: 'Too Much Change', value: 'honesty', place: 'city', picture: PLACE_PICTURE.city },
  { id: 'lib_005_missing_eggs', title: 'The Case of the Missing Eggs', value: 'honesty', place: 'outdoor', picture: PLACE_PICTURE.outdoor },
  { id: 'lib_006_thirsty_calf', title: 'The Thirsty Calf', value: 'keeping_promises', place: 'outdoor', picture: '🐄' },
  { id: 'lib_007_last_slice', title: 'The Last Slice of Cake', value: 'sharing', place: 'kitchen', picture: PLACE_PICTURE.kitchen },
  { id: 'lib_008_lost_wallet', title: 'The Wallet by the Bench', value: 'honesty', place: 'city', picture: PLACE_PICTURE.city },
  { id: 'lib_009_quiet_masjid', title: 'Quiet in the Masjid', value: 'respect_for_elders', place: 'mosque', picture: PLACE_PICTURE.mosque },
  { id: 'lib_010_masked_man', title: 'The Masked Man Near the Shop', value: 'staying_safe', place: 'city', picture: '🛡️' },
]