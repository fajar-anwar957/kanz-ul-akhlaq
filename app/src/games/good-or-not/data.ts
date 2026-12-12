import type { Lang } from '../../types'

export type Situation = {
  id: string
  value: string
  age: string
  kind: boolean
  text: Record<Lang, string>
}

const VALUES = ['honesty', 'kindness', 'patience', 'respect_for_elders', 'helping', 'sharing', 'cleanliness', 'gratitude', 'keeping_promises', 'kindness_to_animals']

const LINES: Record<string, [string, string, string, boolean][]> = {
  honesty: [
    ['You tell Ammi the cup broke.', 'تم امی کو بتاؤ کہ کپ ٹوٹ گیا۔', 'Tum Ammi ko batao ke cup toot gaya.', true],
    ['You hide the broken cup.', 'تم ٹوٹا کپ چھپا دو۔', 'Tum toota cup chhupa do.', false],
    ['You give a found coin to the teacher.', 'تم ملی ہوئی سکہ استاد کو دو۔', 'Tum mili hui sikka ustad ko do.', true],
    ['You keep a coin that is not yours.', 'تم وہ سکہ رکھ لو جو تمہارا نہیں۔', 'Tum woh sikka rakh lo jo tumhara nahi.', false],
    ['You say homework is done when it is not.', 'تم کہو کام ہو گیا حالانکہ نہیں ہوا۔', 'Tum kaho kaam ho gaya halanke nahi hua.', false],
    ['You show your real mark.', 'تم اپنا اصل نمبر دکھاؤ۔', 'Tum apna asal number dikhao.', true],
    ['You blame a brother for your spill.', 'تم اپنی غلطی بھائی پر ڈال دو۔', 'Tum apni galti bhai par dal do.', false],
    ['You admit you ate the last date.', 'تم مان لو کہ آخری کھجور تم نے کھائی۔', 'Tum maan lo ke aakhri khajoor tum ne khayi.', true],
  ],
  kindness: [
    ['You share your snack with a friend.', 'تم اپنا ناشتہ دوست کے ساتھ بانٹو۔', 'Tum apna nashta dost ke sath baanto.', true],
    ['You laugh when someone falls.', 'تم ہنسو جب کوئی گر جائے۔', 'Tum hanso jab koi gir jaye.', false],
    ['You help a classmate pick up books.', 'تم ساتھی کی کتابیں اٹھاؤ۔', 'Tum sathi ki kitabein uthao.', true],
    ['You leave someone out of the game.', 'تم کسی کو کھیل سے باہر رکھو۔', 'Tum kisi ko khel se bahar rakho.', false],
    ['You speak softly to a sad friend.', 'تم اداس دوست سے نرمی سے بات کرو۔', 'Tum udas dost se narmi se baat karo.', true],
    ['You call someone a mean name.', 'تم کسی کو برا نام دو۔', 'Tum kisi ko bura naam do.', false],
    ['You make a card for a sick neighbour.', 'تم بیمار پڑوسی کے لیے کارڈ بناؤ۔', 'Tum beemar parosi ke liye card banao.', true],
    ['You snatch a toy and run.', 'تم کھلونا چھین کر بھاگو۔', 'Tum khilona chheen kar bhago.', false],
  ],
  patience: [
    ['You wait your turn for the swing.', 'تم جھولے کی باری کا انتظار کرو۔', 'Tum jhoolay ki bari ka intezar karo.', true],
    ['You push to the front of the line.', 'تم لائن میں آگے دھکا دو۔', 'Tum line mein aage dhakka do.', false],
    ['You count to ten when you feel angry.', 'غصے میں دس تک گنو۔', 'Gusse mein dus tak gino.', true],
    ['You shout because food is slow.', 'کھانا سست ہے اس لیے چلاؤ۔', 'Khana sust hai is liye chillao.', false],
    ['You let a younger child go first.', 'چھوٹے بچے کو پہلے جانے دو۔', 'Chhote bache ko pehle jane do.', true],
    ['You slam the door when told to wait.', 'انتظار پر دروازہ زور سے بند کرو۔', 'Intezar par darwaza zor se band karo.', false],
    ['You breathe and try the drawing again.', 'سانس لو اور تصویر دوبارہ بناؤ۔', 'Saans lo aur tasveer dobara banao.', true],
    ['You quit the moment it feels hard.', 'مشکل لگے تو فوراً چھوڑ دو۔', 'Mushkil lage to foran chhor do.', false],
  ],
  respect_for_elders: [
    ['You say salam when Dada enters.', 'دادا آئیں تو سلام کرو۔', 'Dada aain to salam karo.', true],
    ['You keep playing and ignore Dadi.', 'کھیلتے رہو اور دادی کو نظرانداز کرو۔', 'Khelte raho aur Dadi ko nazarandaz karo.', false],
    ['You offer your seat to an elder.', 'بڑے کو اپنی نشست دو۔', 'Bare ko apni nishast do.', true],
    ['You talk over Nana.', 'نانا کے اوپر بات کرو۔', 'Nana ke upar baat karo.', false],
    ['You listen to the whole story.', 'پوری کہانی سنو۔', 'Poori kahani suno.', true],
    ['You roll your eyes at a reminder.', 'یاد دہانی پر آنکھیں گھماؤ۔', 'Yaad dihani par aankhein ghumao.', false],
    ['You speak gently to a teacher.', 'استاد سے نرمی سے بات کرو۔', 'Ustad se narmi se baat karo.', true],
    ['You walk away while an elder talks.', 'بڑے بول رہے ہوں تو چل دو۔', 'Bare bol rahe hon to chal do.', false],
  ],
  helping: [
    ['You carry plates to the cloth.', 'پلیٹیں دسترخوان تک لے جاؤ۔', 'Platein dastarkhwan tak le jao.', true],
    ['You leave every mess for someone else.', 'ساری گندگی کسی اور کے لیے چھوڑ دو۔', 'Sari gandagi kisi aur ke liye chhor do.', false],
    ['You water the plants with care.', 'پودوں کو احتیاط سے پانی دو۔', 'Paudon ko ehtiyat se pani do.', true],
    ['You hide when work starts.', 'کام شروع ہو تو چھپ جاؤ۔', 'Kaam shuru ho to chhup jao.', false],
    ['You fold one clean cloth.', 'ایک صاف کپڑا موڑو۔', 'Ek saaf kapra moro.', true],
    ['You drop the bag in the doorway.', 'بیگ دروازے میں گرا دو۔', 'Bag darwaze mein gira do.', false],
    ['You help a sibling find a shoe.', 'بہن بھائی کا جوتا ڈھونڈو۔', 'Behan bhai ka juta dhoondo.', true],
    ['You say helping is not your job.', 'کہو مدد میرا کام نہیں۔', 'Kaho madad mera kaam nahi.', false],
  ],
  sharing: [
    ['You split the mango in half.', 'آم آدھا آدھا کرو۔', 'Aam aadha aadha karo.', true],
    ['You hide the sweets in your pocket.', 'میٹھائی جیب میں چھپاؤ۔', 'Mithai jeb mein chhupao.', false],
    ['You let someone else pick the game.', 'کسی اور کو کھیل چننے دو۔', 'Kisi aur ko khel chunne do.', true],
    ['You take the biggest piece quietly.', 'سب سے بڑا ٹکڑا چپکے سے لو۔', 'Sab se bara tukra chupke se lo.', false],
    ['You pass the colours around the table.', 'رنگ میز پر گردش کراؤ۔', 'Rang mez par gardish karao.', true],
    ['You say this toy is only mine forever.', 'کہو یہ کھلونا ہمیشہ صرف میرا ہے۔', 'Kaho yeh khilona hamesha sirf mera hai.', false],
    ['You save a seat for a friend.', 'دوست کے لیے جگہ بچاؤ۔', 'Dost ke liye jagah bachao.', true],
    ['You eat the last bite without asking.', 'آخری نوالہ پوچھے بغیر کھا لو۔', 'Aakhri nivala poochhe baghair kha lo.', false],
  ],
  cleanliness: [
    ['You line the shoes by the door.', 'جوتے دروازے پر سیدھے کرو۔', 'Jootay darwaze par seedhe karo.', true],
    ['You drop a wrapper on the floor.', 'ریپر فرش پر پھینک دو۔', 'Wrapper farsh par phenk do.', false],
    ['You wash hands before food.', 'کھانے سے پہلے ہاتھ دھوؤ۔', 'Khane se pehle haath dhoo.', true],
    ['You wipe dirty hands on the wall.', 'گندے ہاتھ دیوار پر پونچھو۔', 'Gande haath deewar par poonchho.', false],
    ['You put rubbish in the bin.', 'کوڑا ڈبے میں ڈالو۔', 'Kora dabbe mein dalo.', true],
    ['You leave the table sticky.', 'میز چپچپی چھوڑ دو۔', 'Mez chipchipi chhor do.', false],
    ['You put books back in a pile.', 'کتابیں ڈھیر میں واپس رکھو۔', 'Kitabein dher mein wapas rakho.', true],
    ['You walk inside with muddy shoes.', 'کیچڑ والے جوتوں سمیت اندر آؤ۔', 'Keechar wale jooton samet andar aao.', false],
  ],
  gratitude: [
    ['You thank the person who cooked.', 'کھانا بنانے والے کا شکریہ کرو۔', 'Khana banane wale ka shukriya karo.', true],
    ['You grab food and say nothing.', 'کھانا پکڑو اور کچھ نہ کہو۔', 'Khana pakro aur kuch na kaho.', false],
    ['You say one thing you are glad for.', 'ایک بات کہو جس پر خوش ہو۔', 'Ek baat kaho jis par khush ho.', true],
    ['You complain about every meal.', 'ہر کھانے کی شکایت کرو۔', 'Har khane ki shikayat karo.', false],
    ['You write a small thank you note.', 'چھوٹا شکریہ نوٹ لکھو۔', 'Chhota shukriya note likho.', true],
    ['You say you deserve everything.', 'کہو سب کچھ میرا حق ہے۔', 'Kaho sab kuch mera haq hai.', false],
    ['You say jazakallah to a helper.', 'مددگار کو جزاک اللہ کہو۔', 'Madadgar ko jazakallah kaho.', true],
    ['You forget to notice a gift.', 'تحفے کو بھول جاؤ۔', 'Tohfay ko bhool jao.', false],
  ],
  keeping_promises: [
    ['You return the pencil you borrowed.', 'ادھار پنسل واپس کرو۔', 'Udhaar pencil wapas karo.', true],
    ['You keep the borrowed book for days.', 'ادھار کتاب کئی دن رکھو۔', 'Udhaar kitab kai din rakho.', false],
    ['You do the chore you promised.', 'وہ کام کرو جس کا وعدہ کیا۔', 'Woh kaam karo jis ka wada kiya.', true],
    ['You promise and then forget on purpose.', 'وعدہ کرو اور جان بوجھ کر بھول جاؤ۔', 'Wada karo aur jaan boojh kar bhool jao.', false],
    ['You tell the truth if you are late.', 'دیر ہو تو سچ بولو۔', 'Der ho to sach bolo.', true],
    ['You say you will come and never do.', 'کہو آؤں گا اور کبھی نہ آؤ۔', 'Kaho aaun ga aur kabhi na aao.', false],
    ['You put the toy back where it lives.', 'کھلونا اس کی جگہ واپس رکھو۔', 'Khilona us ki jagah wapas rakho.', true],
    ['You break a promise and laugh.', 'وعدہ توڑو اور ہنسو۔', 'Wada toro aur hanso.', false],
  ],
  kindness_to_animals: [
    ['You fill Billu water bowl.', 'بلو کا پانی کا پیالہ بھرو۔', 'Billu ka pani ka pyala bharo.', true],
    ['You pull a cat tail.', 'بلی کی دم کھینچو۔', 'Billi ki dum kheenchho.', false],
    ['You give the goat clean grass.', 'بکری کو صاف گھاس دو۔', 'Bakri ko saaf ghaas do.', true],
    ['You shout at the hens.', 'مرغیوں پر چلاؤ۔', 'Murghiyon par chillao.', false],
    ['You put water out for a bird.', 'پرندے کے لیے پانی رکھو۔', 'Parinde ke liye pani rakho.', true],
    ['You throw a stone at a bird.', 'پرندے پر پتھر پھینکو۔', 'Parinde par patthar phenko.', false],
    ['You walk softly near a sleeping calf.', 'سوتے بچھڑے کے پاس آہستہ چلو۔', 'Sote bichhre ke paas ahista chalo.', true],
    ['You scare the parrot for fun.', 'طوطے کو مذاق میں ڈراؤ۔', 'Tote ko mazaq mein darao.', false],
  ],
}

export const SITUATIONS: Situation[] = VALUES.flatMap((value, valueIndex) =>
  LINES[value].map((line, index) => ({
    id: `${value}_${index}`,
    value,
    age: ['5-6', '7-8', '9-10', '11-12', 'all'][(valueIndex + index) % 5],
    kind: line[3],
    text: { en: line[0], ur: line[1], roman: line[2] },
  })),
)
