/**
 * The race caller's script: a non-stop chant in Saudi dialect, in short bursts on one high steady note.
 * It is recorded in long takes, so the voice never resets, and each take is cut into its phrases afterwards;
 * the game strings the phrases together without a gap.
 *
 *   node tools/chant-lines.mjs      write the script to tools/commentary-script.md and count characters
 *
 * Every word carries its tashkeel, as it is said in Saudi Arabia (يَبي، وِش، هِجِن), not as formal Arabic: no case endings.
 * No countries, rulers, real stables or real camels.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ACCENT = '[strong Saudi Najdi accent, colloquial Saudi dialect]';
/** The delivery of the race itself, of the welcome, and of the moments after the winner is home. */
export const VOICE = {
  chant: `${ACCENT} [loud, breathless race caller voice, rapid non-stop monotone chant on one high steady note]`,
  open: `${ACCENT} [loud, proud race caller voice, building up energy]`,
  calm: `${ACCENT} [race caller out of breath after the finish, happy and warm]`,
};

/** key, name, feminine, and its own flourish. */
export const NAMES = [
  ['barq', 'بَرْق', false, 'بَرْق ولَمَع، بَرْق ولَمَع، سَبَق الصَّوت بَرْق'],
  ['shaheen', 'شاهِين', false, 'شاهِين حَلَّق، شاهِين حَلَّق، وعينَه على الصَّدارَة'],
  ['sahm', 'سَهْم', false, 'سَهْم وانْطَلَق، سَهْم وانْطَلَق، ما يْرِدَّه شَي'],
  ['asifa', 'عاصِفَة', true, 'عاصِفَة هَبَّت، عاصِفَة هَبَّت، والغُبار وَراها'],
  ['ghazal', 'غَزال', false, 'غَزال يا زينَه، غَزال يا زينَه، خَفِيف على الرَّمْل'],
  ['sarab', 'سَراب', false, 'سَراب تْشوفَه، سَراب تْشوفَه، وما تِلْحَقَه'],
  ['hilal', 'هِلال', false, 'هِلال وطَلَع، هِلال وطَلَع، نَوَّر المِيدان'],
  ['thuraya', 'ثُرَيّا', true, 'ثُرَيّا فوق، ثُرَيّا فوق، عالْيَة ما تِنْطال'],
  ['dhahab', 'ذَهَب', false, 'ذَهَب يِلْمَع، ذَهَب يِلْمَع، غالي وما يِنْباع'],
  ['rimal', 'رِمال', true, 'رِمال في دارْها، رِمال في دارْها، والرَّمْل يِعْرِفْها'],
  ['suhail', 'سُهَيْل', false, 'سُهَيْل وبان، سُهَيْل وبان، نَجْم اللّيلَة سُهَيْل'],
  ['fajr', 'فَجْر', false, 'فَجْر وبَزَغ، فَجْر وشَقّ، صَبَّح على الكِلّ'],
  ['jamra', 'جَمْرَة', true, 'جَمْرَة وَلَّعَت، جَمْرَة وَلَّعَت، وَلَّعَت المِيدان'],
  ['lulwa', 'لُؤْلُؤَة', true, 'لُؤْلُؤَة تِلْمَع، لُؤْلُؤَة تِلْمَع، يا غَلاها لُؤْلُؤَة'],
  ['shams', 'شَمْس', true, 'شَمْس وأَشْرَقَت، شَمْس وأَشْرَقَت، ما يْغَطِّيها شَي'],
  ['qamar', 'قَمَر', false, 'قَمَر واكْتَمَل، قَمَر واكْتَمَل، ضَوّى الدَّرْب قَمَر'],
];

