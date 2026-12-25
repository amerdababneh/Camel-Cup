import { GAME_TITLE, GAME_TITLE_AR } from '../config';
import type { Lang } from '../settings';

/**
 * English → Arabic. Static UI text is translated in place by `setLanguage` (it walks the text nodes);
 * text built at runtime goes through `tr`, with `{0}`, `{1}` placeholders for values.
 */
const AR: Record<string, string> = {
  // loader
  'Could not load the race': 'تعذّر تحميل السباق',
  Retry: 'إعادة المحاولة',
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
  'm left': 'م متبقية',
  'Out of stamina! Pace to recover': 'نفد التحمّل! هرول لتستعيده',
  '+50%': '+٥٠٪',
  'Stamina boost!': 'دفعة تحمّل!',
  'Too early to sprint! Pace to win stamina back': 'العَدْو مبكر جدًا! هرول لتستعيد التحمّل',
  'Pace first, sprint in the green zone': 'هرول أولًا، ثم اعدُ في المنطقة الخضراء',
  'Sprint now! Your stamina will last': 'اعدُ الآن! تحمّلك يكفي حتى النهاية',
  'Make your stamina last': 'وزّع التحمّل على السباق',
  'Pace until the green zone on the course bar': 'هرول حتى المنطقة الخضراء على شريط المسار',
  'Too early! Ease back to Pace': 'مبكر جدًا! عُد إلى الهرولة',
  'Sprinting now shrinks your green zone': 'العَدْو الآن يقلّص منطقتك الخضراء',
  'Green zone: sprint now!': 'المنطقة الخضراء: اعدُ الآن!',
  'From here your stamina lasts to the finish': 'من هنا يكفي تحمّلك حتى خط النهاية',
  'Tip: watch your stamina against the distance left, and save your sprint for the finish.': 'نصيحة: راقب التحمّل مع المسافة المتبقية، ووفّر العَدْو للنهاية.',
  LIVE: 'مباشر',
  Start: 'البداية',
  Finish: 'النهاية',
  Standings: 'الترتيب',
  Stamina: 'التحمّل',
  'km/h': 'كم/س',
  m: 'م',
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
  'Choose your camel': 'اختيار الهجن',
  'Each camel has its own top speed and stamina. Sprint burns stamina, pace wins it back.':
    'لكل هجين سرعته القصوى وتحمّله. العَدْو يستهلك التحمّل، والهرولة تعيده.',
  Cancel: 'إلغاء',
  'Start when ready': 'الانطلاق عند الجاهزية',
  'Race!': 'انطلق!',
  stamina: 'تحمّل',
  'Max speed': 'السرعة القصوى',
  'Max stamina': 'أقصى تحمّل',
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
  Stayer: 'طويل النفَس',
  'All-rounder': 'متوازن',
  Sprinter: 'سريع',

  // pause & settings
  Paused: 'متوقف مؤقتًا',
  Resume: 'متابعة',
  'Restart race': 'إعادة السباق',
  'Change camel': 'تغيير الهجين',
  'Back to lobby': 'العودة إلى الردهة',
  Stay: 'البقاء',
  'Close the room?': 'إغلاق الغرفة؟',
  'Everyone in it will have to join again.': 'سيحتاج كل من فيها إلى الانضمام من جديد.',
  'Close room': 'إغلاق الغرفة',
  'Leave the room?': 'مغادرة الغرفة؟',
  'You can join again with room ID {0}.': 'يمكنك الانضمام من جديد برقم الغرفة {0}.',
  'Leave room': 'مغادرة الغرفة',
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
  // multiplayer: home, lobby and race screen
  'Single player': 'لاعب واحد',
  Multiplayer: 'لعب جماعي',
  'The race shows on this screen; everyone rides a camel from their own phone.': 'يظهر السباق على هذه الشاشة، وكل لاعب يقود مطيّته من جواله.',
  'Host on this screen': 'استضافة على هذه الشاشة',
  'Join a race': 'الانضمام إلى سباق',
  Back: 'رجوع',
  'Join on your phone': 'انضم من جوالك',
  'The race is paused on the main screen.': 'السباق متوقف مؤقتًا على الشاشة الرئيسية.',
  'Waiting for the race screen…': 'بانتظار شاشة السباق…',
  'Loading the race: {0}': 'تحميل السباق: {0}',
  'The race picture is still loading ({0}). You can already ride.': 'ما زالت صورة السباق تُحمَّل ({0}). يمكنك القيادة من الآن.',
  'Hold W to sprint, S to pace · A and D to drift': 'اضغط مطولاً على W للجري وعلى S للهرولة · A وD للانحراف',
  'Hold Sprint to run, Pace to save stamina · arrows to drift': 'اضغط مطولاً على عَدْو للجري وعلى هرولة لتوفير التحمّل · الأسهم للانحراف',
  'Room code': 'رمز الغرفة',
  'Opening the room…': 'جارٍ فتح الغرفة…',
  'Scan the code, or open the address and type the room code.': 'امسح الرمز، أو افتح العنوان واكتب رمز الغرفة.',
  Riders: 'المتسابقون',
  'Camels without a rider are ridden by the computer. The first phone to join can start the race too.': 'الهجن بلا متسابق يقودها الحاسوب. وأول جوال ينضم يستطيع بدء السباق أيضاً.',
  'Start race': 'ابدأ السباق',
  'Start race · {0} riding': 'ابدأ السباق · {0} متسابق',
  'Waiting for riders': 'بانتظار المتسابقين',
  'Start anyway': 'ابدأ على أي حال',
  'Waiting for {0}. The race will start by itself.': 'بانتظار {0}. سيبدأ السباق تلقائياً.',
  'The race starts as soon as your phone has loaded.': 'سيبدأ السباق فور اكتمال التحميل على جوالك.',
  reconnecting: 'يعيد الاتصال',
  'The game’s server has stopped: phones can’t join until it runs again.': 'توقف خادم اللعبة: لا يمكن للجوالات الدخول حتى يعمل من جديد.',
  'No internet connection: the room needs it to let phones in.': 'لا يوجد اتصال بالإنترنت: الغرفة تحتاجه لدخول الجوالات.',
  'Couldn’t open the room ({0}). Go back and try again.': 'تعذّر فتح الغرفة ({0}). ارجع وحاول مجدداً.',
  '{0} rides No. {1}': '{0} يقود رقم {1}',
  '{0} lost connection: the computer rides No. {1}': 'انقطع اتصال {0}: الحاسوب يقود رقم {1}',
  '{0} lost connection': 'انقطع اتصال {0}',
  '{0} left: the computer rides No. {1}': 'غادر {0}: الحاسوب يقود رقم {1}',
  '{0} left': 'غادر {0}',
  '{0} is back': 'عاد {0}',
  '{0} riding': '{0} متسابق',
  '{0} m · to the start': '{0} م · إلى خط البداية',

  // multiplayer: a rider's phone
  'Join the race': 'انضم إلى السباق',
  'Your name': 'اسمك',
  Join: 'انضمام',
  'The room code is on the race screen.': 'رمز الغرفة على شاشة السباق.',
  'Type the 4-digit room code from the race screen.': 'اكتب رمز الغرفة المكوّن من ٤ أرقام من شاشة السباق.',
  'Type your name.': 'اكتب اسمك.',
  'Room {0}': 'الغرفة {0}',
  'Connecting…': 'جارٍ الاتصال…',
  'Connection lost. Reconnecting…': 'انقطع الاتصال… نحاول مجدداً',
  'The race screen is reconnecting…': 'شاشة السباق تعيد الاتصال…',
  'No room with this code. Check the number on the race screen.': 'لا توجد غرفة بهذا الرمز. تأكد من الرقم على شاشة السباق.',
  'This room is full.': 'الغرفة ممتلئة.',
  'A new version is out: reload the page.': 'نسخة جديدة متاحة، يرجى تحديث الصفحة.',
  'Couldn’t reconnect to the room.': 'تعذّر الاتصال بالغرفة.',
  'The race screen closed the room.': 'أغلقت شاشة السباق الغرفة.',
  'A race is on. Pick a camel for the next one.': 'السباق جارٍ. اختر مطيّتك للسباق القادم.',
  'Tap a camel to ride it.': 'اضغط على مطيّة لتقودها.',
  'All camels are taken.': 'كل الهجن محجوزة.',
  'Waiting for the host to start the race…': 'بانتظار المضيف لبدء السباق…',
  You: 'أنت',
  Free: 'متاحة',
  Rhythm: 'الإيقاع',
  Run: 'جري',
  Running: 'يجري',
  'Two-finger controls': 'التحكم بإصبعين',
  'Waiting for the next race…': 'بانتظار السباق القادم…',
  // the fact shown while loading (the facts are in trivia.ts)
  'Did you know…?': 'هل تعلم؟',
  // multiplayer panels (role, lobby, join room)
  'Select this device role': 'اختر دور هذا الجهاز',
  Host: 'المضيف',
  'Show the race on this screen': 'اعرض السباق على هذه الشاشة',
  'Create room': 'إنشاء غرفة',
  Player: 'لاعب',
  'Ride from this device': 'اركب من هذا الجهاز',
  'Join room': 'الانضمام لغرفة',
  'Room lobby': 'ردهة الغرفة',
  'Room ID:': 'رقم الغرفة:',
  'Copy the join link': 'نسخ رابط الانضمام',
  'Scan or share QR': 'امسح الرمز أو شاركه',
  'Share with friends to join your race': 'شاركه مع أصدقائك لينضموا إلى سباقك',
  'Players:': 'اللاعبون:',
  'Host plays too': 'المضيف يلعب أيضًا',
  'Free camels are ridden by the computer.': 'الهجن المتاحة يقودها الحاسوب.',
  'Tap your camel to change it or your name. The computer rides the free ones.': 'اضغط على مطيّتك لتغييرها أو لتغيير اسمك. الهجن المتاحة يقودها الحاسوب.',
  Select: 'اختيار',
  Taken: 'محجوز',
  '{0} rides this camel.': '{0} يقود هذا الهجين.',
  Invite: 'دعوة',
  Reconnecting: 'يعيد الاتصال',
  'Join link copied.': 'تم نسخ رابط الانضمام.',
  'Enter your name and room ID': 'اكتب اسمك ورقم الغرفة',
  'Player name': 'اسم اللاعب',
  'Room ID (numbers only)': 'رقم الغرفة (أرقام فقط)',
  'Join race': 'انضم للسباق',
  'Enter your name': 'اكتب اسمك',
  // controls and the practice run
  Controls: 'التحكم',
  'Two-finger': 'بإصبعين',
  Easy: 'سهل',
  'Swipe down to run, tap to pace': 'اسحب للأسفل للجري، وانقر للهرولة',
  'Hold the Sprint and Pace buttons': 'اضغط مطولاً على زرّي عَدْو وهرولة',
  'Alternate taps to pace, swipe down to run': 'انقر بالتناوب للهرولة واسحب للأسفل للجري',
  'Practice run': 'جولة تدريبية',
  'Play again': 'العب مجددًا',
  'Before the next race': 'قبل السباق القادم',
  'Swipe down with two fingers, left then right': 'اسحب للأسفل بإصبعين، اليسار ثم اليمين',
  'Keep swiping in turn: faster swipes, faster run': 'واصل السحب بالتناوب: كلما أسرعت، أسرع الهجين',
  'Hold Sprint to run': 'اضغط مطولاً على عَدْو للجري',
  'Your stamina drains while you sprint': 'ينفد التحمل أثناء الانطلاق',
  'Hold W or Up Arrow to sprint': 'اضغط مطولاً على W أو السهم للأعلى للجري',
  'Tap left and right in turn to pace': 'انقر يميناً ويساراً بالتناوب للهرولة',
  'Pacing wins your stamina back': 'الهرولة تعيد لك التحمّل',
  'Hold Pace to keep moving': 'اضغط مطولاً على هرولة لمواصلة الحركة',
  'Hold S or Down Arrow to pace': 'اضغط مطولاً على S أو السهم للأسفل للهرولة',
  'Swipe left or right to drift': 'اسحب يمينًا أو يسارًا لتغيير المسار',
  'Find a gap in the field': 'ابحث عن فجوة بين الهجن',
  'Hold an arrow button to drift': 'اضغط مطولًا على زر السهم لتغيير المسار',
  'Hold Left or Right Arrow to drift': 'اضغط مطولًا على السهم يمينًا أو يسارًا لتغيير المسار',
  Swipe: 'اسحب',
  Buttons: 'أزرار',
  Tap: 'انقر',
  'Swipe down in turn to run': 'اسحب للأسفل بالتناوب للجري',
  'Tap in turn to pace': 'انقر بالتناوب للهرولة',
  'Swipe sideways to drift': 'اسحب جانبياً لتغيير المسار',
  "You're ready!": 'أنت جاهز!',
  'Ride on to the finish line': 'تابع الجري حتى خط النهاية',
  'Practice complete!': 'أحسنت! انتهى التدريب',
  '{0} m in {1}s': '{0} م في {1} ث',
  Skip: 'تخطَّ',
  or: 'أو',
  Practice: 'تدريب',
  'The practice run comes before your next race': 'الجولة التدريبية قبل سباقك القادم',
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
