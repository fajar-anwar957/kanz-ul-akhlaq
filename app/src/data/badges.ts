export type BadgeDef = { id: string; emoji: string; titleKey: string }

export const BADGES: BadgeDef[] = [
  { id: 'ammi_helper', emoji: '🍽️', titleKey: 'badge_ammi' },
  { id: 'truth_teller', emoji: '⭐', titleKey: 'badge_truth' },
  { id: 'five_lamps', emoji: '🕌', titleKey: 'badge_lamps' },
  { id: 'billu_friend', emoji: '🐱', titleKey: 'badge_billu' },
  { id: 'seven_flame', emoji: '🔥', titleKey: 'badge_flame' },
  { id: 'story_heart', emoji: '📖', titleKey: 'badge_story' },
  { id: 'player', emoji: '🎮', titleKey: 'badge_play' },
  { id: 'kind_star', emoji: '💗', titleKey: 'badge_kind' },
  { id: 'patient_heart', emoji: '🌱', titleKey: 'badge_patient' },
  { id: 'clean_hands', emoji: '✨', titleKey: 'badge_clean' },
  { id: 'grateful', emoji: '🙏', titleKey: 'badge_thanks' },
  { id: 'promise', emoji: '🤝', titleKey: 'badge_promise' },
  { id: 'animal_pal', emoji: '🐦', titleKey: 'badge_animal' },
  { id: 'elder', emoji: '🪑', titleKey: 'badge_elder' },
  { id: 'sharing', emoji: '🍪', titleKey: 'badge_share' },
  { id: 'family_team', emoji: '👨‍👩‍👧', titleKey: 'badge_family' },
  { id: 'week_gift', emoji: '🎁', titleKey: 'badge_gift' },
  { id: 'garden', emoji: '🌸', titleKey: 'badge_garden' },
  { id: 'shopper', emoji: '🛍️', titleKey: 'badge_shop' },
  { id: 'night', emoji: '🌙', titleKey: 'badge_night' },
  { id: 'three_stars', emoji: '🌟', titleKey: 'badge_stars' },
  { id: 'full_day', emoji: '☀️', titleKey: 'badge_full' },
]

const VALUE_BADGE: Record<string, string> = {
  helping: 'ammi_helper',
  honesty: 'truth_teller',
  kindness: 'kind_star',
  patience: 'patient_heart',
  cleanliness: 'clean_hands',
  gratitude: 'grateful',
  keeping_promises: 'promise',
  kindness_to_animals: 'animal_pal',
  respect_for_elders: 'elder',
  sharing: 'sharing',
}

export function badgeForValue(value: string): string | null {
  return VALUE_BADGE[value] ?? null
}