/** What is said about any camel. `g(m, f)` picks the form for its name. */
const ABOUT = {
  lead1: ['Leads', (n, g) => `${n} في المُقَدِّمَة، ${n} في المُقَدِّمَة، ${n} ${g('ياخِذ', 'تاخِذ')} الصَّدارَة`],
  lead2: ['Still leads', (n, g) => `لا ${g('زال', 'زالَت')} ${n}، لا ${g('زال', 'زالَت')} ${n} قِدّام، والكِلّ ${g('يْطارْدَه', 'يْطارِدْها')}`],
  second1: ['Second', (n, g) => `${g('والثّاني', 'والثّانْيَة')} ${n}، ${n} في المَرْكَز الثّاني، ${n} على بُعْد خَطْوَة`],
  second2: ['Pressing the leader', (n, g) => `${n} ${g('يِضْغَط', 'تِضْغَط')}، ${n} ${g('يِضْغَط', 'تِضْغَط')}، ما ${g('يْخَلّي', 'تْخَلّي')} الصَّدارَة تِرْتاح`],
  third: ['Third', (n, g) => `${g('والثّالِث', 'والثّالْثَة')} ${n}، ${n} ${g('ثالِث', 'ثالْثَة')}، و${n} ${g('يَبي', 'تَبي')} أَكْثَر`],
  move: ['Coming through', (n, g) => `${g('جاي', 'جايَة')} ${n}، ${g('جاي جاي', 'جايَة جايَة')}، ${n} مِن الخَلْف`],
  duel: ['Fighting to the line', (n, g) => `يَلّا يا ${n}، يَلّا يا ${n}، ${n} ${g('يَبيها', 'تَبيها')} ${g('يَبيها', 'تَبيها')}`],
  own: ['Its own flourish', null],
  win: ['Wins', (n, g) => `${n}! ${n}! ${n}! ${n} ${g('ياخِذْها', 'تاخِذْها')}! الفَوْز لِ${n}! النَّصْر لِ${n}!`],
};

const NUMBERS = ['واحِد', 'ثِنِين', 'ثَلاثَة', 'أَرْبَعَة', 'خَمْسَة', 'سِتَّة', 'سَبْعَة', 'ثَمانْيَة'];
const COLOURS = ['الأَحْمَر', 'الأَخْضَر', 'الوَرْدي', 'الأَصْفَر', 'الأَزْرَق', 'الأَبْيَض', 'الأَسْوَد', 'البُرْتُقالي'];

