/**
 * Everything `npm run audio` records: generic race commentary in Saudi dialect (no countries, rulers or real
 * stables), lines for every camel name, number and saddle-cloth colour, and the crowd, wind and footstep sounds.
 *
 * Every line opens with an ElevenLabs v4 tag in [brackets]: a Saudi accent and fervour, excited at the least,
 * shouting for the opening, the start, the last 400 m and the finish. Lines use neutral grammar
 * ("الصدارة الحين لبرق") so they suit any camel.
 * Ids are file names: public/audio/voice/<id>.mp3 and public/audio/sfx/<id>.mp3.
 */

const EXCITED = '[Saudi accent, excited, energetic]';
const SHOUT = '[Saudi accent, shouting excitedly]';

/** Camel names as the game shows them (src/race/field.ts), with one line of wordplay each. */
export const NAMES = [
  ['Barq', 'برق', 'برق... برق يا جماعة، كأنه البرق في الميدان!'],
  ['Shaheen', 'شاهين', 'شاهين... ينقض مثل الشاهين على المقدمة!'],
  ['Sahm', 'سهم', 'سهم... انطلاقة ولا السهم!'],
  ['Reeh', 'ريح', 'ريح... تسابق الريح، ما أحد يلحقها!'],
  ['Asifa', 'عاصفة', 'عاصفة... عاصفة هبّت على الميدان!'],
  ['Ghazal', 'غزال', 'غزال... خفة الغزال، يا زينها!'],
  ['Sarab', 'سراب', 'سراب... تشوفها وما تلحقها، سراب!'],
  ['Hilal', 'هلال', 'هلال... طلع الهلال في المقدمة!'],
  ['Thuraya', 'ثريا', 'ثريا... عالية مثل الثريا!'],
  ['Layl', 'ليل', 'ليل... الليل جاي يزحف على الركب!'],
  ['Dhahab', 'ذهب', 'ذهب... ذهب يلمع في الميدان!'],
  ['Rimal', 'رمال', 'رمال... بنت الرمال في ميدانها!'],
  ['Naseem', 'نسيم', 'نسيم... خفيفة مثل النسيم!'],
  ['Saqr', 'صقر', 'صقر... عين الصقر على الصدارة!'],
  ['Suhail', 'سهيل', 'سهيل... نجم سهيل لمع الليلة!'],
  ['Fajr', 'فجر', 'فجر... فجر جديد طالع في هالشوط!'],
  ['Jamra', 'جمرة', 'جمرة... جمرة ولّعت الميدان!'],
  ['Lulwa', 'لؤلؤة', 'لؤلؤة... لؤلؤة الميدان تلمع!'],
  ['Shams', 'شمس', 'شمس... الشمس طلعت على المقدمة!'],
  ['Qamar', 'قمر', 'قمر... القمر نوّر الميدان!'],
  ['Najm', 'نجم', 'نجم... نجم يلمع في سماء التحدي!'],
  ["Zawba'a", 'زوبعة', 'زوبعة... زوبعة والغبار وراها!'],
  ['Wahaj', 'وهج', 'وهج... وهج يخطف العيون!'],
  ['Sayl', 'سيل', 'سيل... سيل ما يوقفه شي!'],
];

