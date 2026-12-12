import type { Lang } from '../types'

function norm(text: string): string {
  return text.trim().toLowerCase()
}

export function zuzuChatGreeting(lang: Lang): string {
  if (lang === 'ur') return 'ہیلو دوست! مجھے کچھ بھی بتاؤ — میں سن رہا ہوں!'
  if (lang === 'roman') return 'Assalam! Mujhe kuch bhi batao — main sun raha hoon!'
  return 'Hi friend! Tell me anything — I am listening!'
}

export function zuzuChatReply(raw: string, lang: Lang): string {
  const text = norm(raw)
  if (!text) {
    if (lang === 'ur') return 'اپنا پیغام لکھو یا مائیک دباؤ!'
    if (lang === 'roman') return 'Apna message likho ya mic dabao!'
    return 'Type a message or tap the mic!'
  }

  if (/\b(hi|hello|hey|hii|salam|assalam|aoa|kaise|kya hal|how are)\b|سلام|ہیلو/.test(text)) {
    if (lang === 'ur') return 'واہ! آج تم بہت اچھے لگ رہے ہو! کیا کھیلنا ہے؟'
    if (lang === 'roman') return 'Wah! Aaj tum bohot ache lag rahe ho! Kya khelna hai?'
    return 'Yay! You look awesome today! What shall we explore?'
  }

  if (/mission|quest|task|challenge|مشن/.test(text)) {
    if (lang === 'ur') return 'مشنز میں ہوتے ہیں مزے! نیچے Missions پر جاؤ — میں تمہارے ساتھ ہوں!'
    if (lang === 'roman') return 'Missions mein maza hai! Neeche Missions pe jao — main sath hoon!'
    return 'Missions are so fun! Tap Missions below — I will cheer for you!'
  }

  if (/game|play|khel|کھیل|kitchen|farm|memory|puzzle/.test(text)) {
    if (lang === 'ur') return 'ہاں ہاں! Play سے کوئی گیم چنو — پھر جیت پہ رقص کریں گے!'
    if (lang === 'roman') return 'Haan haan! Play se koi game chuno — phir jeet pe dance!'
    return 'Yes yes! Pick a game from Play — then we can do a victory dance!'
  }

  if (/story|stori|book|library|کہانی|کتاب/.test(text)) {
    if (lang === 'ur') return 'کہانیاں بہترین ہیں! Stories یا Story والا بتن دیکھو — بیٹھ کر سنیں گے۔'
    if (lang === 'roman') return 'Kahaniyan best hain! Stories wala button dekho — baith ke sunte hain.'
    return 'Stories are the best! Check Stories — we can listen together.'
  }

  if (/pray|prayer|namaz|dua|mosque|نماز|دعا|مسجد/.test(text)) {
    if (lang === 'ur') return 'دعا بہت پیاری ہے۔ Prayers والی جگہ دیکھو — دل ہلکا ہو جائے گا۔'
    if (lang === 'roman') return 'Dua bohot pyari hai. Prayers wali jagah dekho — dil halka ho jayega.'
    return 'Prayers are so special. Peek at Prayers — it makes your heart feel light.'
  }

  if (/thank|shukri|شکریہ|thanks/.test(text)) {
    if (lang === 'ur') return 'تمہارا شکریہ! تم میرے بہترین دوست ہو۔'
    if (lang === 'roman') return 'Tumhara shukriya! Tum mere best friend ho.'
    return 'You are welcome! You are my best buddy.'
  }

  if (/love|pyar|پیار|friend|dost|دوست/.test(text)) {
    if (lang === 'ur') return 'میں بھی تم سے بہت پیار کرتا ہوں! چلو نقشہ دیکھتے ہیں۔'
    if (lang === 'roman') return 'Main bhi tum se bohot pyar karta hoon! Chalo map dekhte hain.'
    return 'I love you too! Let us explore the map together!'
  }

  if (/bye|goodbye|allah hafiz|خدا حافظ|alvida/.test(text)) {
    if (lang === 'ur') return 'اللہ حافظ! جب چاہو پھر بات کرنا — میں یہیں ہوں۔'
    if (lang === 'roman') return 'Allah hafiz! Jab chaho phir baat karna — main yahin hoon.'
    return 'Bye for now! Tap me anytime — I will be right here.'
  }

  if (/help|madad|hint|پتہ نہیں|dont know/.test(text)) {
    if (lang === 'ur') return 'کوئی بات نہیں! پہلے ہوم پر جگہ چنو، پھر داخل ہو — میں راستہ دکھاؤں گا۔'
    if (lang === 'roman') return 'Koi baat nahi! Pehle home pe jagah chuno — main rasta dikhata hoon.'
    return 'No worries! Pick a place on the home map first — I will point the way!'
  }

  const snippet = raw.trim().length > 42 ? `${raw.trim().slice(0, 42)}…` : raw.trim()
  if (lang === 'ur') return `اچھا! "${snippet}" — یہ بہترین ہے! اور دکھاؤ کہاں جانا ہے۔`
  if (lang === 'roman') return `Acha! "${snippet}" — yeh best hai! Aur batao kahan jana hai.`
  return `Ooh! "${snippet}" — I hear you! Tell me where you want to go next!`
}