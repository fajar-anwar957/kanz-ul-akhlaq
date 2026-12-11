import type { Lang } from '../types'

type Lines = Record<Lang, string[]>

function pick(list: string[], seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0
  return list[Math.abs(h) % list.length] ?? list[0] ?? ''
}

const welcome: Lines = {
  en: [
    'Hey friend! I am Bilal, your guide. Come on, let me show you around our little marketplace of good deeds!',
    'Assalamu alaikum! I am Bilal. Tap me anytime, then pick a stall. Missions, stories, games, prayers. Ready?',
    'Hi! Bilal here. This place is like a fun bazaar. I will walk you through every colourful stall. Let us explore!',
  ],
  ur: [
    'ہیلو دوست! میں بلال ہوں، تمہارا گائیڈ۔ آؤ، نیک کاموں کی چھوٹی مارکیٹ دکھاتا ہوں!',
    'السلام علیکم! میں بلال ہوں۔ مجھے چھوؤ، پھر کوئی اسٹال چنو۔ مشن، کہانی، کھیل، نماز۔ تیار؟',
  ],
  roman: [
    'Hey dost! Main Bilal hoon, tumhara guide. Aao, achi cheezon ki chhoti marketplace dikhata hoon!',
    'Assalamu alaikum! Main Bilal hoon. Mujhe chhoo, phir koi stall chuno. Mission, kahani, khel, namaz. Tayyar?',
  ],
}

const poke: Lines = {
  en: [
    'Haha! That tickles. Try a mission stall next!',
    'Ow! Soft slap. You are funny. Want a game?',
    'Hey! Easy, captain. Shall we visit the story tent?',
    'Boing! I like your energy. Prayers are waiting too!',
    'Whoa! My glasses almost danced. Come explore with me!',
  ],
  ur: [
    'ہا ہا! یہ کھجلی ہے۔ اگلا مشن اسٹال آزماؤ!',
    'آہ! نرم تھپکی۔ تم مزاحیہ ہو۔ کھیل؟',
    'ارے! آہستہ۔ کہانی والا خیمہ دیکھیں؟',
  ],
  roman: [
    'Haha! Yeh khujli hai. Aghla mission stall azmao!',
    'Ow! Narm thapki. Tum mazahiya ho. Khel?',
    'Aray! Aahista. Kahani wala khaima dekhen?',
  ],
}

const stalls: Record<'missions' | 'story' | 'game' | 'prayers' | 'start', Lines> = {
  missions: {
    en: [
      'This bright stall is Missions! Three kind deeds for today. Tap in and I will cheer every step.',
      'Mission market! Help at home, be gentle, finish with a smile. I will walk beside you.',
    ],
    ur: [
      'یہ روشن اسٹال مشن ہے! آج تین مہربان کام۔ اندر آؤ، میں ہر قدم پر خوشی سے چیروں گا۔',
    ],
    roman: [
      'Yeh roshan stall Missions hai! Aaj teen meherban kaam. Andar ao, main har qadam par cheer karunga.',
    ],
  },
  story: {
    en: [
      'Story tent! Soft lights, brave hearts, short tales. Sit with me and we turn the pages together.',
      'Come under the story canopy. One kind tale can fill a whole afternoon.',
    ],
    ur: [
      'کہانی کا خیمہ! نرم روشنی، بہادر دل، چھوٹی کہانیاں۔ میرے ساتھ بیٹھو، صفحے پلٹتے ہیں۔',
    ],
    roman: [
      'Kahani ka khaima! Narm roshni, bahadur dil, chhoti kahaniyan. Mere sath baitho, safhay palatte hain.',
    ],
  },
  game: {
    en: [
      'Game arcade! Tiny challenges, big giggles. Pick a game and I will explain the rules like a tour guide.',
      'Play corner! Stars wait for careful hands. Ready, set, kind!',
    ],
    ur: [
      'گیم آرکیڈ! چھوٹے چیلنج، بڑی ہنسی۔ کھیل چنو، میں قواعد گائیڈ کی طرح بتاؤں گا۔',
    ],
    roman: [
      'Game arcade! Chhote challenge, bari hansii. Khel chuno, main qawaid guide ki tarah bataunga.',
    ],
  },
  prayers: {
    en: [
      'Quiet prayer garden. Five lamps for the day. We light them gently, never rushed.',
      'Prayer stall smells like calm. Come whisper a dua with me.',
    ],
    ur: [
      'پرسکون نماز باغ۔ دن کے پانچ چراغ۔ نرمی سے جلائیں، جلدی نہیں۔',
    ],
    roman: [
      'Pursukoon namaz bagh. Din ke paanch chiragh. Narmi se jalayen, jaldi nahi.',
    ],
  },
  start: {
    en: [
      'Start My Day is the grand gate. Walk through and we do missions first, then fun. Hand in hand!',
      'The big button is our parade start. Missions lead, I narrate, you shine.',
    ],
    ur: [
      'میرا دن شروع کرو بڑا دروازہ ہے۔ پہلے مشن، پھر مزہ۔ ہاتھ میں ہاتھ!',
    ],
    roman: [
      'Mera din shuru karo bara darwaza hai. Pehle mission, phir maza. Haath mein haath!',
    ],
  },
}

export type BilalStall = keyof typeof stalls

export function bilalWelcome(lang: Lang, name: string, seed: string): string {
  const base = pick(welcome[lang] ?? welcome.en, seed)
  if (!name) return base
  if (lang === 'en') return base.replace('friend', name).replace('Hey friend', `Hey ${name}`)
  return `${name}! ${base}`
}

export function bilalPoke(lang: Lang, seed: string): string {
  return pick(poke[lang] ?? poke.en, seed)
}

export function bilalStall(stall: BilalStall, lang: Lang, seed: string): string {
  const pack = stalls[stall]
  return pick(pack[lang] ?? pack.en, seed)
}

export function bilalGameIntro(lang: Lang, title: string, rules: string): string {
  if (lang === 'ur') return `${title}۔ ${rules} آؤ، میں ساتھ ہوں!`
  if (lang === 'roman') return `${title}. ${rules} Ao, main sath hoon!`
  return `Welcome to ${title}! ${rules} I am right here if you need a hint. Lets play!`
}