/** Neck numbers 1–8 and the saddle-cloth colour of each post (src/config.ts CLOTH_COLORS). */
const NUMBERS = ['واحد', 'ثنين', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية'];
const COLOURS = ['الأحمر', 'الأخضر', 'الوردي', 'الأصفر', 'الأزرق', 'الأبيض', 'الأسود', 'البرتقالي'];

/** Generic lines: group → [tag, variants] (the game picks one it hasn't used lately). */
const GENERIC = {
  intro: [SHOUT, [
    'بسم الله وعلى بركة الله، يا هلا ومرحبا فيكم يا جماعة الخير، حياكم الله في هالشوط!',
    'بسم الله وعلى بركة الله، مساكم الله بالخير من الميدان، والجماهير حاضرة وما قصّرت!',
    'بسم الله وعلى بركة الله، هلا والله بالجميع، شوط جديد وحماس ما بعده حماس!',
  ]],
  field: [EXCITED, ['ثمان من الأصايل على خط البداية، وكلها تبي الصدارة!', 'أسماء ثقيلة في هالشوط، والتحدي قوي يا جماعة!']],
  ready: [EXCITED, ['الكل جاهز... العيون كلها على خط البداية!', 'ثواني وتنطلق الأصايل!']],
  start: [SHOUT, ['انطلقت! انطلقت الأصايل!', 'وانطلقت على بركة الله! يلا يلا!', 'انطلق الشوط، والهجن طايرة!']],
  early: [EXCITED, ['البداية متوازنة، والكل حاسب حساب المسافة', 'الركب للحين متقارب في البداية']],
  bunch: [EXCITED, ['المنافسة حامية، الركب كله مع بعض!', 'ما بين الأوائل إلا شوي!', 'يا حلو التنافس! الميدان مشتعل!']],
  change: [EXCITED, ['صار تغيير! صار دخول!', 'تغيير في الصدارة يا جماعة!']],
  half: [EXCITED, ['نص المسافة، والتحدي يكبر!', 'خلصنا نص الشوط، والحسم قرّب!']],
  m400: [SHOUT, ['أربعمية متر على النهاية!', 'دخلنا الأمتار الأخيرة، باقي أربعمية متر!']],
  m200: [SHOUT, ['ميتين متر! لحظات الحسم!', 'الأمتار الأخيرة! مين بيحسمها؟']],
  wow: [EXCITED, ['الله الله!', 'يا سلام يا سلام!', 'ما شاء الله تبارك الله!', 'يا زينها يا زينها!', 'الله! وش هالقوة!']],
  sprint: [EXCITED, ['انطلاقة قوية من ورا!', 'فكّها الحين! ضغط قوي!']],
  close: [SHOUT, ['متقاربين مرة! راس براس!', 'كتف بكتف على خط النهاية!']],
  photo: [EXCITED, ['النهاية متقاربة مرة، ننتظر الصورة!']],
  end: [SHOUT, ['مبروك للفايز، شوط ولا أروع، يعطيكم العافية!', 'شوط قوي وممتع، مبروك للفايز وحظ أوفر للباقين!']],
};

/** Per-name events: roll call places 1–3, takes the lead, a strong move, tiring, the win, and its wordplay. */
const NAME_LINES = {
  p1: (n) => `${EXCITED} المركز الأول، ${n}`,
  p2: (n) => `${EXCITED} الثاني، ${n}`,
  p3: (n) => `${EXCITED} والثالث، ${n}`,
  lead: (n) => `${EXCITED} الصدارة الحين ل${n}!`,
  move: (n) => `${EXCITED} شوفوا ${n}! دخول قوي!`,
  tired: (n) => `${EXCITED} التعب بدأ يبان على ${n}`,
  win: (n) => `${SHOUT} ${n}! ${n}! الفوز ل${n} يا جماعة!`,
  flavour: null,
};

/** Every voice line: { id, text }. */
export function voiceLines() {
  const out = [];
  for (const [group, [tag, list]] of Object.entries(GENERIC)) list.forEach((text, i) => out.push({ id: `g_${group}_${i + 1}`, text: `${tag} ${text}` }));
  for (const [en, ar, flavour] of NAMES) {
    const key = en.toLowerCase().replace(/[^a-z]/g, '');
    for (const [ev, make] of Object.entries(NAME_LINES)) out.push({ id: `n_${key}_${ev}`, text: make ? make(ar) : `${EXCITED} ${flavour}` });
  }
  NUMBERS.forEach((w, i) => {
    out.push({ id: `num_${i + 1}_lead`, text: `${EXCITED} رقم ${w} قدّام الكل!` });
    out.push({ id: `num_${i + 1}_push`, text: `${EXCITED} رقم ${w} جاي بقوة!` });
  });
  COLOURS.forEach((c, i) => out.push({ id: `col_${i + 1}_push`, text: `${EXCITED} الشعار ${c} جاي بقوة!` }));
  return out;
}

/** Sound effects: { id, prompt, seconds, loop }, from ElevenLabs' sound model v2; `music` ones from its music model. */
export const SFX = [
  { id: 'music_loop', seconds: 32, music: true, prompt: 'Upbeat energetic Kuwaiti khaleeji pop song, instrumental only, classic 1990s and 2000s Gulf hit style: a full Arabic string section playing a soaring unison main melody, oud and qanun answering phrases, bright keyboard lead, deep bass, heavy driving mirwas and tabl Gulf drums in a bouncy danceable khaleeji groove, joyful, fervent and festive, around 115 BPM, consistent energy from start to end with no intro and no outro, seamless loop, no handclaps, no clapping, no vocals, no singing' },
  { id: 'atmosphere', seconds: 30, loop: true, prompt: 'Seamless looping ambience of a desert camel race venue: a large crowd of men chatting and murmuring at a distance, occasional claps and calls, a warm desert breeze, faint far-off car engines, open air, wide stereo, steady and continuous with no build-up or fade, no music, no announcer' },
  { id: 'crowd_murmur', seconds: 22, loop: true, prompt: 'Wide outdoor ambience at a desert camel race track: a large crowd of men talking and murmuring at a distance, occasional claps and short calls, open air, steady and continuous, no music, no announcer' },
  { id: 'crowd_cheer', seconds: 15, loop: true, prompt: 'A big outdoor crowd cheering continuously at the climax of a race: excited shouting, whistling and clapping, sustained roar, wide stereo, open air, no music, no announcer' },
  { id: 'crowd_roar', seconds: 6, loop: false, prompt: 'A huge outdoor crowd erupts in a roar of cheers, whistles and applause as the winner crosses the line, the cheering stays high, open air, no music' },
  { id: 'wind', seconds: 22, loop: true, prompt: 'Open desert wind ambience: a steady warm breeze with gentle gusts, fine sand hissing across the ground, wide and airy, continuous, no birds, no music' },
  { id: 'step_1', seconds: 0.5, loop: false, prompt: "A single soft muffled thump of a camel's padded foot landing on loose sand, low and dull, no hoof click, very short, close" },
  { id: 'step_2', seconds: 0.5, loop: false, prompt: "One soft heavy footfall of a running camel on sand, a dull low thud with a faint sand scuff, no hoof click, very short" },
  { id: 'step_3', seconds: 0.5, loop: false, prompt: "A camel's broad soft foot pressing into sand at a gallop, muffled low thump, very short, no click, close" },
  { id: 'step_4', seconds: 0.5, loop: false, prompt: "Single muted padded footstep in desert sand, deep soft thud and a little sand spray, very short, no hard surface" },
  { id: 'camel_grunt_1', seconds: 2, loop: false, prompt: 'A dromedary camel grumbling with a deep throaty gurgle, short, outdoors, natural' },
  { id: 'camel_grunt_2', seconds: 2, loop: false, prompt: 'A camel moaning and bellowing briefly, deep guttural growl, outdoors, natural' },
];
