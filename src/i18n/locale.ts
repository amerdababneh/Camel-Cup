import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import type { Lang } from '../settings';

/**
 * English → Arabic. Static UI text is translated in place by `setLanguage` (it walks the text nodes);
 * text built at runtime goes through `tr`, with `{0}`, `{1}` placeholders for values.
 */
const AR: Record<string, string> = {
  // loader
  'Camel racing · Desert course': 'سباق الهجن · مضمار الصحراء',
  Play: 'العب',
  Home: 'الرئيسية',
  Loading: 'جارٍ التحميل',
  'Loading {0}': 'تحميل {0}',
  'Racing camels': 'هجن السباق',
  Spectators: 'الجمهور',
  'Young spectators': 'الجمهور الصغير',
  'Ardah rifles': 'بنادق العرضة',
  'Date palms': 'النخيل',
  'Desert scrub': 'شجيرات الصحراء',
  'Garden planting': 'نباتات الحديقة',
  'Saddling the camels': 'تجهيز الهجن',
  'Dressing the crowd': 'تجهيز الجمهور',
  'Building the venue': 'بناء الميدان',
  'Parking the cars': 'صفّ السيارات',
  'Warming up': 'الإحماء',
  Ready: 'جاهز',
  'Camels run 60 km/h in a sprint — and hold 40 km/h for kilometres.': 'تركض الهجن ٦٠ كم/س في الانطلاقة، وتحافظ على ٤٠ كم/س لعدة كيلومترات.',
  'Robot jockeys ride the camels; owners follow in their cars and urge them on by radio.': 'يركب الهجن راكبٌ آلي، ويتبعها المُلّاك بسياراتهم ويحثّونها عبر اللاسلكي.',
  'Press C to cycle cameras, or 1–3 to pick one.': 'اضغط C لتبديل الكاميرا، أو ١–٣ لاختيار واحدة، أو اخترها من الإعدادات.',

  // race HUD
  'Sprint (W) burns stamina, Pace (S) wins it back.': 'العَدْو (W) يستهلك التحمّل، والهرولة (S) تعيده.',
  'Fast camels tire quickly; strong stayers can sprint for longer.': 'الهجن السريعة تتعب بسرعة، وصاحبة التحمّل تعدو لمدة أطول.',
  Pace: 'هرولة',
  Sprint: 'عَدْو',
  pace: 'هرولة',
  sprint: 'عَدْو',
  'Pulling up': 'يتوقف',
  Pacing: 'هرولة',
  Sprinting: 'عَدْو',
  Tired: 'متعب',
  'm left': 'م متبقية',
  'Out of stamina! Pace to recover': 'نفد التحمّل! هرول لتستعيده',
  LIVE: 'مباشر',
  Start: 'البداية',
  Finish: 'النهاية',
  Standings: 'الترتيب',
  Stamina: 'التحمّل',
  'km/h': 'كم/س',
  'm to go': 'م متبقية',
  drift: 'انحراف',
  camera: 'كاميرا',
  pause: 'إيقاف',
  Pause: 'إيقاف مؤقت',
  Sound: 'الصوت',
  '{0} m': '{0} م',
  '{0} leads': '{0} في الصدارة',
  '{0} wins': 'الفوز لـ{0}',
  'Drift left': 'انحراف لليسار',
  'Drift right': 'انحراف لليمين',

  // cameras
  'Start cam': 'كاميرا البداية',
  'Chase cam': 'كاميرا المطاردة',
  'Side cam': 'كاميرا جانبية',
  'TV cam': 'كاميرا التلفزيون',
  'Finish cam': 'كاميرا النهاية',
  Chase: 'مطاردة',
  Side: 'جانبية',
  TV: 'تلفزيون',

  // camel selection
  'Choose your camel': 'اختر هجينك',
  'Each camel has its own top speed and stamina. Sprint burns stamina, pace wins it back.':
    'لكل هجين سرعته القصوى وتحمّله. العَدْو يستهلك التحمّل، والهرولة تعيده.',
  'Race!': 'انطلق!',
  stamina: 'تحمّل',
  'Max speed': 'السرعة القصوى',
  'Max stamina': 'أقصى تحمّل',
  Rating: 'التقييم',
  'Previous camel': 'الهجين السابق',
  'Next camel': 'الهجين التالي',
  'Fast but tires quickly: pace, then sprint the last third.': 'سريع لكنه يتعب بسرعة: هرول، ثم اعدُ في الثلث الأخير.',
  'Plenty of stamina: start your sprint about halfway.': 'تحمّل وافر: ابدأ العَدْو من منتصف السباق تقريبًا.',
  'Well balanced: sprint the last 40%.': 'متوازن: اعدُ في آخر ٤٠٪ من السباق.',
  Distance: 'المسافة',
  'The field': 'المشاركون',
  Settings: 'الإعدادات',
  'No riders on the camels: a robot jockey carries your colours, you follow in your car and urge it on.':
    'لا فرسان على الهجن: راكبٌ آلي يحمل ألوانك، وأنت تتبعه بسيارتك وتحثّه.',
  'Post {0}': 'البوابة {0}',
  Speed: 'السرعة',
  Silks: 'الألوان',
  'Front-runner': 'متصدّر',
  Stalker: 'متربّص',
  Closer: 'حاسم',

  // pause & settings
  Paused: 'متوقف مؤقتًا',
  Resume: 'متابعة',
  'Restart race': 'إعادة السباق',
  'Change camel': 'تغيير الهجين',
  Ambience: 'أجواء الميدان',
  'Crowd, wind and engines': 'الجمهور والرياح والمحركات',
  'Sound effects': 'المؤثرات الصوتية',
  'Horns, hooves and countdown': 'الأبواق والخطوات والعدّ التنازلي',
  Language: 'اللغة',
  Graphics: 'الرسوميات',
  Low: 'منخفضة',
  High: 'عالية',
  Medium: 'متوسطة',
  'Key hints': 'تلميحات المفاتيح',
  Commentary: 'التعليق',
  'Arabic race caller': 'معلّق السباق بالعربية',
  'Camera shake': 'اهتزاز الكاميرا',
  'Full screen': 'ملء الشاشة',
  Camera: 'الكاميرا',
  DONE: 'تم',
  Close: 'إغلاق',
  'Sound off': 'الصوت مغلق',
  'Sound on': 'الصوت مفتوح',

  // banners
  'No. {0} · {1} m · to the start': 'رقم {0} · {1} م · إلى البداية',
  'Go!': 'انطلق!',
  'Yalla!': 'يلّا!',
  'You win!': 'فزت!',
  'You finished {0}': 'أنهيت في المركز {0}',

  // results
  'Official result · {0} m': 'النتيجة الرسمية · {0} م',
  'You won with {0}': 'فزت مع {0}',
  '· you were {0}': '· مركزك {0}',
  Pos: 'المركز',
  Camel: 'الهجين',
  Time: 'الزمن',
  Margin: 'الفارق',
  'Race again': 'سباق جديد',
  'New field': 'مشاركون جدد',
  nose: 'أنف',
  head: 'رأس',
  neck: 'رقبة',
  length: 'طول',
  lengths: 'أطوال',
};

