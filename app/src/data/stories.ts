import type { Lang, Story } from '../types'

type Pack = { title: Record<Lang, string>; lines: Record<Lang, [string, string, string, string, string]> }

const pack = (en: string, ur: string, roman: string): Record<Lang, string> => ({ en, ur, roman })

const STORIES: Record<string, Pack> = {
  honesty: {
    title: pack('The coin on the mat', 'جائے نماز پر سکہ', 'Jaye namaz par sikka'),
    lines: {
      en: [
        '{name} saw a shiny coin on the prayer mat. Nobody was looking.',
        'Billu tapped the coin with a paw, as if to ask a question.',
        '{name} took the coin to Ammi and told the truth.',
        '{name} waited and thought, then still told the truth.',
        'Ammi smiled. Honest hearts make the whole house bright.',
      ],
      ur: [
        '{name} نے جائے نماز پر چمکتا سکہ دیکھا۔ کوئی نہیں دیکھ رہا تھا۔',
        'بلو نے پنجے سے سکہ چھوا، جیسے پوچھ رہا ہو۔',
        '{name} سکہ امی کے پاس لے گیا اور سچ بولا۔',
        '{name} نے سوچا، پھر بھی سچ بولا۔',
        'امی مسکرائیں۔ سچ دل گھر کو روشن کر دیتا ہے۔',
      ],
      roman: [
        '{name} ne jaaye namaz par chamakta sikka dekha. Koi nahi dekh raha tha.',
        'Billu ne panje se sikka chhua, jaise pooch raha ho.',
        '{name} sikka Ammi ke paas le gaya aur sach bola.',
        '{name} ne socha, phir bhi sach bola.',
        'Ammi muskuraein. Sach dil ghar ko roshan kar deta hai.',
      ],
    },
  },
  kindness: {
    title: pack('Billu and the little bowl', 'بلو اور چھوٹا پیالہ', 'Billu aur chhota pyala'),
    lines: {
      en: [
        'Billu sat by an empty bowl and blinked slowly.',
        '{name} could share a snack or walk past.',
        '{name} shared the snack and stroked Billu gently.',
        '{name} brought fresh water and sat nearby.',
        'Kindness is quiet. Billu purred anyway.',
      ],
      ur: [
        'بلو خالی پیالے کے پاس بیٹھا آہستہ پلک جھپک رہا تھا۔',
        '{name} ناشتہ بانٹ سکتا تھا یا آگے نکل جاتا۔',
        '{name} نے ناشتہ بانٹا اور بلو کو نرمی سے سہلایا۔',
        '{name} تازہ پانی لایا اور پاس بیٹھ گیا۔',
        'مہربانی خاموش ہوتی ہے۔ بلو پھر بھی خرخرايا۔',
      ],
      roman: [
        'Billu khali pyale ke paas baitha ahista palak jhapak raha tha.',
        '{name} nashta baant sakta tha ya aage nikal jata.',
        '{name} ne nashta baanta aur Billu ko narmi se sehlaya.',
        '{name} taza pani laya aur paas baith gaya.',
        'Meherbani khamosh hoti hai. Billu phir bhi khurraya.',
      ],
    },
  },
  patience: {
    title: pack('The slow kettle', 'آہستہ کیتلی', 'Ahista ketli'),
    lines: {
      en: [
        'Everyone wanted the cool water at the same time.',
        '{name} felt the hurry rise like a bubble.',
        '{name} counted to ten and let a younger one go first.',
        '{name} waited with Billu and hummed a soft tune.',
        'The hurry passed. The water tasted better after waiting.',
      ],
      ur: [
        'سب ایک ساتھ ٹھنڈا پانی چاہتے تھے۔',
        '{name} نے جلدی کو بلبلے کی طرح اٹھتے محسوس کیا۔',
        '{name} نے دس تک گنا اور چھوٹے کو پہلے جانے دیا۔',
        '{name} بلو کے ساتھ رکا اور آہستہ گنگنایا۔',
        'جلدی گزر گئی۔ انتظار کے بعد پانی بہتر لگا۔',
      ],
      roman: [
        'Sab ek sath thanda pani chahte the.',
        '{name} ne jaldi ko bulbale ki tarah uthte mehsoos kiya.',
        '{name} ne dus tak gina aur chhote ko pehle jane diya.',
        '{name} Billu ke sath ruka aur ahista gungunaya.',
        'Jaldi guzar gayi. Intezar ke baad pani behtar laga.',
      ],
    },
  },
  respect_for_elders: {
    title: pack('Dada\'s chair', 'دادا کی کرسی', 'Dada ki kursi'),
    lines: {
      en: [
        'Dada came in slowly. His chair was full of toys.',
        '{name} heard the soft steps and looked up.',
        '{name} stood up, said salam, and cleared the chair.',
        '{name} sat on the floor so Dada could have the soft seat.',
        'Dada told a tiny story. Respect made room for it.',
      ],
      ur: [
        'دادا آہستہ اندر آئے۔ ان کی کرسی پر کھلونے تھے۔',
        '{name} نے ہلکے قدم سنے اور اوپر دیکھا۔',
        '{name} کھڑا ہوا، سلام کیا، اور کرسی صاف کی۔',
        '{name} فرش پر بیٹھ گیا تاکہ دادا نرم نشست لیں۔',
        'دادا نے چھوٹی سی کہانی سنائی۔ عزت نے اس کے لیے جگہ بنائی۔',
      ],
      roman: [
        'Dada ahista andar aaye. Un ki kursi par khilone the.',
        '{name} ne halkay qadam sune aur upar dekha.',
        '{name} khara hua, salam kiya, aur kursi saaf ki.',
        '{name} farsh par baith gaya taake Dada narm nishast lein.',
        'Dada ne chhoti si kahani sunai. Izzat ne us ke liye jagah banai.',
      ],
    },
  },
  helping: {
    title: pack('The dastarkhwan', 'دسترخوان', 'Dastarkhwan'),
    lines: {
      en: [
        'Ammi was spreading the meal cloth. Plates were still in a stack.',
        'Billu watched from the doorway, tail curled.',
        '{name} carried the plates carefully and laid the spoons.',
        '{name} folded the napkins and called everyone kindly.',
        'Helping at home is a real adventure. The meal began with smiles.',
      ],
      ur: [
        'امی دسترخوان بچھا رہی تھیں۔ پلیٹیں ابھی ڈھیر میں تھیں۔',
        'بلو دروازے سے دیکھ رہا تھا، دم گول کیے۔',
        '{name} پلیٹیں سنبھال کر لایا اور چمچ رکھے۔',
        '{name} نے رومال موڑے اور سب کو پیار سے بلایا۔',
        'گھر میں مدد ایک سچا کام ہے۔ کھانا مسکراہٹ سے شروع ہوا۔',
      ],
      roman: [
        'Ammi dastarkhwan bichha rahi thin. Platein abhi dher mein thin.',
        'Billu darwaze se dekh raha tha, dum gol kiye.',
        '{name} platein sambhal kar laya aur chamach rakhe.',
        '{name} ne rumal mode aur sab ko pyar se bulaya.',
        'Ghar mein madad ek sacha kaam hai. Khana muskuraahat se shuru hua.',
      ],
    },
  },
  sharing: {
    title: pack('Half a mango', 'آم کا آدھا حصہ', 'Aam ka aadha hissa'),
    lines: {
      en: [
        'There was one ripe mango and two hungry smiles.',
        '{name} held the fruit and felt the choice.',
        '{name} cut it in half and gave the first piece away.',
        '{name} offered the bigger piece and kept the smaller one.',
        'Sharing made the mango sweeter than eating it alone.',
      ],
      ur: [
        'ایک پکا آم تھا اور دو بھوکی مسکراہٹیں۔',
        '{name} نے پھل تھاما اور فیصلہ محسوس کیا۔',
        '{name} نے اسے آدھا کیا اور پہلا ٹکڑا دے دیا۔',
        '{name} نے بڑا ٹکڑا پیش کیا اور چھوٹا رکھا۔',
        'بانٹنے سے آم اکیلے کھانے سے زیادہ میٹھا لگا۔',
      ],
      roman: [
        'Ek pakka aam tha aur do bhooki muskuraahatien.',
        '{name} ne phal thama aur faisla mehsoos kiya.',
        '{name} ne ise aadha kiya aur pehla tukra de diya.',
        '{name} ne bara tukra pesh kiya aur chhota rakha.',
        'Baantne se aam akele khane se zyada meetha laga.',
      ],
    },
  },
  cleanliness: {
    title: pack('Shoes in a line', 'جوتے قطار میں', 'Jootay qatar mein'),
    lines: {
      en: [
        'Shoes were scattered like sleepy fish by the door.',
        'Billu sniffed one shoe and sneezed a tiny sneeze.',
        '{name} lined the shoes up in pairs, toes pointing out.',
        '{name} washed hands after and wiped the step.',
        'A clean doorway welcomes everyone, even a kitten.',
      ],
      ur: [
        'دروازے پر جوتے سونے مچھلیوں کی طرح بکھرے تھے۔',
        'بلو نے ایک جوتا سونگھا اور چھوٹی سی چھینک لی۔',
        '{name} نے جوتے جوڑوں میں سیدھے کیے، اگلا حصہ باہر۔',
        '{name} نے ہاتھ دھوئے اور سیڑھی پونچھی۔',
        'صاف دروازہ سب کا استقبال کرتا ہے، بلی کا بھی۔',
      ],
      roman: [
        'Darwaze par jootay sone machhliyon ki tarah bikhre the.',
        'Billu ne ek juta soongha aur chhoti si chheenk li.',
        '{name} ne jootay joron mein seedhe kiye, agla hissa bahar.',
        '{name} ne haath dhoye aur seedhi poonchhi.',
        'Saaf darwaza sab ka istiqbal karta hai, billi ka bhi.',
      ],
    },
  },
  gratitude: {
    title: pack('Thank you, for real', 'سچا شکریہ', 'Sacha shukriya'),
    lines: {
      en: [
        'The cook set down warm bread. The room smelled like home.',
        '{name} remembered to notice, not only to eat.',
        '{name} said thank you with a full voice and a smile.',
        '{name} drew a tiny thank you card and left it by the plate.',
        'Gratitude is a light you can hand to someone else.',
      ],
      ur: [
        'کھانا بنانے والے نے گرم روٹی رکھی۔ کمرے میں گھر کی خوشبو تھی۔',
        '{name} نے یاد رکھا کہ صرف کھانا نہیں، دیکھنا بھی ہے۔',
        '{name} نے پوری آواز اور مسکراہٹ سے شکریہ کہا۔',
        '{name} نے چھوٹا شکریہ کارڈ بنایا اور پلیٹ کے پاس رکھ دیا۔',
        'شکر ایک روشنی ہے جو تم کسی اور کو دے سکتے ہو۔',
      ],
      roman: [
        'Khana banane wale ne garam roti rakhi. Kamre mein ghar ki khushboo thi.',
        '{name} ne yaad rakha ke sirf khana nahi, dekhna bhi hai.',
        '{name} ne poori awaz aur muskuraahat se shukriya kaha.',
        '{name} ne chhota shukriya card banaya aur plate ke paas rakh diya.',
        'Shukr ek roshni hai jo tum kisi aur ko de sakte ho.',
      ],
    },
  },
  keeping_promises: {
    title: pack('The promise pebble', 'وعدے کا کنکر', 'Wade ka kankar'),
    lines: {
      en: [
        '{name} had promised to return the borrowed pencil before sunset.',
        'The game was fun, and the pencil was still in the pocket.',
        '{name} paused the game and returned the pencil with a smile.',
        '{name} told the truth that it was late, then returned it anyway.',
        'A kept promise is a small stone you can build a house on.',
      ],
      ur: [
        '{name} نے وعدہ کیا تھا کہ ادھار پنسل غروب سے پہلے واپس دے گا۔',
        'کھیل مزے کا تھا، اور پنسل ابھی جیب میں تھی۔',
        '{name} نے کھیل روکا اور مسکرا کر پنسل واپس کی۔',
        '{name} نے کہا کہ دیر ہو گئی، پھر بھی پنسل واپس کی۔',
        'نبھايا ہوا وعدہ ایک چھوٹا پتھر ہے جس پر گھر بن سکتا ہے۔',
      ],
      roman: [
        '{name} ne wada kiya tha ke udhaar pencil ghuroob se pehle wapas dega.',
        'Khel maze ka tha, aur pencil abhi jeb mein thi.',
        '{name} ne khel roka aur muskara kar pencil wapas ki.',
        '{name} ne kaha ke der ho gayi, phir bhi pencil wapas ki.',
        'Nibhaya hua wada ek chhota patthar hai jis par ghar ban sakta hai.',
      ],
    },
  },
  kindness_to_animals: {
    title: pack('Water for the thirsty', 'پیاسوں کے لیے پانی', 'Pyaason ke liye pani'),
    lines: {
      en: [
        'A bird hopped near the empty dish in the courtyard.',
        'Billu stayed still, learning from {name}.',
        '{name} filled the dish with clean water and stepped back.',
        '{name} put a little grain far from Billu so the bird felt safe.',
        'Gentle hands make a kinder garden.',
      ],
      ur: [
        'ایک پرندہ صحن میں خالی برتن کے پاس پھدکا۔',
        'بلو خاموش رہا، {name} سے سیکھ رہا تھا۔',
        '{name} نے برتن صاف پانی سے بھرا اور پیچھے ہٹ گیا۔',
        '{name} نے تھوڑا دانہ بلو سے دور رکھا تاکہ پرندہ محفوظ رہے۔',
        'نرم ہاتھ باغ کو زیادہ مہربان بناتے ہیں۔',
      ],
      roman: [
        'Ek parinda sehan mein khali bartan ke paas phudka.',
        'Billu khamosh raha, {name} se seekh raha tha.',
        '{name} ne bartan saaf pani se bhara aur peeche hat gaya.',
        '{name} ne thora daana Billu se door rakha taake parinda mehfooz rahe.',
        'Narm haath bagh ko zyada meherban banate hain.',
      ],
    },
  },
}

