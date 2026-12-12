/**
 * Single source of truth: agent/shared menu + recipe schema.
 * Vite bundles these JSON files from the agent folder.
 */
import menuJson from '../../agent/shared/menu.json'
import schemaJson from '../../agent/shared/recipe_schema.json'

export const agentMenu = menuJson as {
  places?: Array<{ id: string; name?: string; ready?: boolean }>
  spots?: Record<string, string[]>
  place_aliases?: Record<string, string>
  spot_aliases?: Record<string, string>
  items?: string[]
  values?: Record<string, unknown>
  heroes?: Array<{ id: string }>
  characters?: Array<{ id: string }>
}

export const recipeSchema = schemaJson as Record<string, unknown>

/** Built-in fallbacks if menu aliases are missing (pre-export-menu). */
const PLACE_FALLBACK: Record<string, string> = {
  home: 'home',
  home_outside: 'home',
  home_exterior: 'home',
  home_inside: 'home_interior',
  home_interior: 'home_interior',
  kitchen: 'kitchen',
  school: 'school_interior',
  classroom: 'school_interior',
  school_yard: 'school',
  school_interior: 'school_interior',
  city: 'city',
  street: 'city',
  park: 'city',
  baqala: 'city',
  market: 'city',
  mosque: 'mosque',
  masjid: 'mosque',
  masjid_outside: 'mosque',
  masjid_inside: 'mosque',
  outdoor: 'outdoor',
  bedroom: 'bedroom',
  modern_room: 'modern_room',
}

export function placeAliasMap(): Record<string, string> {
  // Game interior mapping wins over agent menu aliases (home_inside → home_interior).
  return { ...(agentMenu.place_aliases || {}), ...PLACE_FALLBACK }
}

export function spotAliasMap(): Record<string, string> {
  return { ...(agentMenu.spot_aliases || {}) }
}