let current: Lang = 'en';

export const lang = () => current;

/** Translate (and fill `{0}`, `{1}`… with `args`). */
export function tr(s: string, ...args: (string | number)[]): string {
  const out = current === 'ar' ? (AR[s] ?? s) : s;
  return args.length ? out.replace(/\{(\d)\}/g, (_, i) => String(args[+i])) : out;
}

/** Text nodes seen so far, with their English source. */
const original = new WeakMap<Text, string>();

/** Switch the page language: direction, title, every static text node and aria-label under `root`. */
export function setLanguage(next: Lang, root: HTMLElement = document.body) {
  current = next;
  const html = document.documentElement;
  html.lang = next;
  html.dir = next === 'ar' ? 'rtl' : 'ltr';
  document.title = next === 'ar' ? `${GAME_TITLE_AR} — سباق الهجن` : `${GAME_TITLE} — Camel Racing`;

  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const node = walk.currentNode as Text;
    let en = original.get(node);
    if (en === undefined) {
      const text = node.data.trim();
      if (!AR[text]) continue;
      en = text;
      original.set(node, en);
    }
    node.data = node.data.replace(node.data.trim(), tr(en));
  }
  for (const el of root.querySelectorAll<HTMLElement>('[aria-label]')) {
    el.dataset.en ??= el.getAttribute('aria-label')!;
    el.setAttribute('aria-label', tr(el.dataset.en));
  }
}