const CHOICE: Record<Lang, [string, string, string]> = {
  en: ['What would you do?', 'Be kind and honest', 'Stop and think first'],
  ur: ['تم کیا کرو گے؟', 'مہربان اور سچے رہو', 'رکو اور پہلے سوچو'],
  roman: ['Tum kya karoge?', 'Meherban aur sache raho', 'Ruko aur pehle socho'],
}

const QUIZ: Record<Lang, [string, string, string, string, string, string]> = {
  en: ['What is the kind choice?', 'Tell the truth and be gentle', 'Hide it', 'Blame someone else', 'How does the story end?', 'With a smile'],
  ur: ['مہربان فیصلہ کیا ہے؟', 'سچ بولو اور نرم رہو', 'چھپا دو', 'کسی اور پر ڈال دو', 'کہانی کیسے ختم ہوتی ہے؟', 'مسکراہٹ کے ساتھ'],
  roman: ['Meherban faisla kya hai?', 'Sach bolo aur narm raho', 'Chhupa do', 'Kisi aur par dal do', 'Kahani kaise khatam hoti hai?', 'Muskuraahat ke sath'],
}

function fill(text: string, name: string): string {
  return text.split('{name}').join(name)
}

export function makeStory(value: string, name: string, lang: Lang, seed: string): Story {
  const key = STORIES[value] ? value : 'kindness'
  const story = STORIES[key]
  const lines = story.lines[lang].map((line) => fill(line, name))
  const q = QUIZ[lang]
  const choice = CHOICE[lang]
  return {
    story_id: `local_${key}_${seed}`,
    title: fill(story.title[lang], name),
    value: key,
    pages: [
      { shot: 'establish_zoom_in', place: 'home_room', hero_mood: 'think', pet_mood: 'idle', line: lines[0], sfx: null, choice: null },
      { shot: 'two_shot', place: 'home_courtyard', hero_mood: 'talk', pet_mood: 'happy', line: lines[1], sfx: null, choice: null },
      {
        shot: 'choice_freeze',
        place: 'home_room',
        hero_mood: 'think',
        pet_mood: 'think',
        line: lines[1],
        sfx: null,
        choice: {
          prompt: choice[0],
          options: [
            { text: choice[1], next_page: 3 },
            { text: choice[2], next_page: 4 },
          ],
        },
      },
      { shot: 'hero_walks_in_left', place: 'home_kitchen', hero_mood: 'happy', pet_mood: 'happy', line: lines[2], sfx: null, choice: null },
      { shot: 'thinking_pause', place: 'garden', hero_mood: 'think', pet_mood: 'idle', line: lines[3], sfx: null, choice: null },
      { shot: 'celebrate_confetti', place: 'garden', hero_mood: 'cheer', pet_mood: 'cheer', line: lines[4], sfx: 'success', choice: null },
    ],
    quiz: [
      { q: q[0], options: [q[1], q[2], q[3]], answer: 0 },
      { q: q[4], options: [q[5], q[2], q[3]], answer: 0 },
      { q: q[0], options: [q[5], q[3], q[2]], answer: 0 },
    ],
  }
}

export const STORY_VALUES = Object.keys(STORIES)
