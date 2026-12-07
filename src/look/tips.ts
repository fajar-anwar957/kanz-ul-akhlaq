/** Friendly loading tips for kids. */
export const LOADING_TIPS = [
  'Kindness makes everyone smile!',
  'Say please and thank you — magic words!',
  'Sharing toys makes playtime more fun!',
  'A smile is a gift you can give every day!',
  'Helping at home is a superpower!',
  'Listen with your heart and your ears!',
  'Be brave, be gentle, be you!',
  'Every star you earn is a kind choice!',
  'Take turns — friends love that!',
  'A tidy room feels bright and happy!',
]

let tipIndex = Math.floor(Math.random() * LOADING_TIPS.length)

export function nextLoadingTip(): string {
  const tip = LOADING_TIPS[tipIndex % LOADING_TIPS.length]
  tipIndex++
  return tip
}
