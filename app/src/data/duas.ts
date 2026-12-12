import type { Lang } from '../types'

export type Dua = {
  id: string
  title: Record<Lang, string>
  arabic: string
  translit: string
  meaning: Record<Lang, string>
}

export const DUAS: Dua[] = [
  { id: 'bismillah', title: { en: 'Before starting', ur: 'شروع سے پہلے', roman: 'Shuru se pehle' }, arabic: 'بِسْمِ اللَّهِ', translit: 'Bismillah', meaning: { en: 'In the name of Allah', ur: 'اللہ کے نام سے', roman: 'Allah ke naam se' } },
  { id: 'before_eat', title: { en: 'Before eating', ur: 'کھانے سے پہلے', roman: 'Khane se pehle' }, arabic: 'بِسْمِ اللَّهِ', translit: 'Bismillah', meaning: { en: 'In the name of Allah', ur: 'اللہ کے نام سے', roman: 'Allah ke naam se' } },
  { id: 'after_eat', title: { en: 'After eating', ur: 'کھانے کے بعد', roman: 'Khane ke baad' }, arabic: 'الْحَمْدُ لِلَّهِ', translit: 'Alhamdulillah', meaning: { en: 'All praise is for Allah', ur: 'تمام تعریف اللہ کے لیے ہے', roman: 'Tamam tareef Allah ke liye hai' } },
  { id: 'sleep', title: { en: 'Before sleep', ur: 'سونے سے پہلے', roman: 'Sone se pehle' }, arabic: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا', translit: 'Bismika Allahumma amutu wa ahya', meaning: { en: 'In Your name, O Allah, I die and I live', ur: 'اے اللہ تیرے نام سے میں مرتا ہوں اور جیتا ہوں', roman: 'Ae Allah tere naam se main marta hoon aur jeeta hoon' } },
  { id: 'wake', title: { en: 'On waking', ur: 'جاگنے پر', roman: 'Jagne par' }, arabic: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا', translit: 'Alhamdulillahil-ladhi ahyana', meaning: { en: 'Praise to Allah who gave us life', ur: 'تعریف اللہ کے لیے جس نے ہمیں زندگی دی', roman: 'Tareef Allah ke liye jis ne hamein zindagi di' } },
  { id: 'enter_home', title: { en: 'Entering home', ur: 'گھر میں داخلہ', roman: 'Ghar mein dakhla' }, arabic: 'بِسْمِ اللَّهِ وَلَجْنَا', translit: 'Bismillahi walajna', meaning: { en: 'In the name of Allah we enter', ur: 'اللہ کے نام سے ہم داخل ہوتے ہیں', roman: 'Allah ke naam se hum dakhil hote hain' } },
  { id: 'leave_home', title: { en: 'Leaving home', ur: 'گھر سے نکلتے', roman: 'Ghar se nikalte' }, arabic: 'بِسْمِ اللَّهِ تَوَكَّلْتُ عَلَى اللَّهِ', translit: 'Bismillahi tawakkaltu alallah', meaning: { en: 'In the name of Allah, I trust in Allah', ur: 'اللہ کے نام سے، میں نے اللہ پر بھروسہ کیا', roman: 'Allah ke naam se, maine Allah par bharosa kiya' } },
  { id: 'masjid_in', title: { en: 'Entering the masjid', ur: 'مسجد میں داخلہ', roman: 'Masjid mein dakhla' }, arabic: 'اللَّهُمَّ افْتَحْ لِي أَبْوَابَ رَحْمَتِكَ', translit: 'Allahumma aftah li abwaba rahmatik', meaning: { en: 'O Allah, open for me the doors of Your mercy', ur: 'اے اللہ میرے لیے اپنی رحمت کے دروازے کھول دے', roman: 'Ae Allah mere liye apni rehmat ke darwaze khol de' } },
  { id: 'masjid_out', title: { en: 'Leaving the masjid', ur: 'مسجد سے نکلتے', roman: 'Masjid se nikalte' }, arabic: 'اللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ', translit: 'Allahumma inni asaluka min fadlik', meaning: { en: 'O Allah, I ask You from Your bounty', ur: 'اے اللہ میں تجھ سے تیرے فضل کا سوال کرتا ہوں', roman: 'Ae Allah main tujh se tere fazl ka sawal karta hoon' } },
  { id: 'parents', title: { en: 'For parents', ur: 'والدین کے لیے', roman: 'Walidain ke liye' }, arabic: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا', translit: 'Rabbir hamhuma kama rabbayani sagheera', meaning: { en: 'My Lord, have mercy on them as they raised me when I was small', ur: 'اے میرے رب ان پر رحم کر جیسا انہوں نے مجھے بچپن میں پالا', roman: 'Ae mere Rab un par reham kar jaisa unhon ne mujhe bachpan mein pala' } },
  { id: 'sneeze', title: { en: 'After a sneeze', ur: 'چھینک کے بعد', roman: 'Chheenk ke baad' }, arabic: 'الْحَمْدُ لِلَّهِ', translit: 'Alhamdulillah', meaning: { en: 'All praise is for Allah', ur: 'تمام تعریف اللہ کے لیے ہے', roman: 'Tamam tareef Allah ke liye hai' } },
  { id: 'thanks', title: { en: 'Saying thanks', ur: 'شکر', roman: 'Shukr' }, arabic: 'جَزَاكَ اللَّهُ خَيْرًا', translit: 'Jazakallahu khayran', meaning: { en: 'May Allah reward you with good', ur: 'اللہ تمہیں نیکی کا بدلہ دے', roman: 'Allah tumhein neki ka badla de' } },
]

export function duaOfDay(index: number): Dua {
  return DUAS[Math.abs(index) % DUAS.length]
}
