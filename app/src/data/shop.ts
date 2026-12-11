export type ShopCat = 'furniture' | 'plants' | 'toys' | 'clothes' | 'hats'

export type ShopItem = {
  id: string
  cat: ShopCat
  nameKey: string
  emoji: string
  price: number
  level: number
  place: 'room' | 'garden' | 'wear' | 'food'
  slot?: string
  color?: string
  food?: string
}

export const SHOP: ShopItem[] = [
  { id: 'rug', cat: 'furniture', nameKey: 'item_rug', emoji: '🧺', price: 40, level: 1, place: 'room', slot: 'rug' },
  { id: 'lamp', cat: 'furniture', nameKey: 'item_lamp', emoji: '🪔', price: 50, level: 1, place: 'room', slot: 'lamp' },
  { id: 'cushion', cat: 'furniture', nameKey: 'item_cushion', emoji: '🛋️', price: 70, level: 2, place: 'room', slot: 'seat' },
  { id: 'shelf', cat: 'furniture', nameKey: 'item_shelf', emoji: '📚', price: 90, level: 3, place: 'room', slot: 'wall' },
  { id: 'flower', cat: 'plants', nameKey: 'item_flower', emoji: '🌸', price: 30, level: 1, place: 'garden', slot: 'flower' },
  { id: 'herb', cat: 'plants', nameKey: 'item_herb', emoji: '🌿', price: 35, level: 1, place: 'garden', slot: 'herb' },
  { id: 'tree', cat: 'plants', nameKey: 'item_tree', emoji: '🌳', price: 80, level: 2, place: 'garden', slot: 'tree' },
  { id: 'ball', cat: 'toys', nameKey: 'item_ball', emoji: '🧶', price: 25, level: 1, place: 'garden', slot: 'toy' },
  { id: 'fish', cat: 'toys', nameKey: 'item_fish', emoji: '🐟', price: 20, level: 1, place: 'food', food: 'fish' },
  { id: 'milk', cat: 'toys', nameKey: 'item_milk', emoji: '🥛', price: 20, level: 1, place: 'food', food: 'milk' },
  { id: 'grass', cat: 'toys', nameKey: 'item_grass', emoji: '🌾', price: 15, level: 1, place: 'food', food: 'grass' },
  { id: 'kurta_gold', cat: 'clothes', nameKey: 'item_kurta_gold', emoji: '👕', price: 60, level: 1, place: 'wear', color: '#F6C343' },
  { id: 'kurta_pink', cat: 'clothes', nameKey: 'item_kurta_pink', emoji: '👕', price: 60, level: 1, place: 'wear', color: '#E0567A' },
  { id: 'kurta_green', cat: 'clothes', nameKey: 'item_kurta_green', emoji: '👕', price: 80, level: 2, place: 'wear', color: '#2FBF71' },
  { id: 'cap_purple', cat: 'hats', nameKey: 'item_cap_purple', emoji: '🧢', price: 40, level: 1, place: 'wear', color: '#3B2A6B' },
  { id: 'cap_gold', cat: 'hats', nameKey: 'item_cap_gold', emoji: '🧢', price: 55, level: 2, place: 'wear', color: '#F6C343' },
]

export function shopItem(id: string): ShopItem | undefined {
  return SHOP.find((item) => item.id === id)
}