/** Takes about no camel in particular: id → [what it is for, voice, phrases]. */
const GENERAL = {
  welcome: ['Welcome, before the start', 'open', [
    'بِسْم الله، وعلى بَرَكَة الله، يا هَلا ومَرْحَبا بِالجَمِيع، حَيّاكُم الله في المِيدان',
    'مَسّاكُم الله بِالخير يا أَهْل الهِجِن، شَوط جِدِيد، وسِباق جِدِيد',
    'ثَمان مِن الأَصايِل على خَطّ البِدايَة، ثَمان، وكِلَّها تَبي السِّباق',
    'الكِلّ جاهِز، الكِلّ جاهِز، والعْيون على خَطّ البِدايَة',
    'ثَواني، ثَواني وتِنْطَلِق الأَصايِل',
  ]],
  start: ['They’re off', 'chant', [
    'انْطَلَقَت! انْطَلَقَت! انْطَلَقَت الأَصايِل على بَرَكَة الله',
    'وانْطَلَق الشَّوط، انْطَلَق الشَّوط، والهِجِن طايْرَة طايْرَة',
    'انْفَتَح الحاجِز، انْفَتَح الحاجِز، ويَلّا يَلّا يَلّا',
    'بِدايَة قَوِيَّة، بِدايَة نارِيَّة، والكِلّ يَبي المُقَدِّمَة',
  ]],
  fill1: ['Keeps the chant going', 'chant', [
    'والرَّكْب ماشي، الرَّكْب ماشي، والغُبار وَراهُم',
    'والمَسافَة تَنْقُص، المَسافَة تَنْقُص، والحَماس يِزِيد',
    'والسَّيّارات على الجَنْب، تَجْري وِيّاهُم، تَجْري وِيّاهُم',
    'والجُمْهور واقِف، الجُمْهور واقِف، كِلَّن يْنادي على مَطِيَّتَه',
    'يا سَلام يا سَلام، يا زين الهِجِن يا زينْها',
    'الله الله الله، وِش هالشَّوط، وِش هالشَّوط',
    'ما شاء الله، تَبارَك الله، على هالرَّكْض',
    'هذا المِيدان، هذا المِيدان، والمِيدان يا حْمِيدان',
  ]],
  fill2: ['Short verses, to keep it going', 'chant', [
    'يا هِجِن سِيري، يا هِجِن سِيري، والدَّرْب دَرْبِك يا أَصِيلَة',
    'مَن طَلَب العالي، سِهِر اللَّيالي، ومَن بَغى السِّباق تَعَنّى لَه',
    'خِفَّها على الرَّمْل، خِفَّها على الرَّمْل، كَنَّها رِيشَة في هَوا',
    'هَذي الأَصايِل، هَذي الأَصايِل، عِزّ العَرَب مِن زَمان',
    'لا تْقول فات، لا تْقول فات، الشَّوط ما يِنْتِهي إِلّا عِنْد الخَطّ',
  ]],
  bunch: ['The field is close', 'chant', [
    'والكِلّ مَع بَعَض، الكِلّ مَع بَعَض، ما بينْهُم شَي',
    'زَحْمَة على المُقَدِّمَة، زَحْمَة زَحْمَة، والصَّدارَة لِمِين',
    'كِتِف بِكِتِف، كِتِف بِكِتِف، والمُنافَسَة نار',
    'ولا واحِد يَبي يِرْخي، ولا واحِد يَبي يِرْخي',
  ]],
  gap: ['The leader is clear', 'chant', [
    'فَرَق عَن الرَّكْب، فَرَق فَرَق، والباقي يِلْحَقون',
    'والمُقَدِّمَة بِعِيدَة، المُقَدِّمَة بِعِيدَة، مِين يِلْحَقْها',
  ]],
  change: ['The lead changes', 'chant', [
    'تَغَيَّرَت الصَّدارَة، تَغَيَّرَت الصَّدارَة يا جَماعَة',
    'دُخول قَوي، دُخول قَوي، وانْقَلَبَت المُقَدِّمَة',
    'لا لا لا، شوفوا شوفوا، صَدارَة جِدِيدَة',
  ]],
  distance: ['Distance to go', 'chant', [
    'باقي أَلْف مِتِر، أَلْف مِتِر، والشَّوط تَوَّه يِحْمى',
    'نُصّ المَسافَة، نُصّ المَسافَة، والحَسْم قَرَّب',
    'باقي أَرْبَعْمِيَّة، أَرْبَعْمِيَّة مِتِر، أَرْبَعْمِيَّة',
    'باقي مِيتين، مِيتين مِتِر، مِيتين مِتِر يا جَماعَة',
    'باقي مِيَّة، مِيَّة مِتِر، مِيَّة مِتِر والسِّباق',
    'خَمْسِين مِتِر، خَمْسِين، خَمْسِين',
  ]],
  finish: ['The run to the line', 'chant', [
    'يَلّا يَلّا يَلّا، يَلّا يَلّا يَلّا، هذا وَقْتْها',
    'راس بِراس، راس بِراس، راس بِراس',
    'مِين ياخِذْها، مِين ياخِذْها، مِين ياخِذْها',
    'الله أَكْبَر، وِش هالنِّهايَة، وِش هالنِّهايَة',
    'فِكَّها فِكَّها، الحِين الحِين، فِكَّها',
  ]],
  photo: ['Too close to call', 'chant', [
    'مِتْقارْبِين، مِتْقارْبِين مَرَّة، نِنْتِظِر الصّورَة، نِنْتِظِر الصّورَة',
  ]],
  after: ['After the winner', 'calm', [
    'مَبْروك، أَلْف مَبْروك لِلفايِز، تِسْتاهِل السِّباق',
    'شَوط قَوي، شَوط ما يِنْسى، يَعْطِيكُم العافْيَة يا جَماعَة',
    'وحَظّ أَوْفَر لِلباقِين، والمِيدان يِجْمَعْنا دايِم',
  ]],
  bye: ['Goodbye, a different one after each race', 'calm', [
    'في أَمان الله يا أَهْل الهِجِن، نْشوفْكُم على خير',
    'مَع السَّلامَة يا جَماعَة، والمَوْعِد الشَّوط الجاي',
    'انْتَهى الشَّوط، والفَرْحَة ما انْتَهَت، تِصْبِحون على خير',
    'شَرَّفْتونا ونَوَّرْتونا، وحَيّاكُم الله في كِلّ شَوط',
    'نِلْتِقي قِرِيب إِن شاء الله، وعَسى هِجِنْكُم دايِم سَبّاقَة',
    'لا تِبْعِدون، لا تِبْعِدون، الشَّوط الجاي أَحْمى',
    'القَهْوَة جاهْزَة، والتَّمْر حاضِر، ونْشوفْكُم الشَّوط الجاي',
    'إِلى هِنا ونِنْهي شَوطْنا، فِمان الله',
  ]],
};

