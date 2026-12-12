export type MeshPart = 'skin' | 'hair' | 'clothes' | 'accent'

export type CharacterPalette = {
  skin: string
  hair: string
  clothes: string
  /** Shoes, trim, or secondary garment. */
  accent?: string
  /** Mesh name patterns; first matching row wins when multiple could match. */
  rules: { test: RegExp; part: MeshPart }[]
}

const FAMILY_RULES: CharacterPalette['rules'] = [
  { test: /face|head|skin|neck|ear|nose|cheek|arm|hand|leg|foot|toe|body/i, part: 'skin' },
  { test: /hair|brow|lash|beard|mustache|scalp/i, part: 'hair' },
  { test: /shirt|top|kurta|dress|shalwar|pant|trouser|skirt|jacket|coat|cloth|outfit|torso/i, part: 'clothes' },
  { test: /shoe|boot|belt|trim|button|scarf|dupatta|cap|hat/i, part: 'accent' },
]

const KID_RULES: CharacterPalette['rules'] = [
  { test: /face|head|skin|neck|ear|hand|arm|leg|foot/i, part: 'skin' },
  { test: /hair|brow|lash|scalp/i, part: 'hair' },
  { test: /shirt|top|kurta|dress|pant|short|skirt|cloth|outfit|torso|body_mesh/i, part: 'clothes' },
  { test: /shoe|sock|ribbon|bow|belt|trim/i, part: 'accent' },
]

const PALETTES: Record<string, CharacterPalette> = {
  mariyam: {
    skin: '#f0c49a',
    hair: '#3d2314',
    clothes: '#e85d8f',
    accent: '#f7e6a8',
    rules: [
      { test: /hair|brow|lash/i, part: 'hair' },
      { test: /dress|skirt|shirt|cloth|outfit|ribbon|bow/i, part: 'clothes' },
      { test: /shoe|sock|trim|belt/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  bilal: {
    skin: '#f0c49a',
    hair: '#2a1810',
    clothes: '#5b9fd4',
    accent: '#f0ead8',
    rules: KID_RULES,
  },
  yusuf: {
    skin: '#e4af86',
    hair: '#24160e',
    clothes: '#4caf7a',
    accent: '#efe4c8',
    rules: KID_RULES,
  },
  shamma: {
    skin: '#f2c8a4',
    hair: '#1f1208',
    clothes: '#b86ad4',
    accent: '#ffe8f2',
    rules: KID_RULES,
  },
  hamza: {
    skin: '#e6b088',
    hair: '#2c1a0f',
    clothes: '#c46c2e',
    accent: '#4a3728',
    rules: FAMILY_RULES,
  },
  ahmad: {
    skin: '#f0c8a8',
    hair: '#352018',
    clothes: '#7ed37e',
    accent: '#fff2d6',
    rules: FAMILY_RULES,
  },
  ammi: {
    skin: '#e0a87c',
    hair: '#1a1008',
    clothes: '#c23d6b',
    accent: '#f5d4e4',
    rules: FAMILY_RULES,
  },
  abbu: {
    skin: '#d9a074',
    hair: '#14100c',
    clothes: '#2f4f7a',
    accent: '#e8dcc8',
    rules: FAMILY_RULES,
  },
  dada_jan: {
    skin: '#e2b08a',
    hair: '#e8e4dc',
    clothes: '#c4a882',
    accent: '#efe4d0',
    rules: FAMILY_RULES,
  },
  dadi_jan: {
    skin: '#e6bc98',
    hair: '#e0dcd4',
    clothes: '#d489b0',
    accent: '#ffe4f0',
    rules: FAMILY_RULES,
  },
  aunty_amina: {
    skin: '#e2ac82',
    hair: '#281810',
    clothes: '#7b5ea8',
    accent: '#ffd9ef',
    rules: FAMILY_RULES,
  },
  uncle_saeed: {
    skin: '#cf986c',
    hair: '#181008',
    clothes: '#5d6d3a',
    accent: '#d4c4a8',
    rules: FAMILY_RULES,
  },
  zuzu: {
    skin: '#ffd9b8',
    hair: '#2a1c10',
    clothes: '#ff2f55',
    accent: '#ffd54a',
    rules: [
      { test: /hair|brow|lash/i, part: 'hair' },
      { test: /vest|sash|shoe|coat|red/i, part: 'clothes' },
      { test: /gold|trim|jewel|button|turban/i, part: 'accent' },
      { test: /shirt|thobe|pant|cloth|outfit|white/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  billu: {
    skin: '#f0a060',
    hair: '#f0a060',
    clothes: '#fff4e8',
    accent: '#ff8844',
    rules: [
      { test: /eye|nose|paw|pad/i, part: 'accent' },
      { test: /stripe|tail|ear_inner/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  doggi: {
    skin: '#c49a6a',
    hair: '#8b5e34',
    clothes: '#c49a6a',
    accent: '#3d2818',
    rules: [
      { test: /eye|nose|paw|pad|collar/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  cow: {
    skin: '#f5f0ea',
    hair: '#4a3020',
    clothes: '#f5f0ea',
    accent: '#2a1810',
    rules: [
      { test: /spot|patch|horn|hoof|nose/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  chicken: {
    skin: '#fff4e0',
    hair: '#e85c20',
    clothes: '#fff4e0',
    accent: '#e85c20',
    rules: [
      { test: /comb|beak|feet|wing_tip/i, part: 'accent' },
      { test: /./i, part: 'skin' },
    ],
  },
  thief: {
    skin: '#c99570',
    hair: '#1a120c',
    clothes: '#4a5560',
    accent: '#8b3a3a',
    rules: [
      { test: /face|head|skin|neck|hand|arm/i, part: 'skin' },
      { test: /hair|brow|beard|mask/i, part: 'hair' },
      { test: /shoe|belt|bag|trim/i, part: 'accent' },
      { test: /./i, part: 'clothes' },
    ],
  },
}

const DEFAULT_PALETTE: CharacterPalette = {
  skin: '#ecc8a4',
  hair: '#2a1810',
  clothes: '#6a9fd4',
  accent: '#d8c8b0',
  rules: FAMILY_RULES,
}

export function characterIdFromUrl(url: string): string {
  const base = url.split('/').pop() ?? url
  return base.replace(/\.glb$/i, '').replace(/_animated$/i, '')
}

export function getCharacterPalette(characterId: string | undefined): CharacterPalette {
  if (!characterId) return DEFAULT_PALETTE
  return PALETTES[characterId] ?? DEFAULT_PALETTE
}

export function classifyMeshPart(meshName: string, palette: CharacterPalette): MeshPart {
  const name = meshName || 'mesh'
  for (const rule of palette.rules) {
    if (rule.test.test(name)) return rule.part
  }
  if (/hair|brow|beard/i.test(name)) return 'hair'
  if (/face|head|skin|hand|arm|neck/i.test(name)) return 'skin'
  // Single-mesh GLBs often use node_0 / Mesh_0: prefer skin so they never read as dark statues.
  if (/^node_\d+$/i.test(name) || /^mesh[_\.]?\d*$/i.test(name) || name === 'mesh') return 'skin'
  return 'clothes'
}

export function colorForPart(palette: CharacterPalette, part: MeshPart): string {
  if (part === 'accent' && palette.accent) return palette.accent
  return palette[part === 'accent' ? 'clothes' : part]
}