/** Every take to record: { id, use, text, phrases: [{ id, use, text }] }. */
export function takes() {
  const out = [];
  const add = (id, use, voice, phrases) => {
    let text = '';
    phrases.forEach((p, i) => {
      // remind the voice of the chant on the way, or it drifts back to talking
      if (i % 4 === 0) text += (i ? ' ' : '') + VOICE[voice];
      text += ` ${p.text}${/[!؟]$/.test(p.text) ? '' : '،'}`;
    });
    out.push({ id, use, text, phrases });
  };
  for (const [key, name, fem, own] of NAMES)
    add(`n_${key}`, name, 'chant', Object.entries(ABOUT).map(([k, [use, make]]) => ({ id: `n_${key}_${k}`, use, text: make ? make(name, (m, f) => (fem ? f : m)) : own })));
  add('num', 'Neck numbers', 'chant', NUMBERS.map((w, i) => ({ id: `num_${i + 1}`, use: `No. ${i + 1}`, text: `رَقَم ${w}، رَقَم ${w}، جاي رَقَم ${w}` })));
  add('col', 'Saddle-cloth colours', 'chant', COLOURS.map((c, i) => ({ id: `col_${i + 1}`, use: `No. ${i + 1}`, text: `${c}، ${c} ${c}، شوفوا ${c}` })));
  for (const [id, [use, voice, list]] of Object.entries(GENERAL)) add(id, use, voice, list.map((text, i) => ({ id: `${id}_${i + 1}`, use, text })));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = takes();
  const phrases = all.reduce((n, t) => n + t.phrases.length, 0);
  const chars = all.reduce((n, t) => n + t.text.length, 0);
  const spoken = all.reduce((n, t) => n + t.phrases.reduce((m, p) => m + p.text.length, 0), 0);
  const md = ['# Commentary script', '', `${all.length} takes, ${phrases} phrases. ${chars} characters to record, ${spoken} of them spoken.`, ''];
  for (const t of all) {
    md.push(`## ${t.use}`, '', '| When | Text |', '|---|---|');
    for (const p of t.phrases) md.push(`| ${p.use} | ${p.text} |`);
    md.push('');
  }
  writeFileSync(fileURLToPath(new URL('./commentary-script.md', import.meta.url)), md.join('\n'));
  console.log(`${all.length} takes, ${phrases} phrases, ${chars} characters (${spoken} spoken), longest take ${Math.max(...all.map((t) => t.text.length))}`);
}
