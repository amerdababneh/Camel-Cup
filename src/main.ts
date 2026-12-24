import camelFit from '../assets/generated/camel.bin?url';
import camel from '../assets/generated/camel.glb?url';
import './fonts/fonts.css'; // Fredoka + Tajawal, served from src/fonts (same as Shabra-Qamar)
import { prepareLinks } from './net/prepare';
import './styles/index.css';
import { isTouchDevice } from './util/device';
import { keepSize } from './util/noZoom';

const ui = document.getElementById('ui')!;

// the camels are the first thing to see after this page: their files come along with the code that draws them
for (const href of [camel, camelFit]) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', fetchPriority: 'low', href }));
}

// in case a room is opened: a PC takes its time over this; a phone does it when it joins one
if (!isTouchDevice()) void prepareLinks();
keepSize();

if (new URLSearchParams(location.search).has('join')) {
  // a phone opened the race screen's QR code (?join=1234): a rider's page, which loads the 3D race behind it
  void import('./pad/Pad').then(({ Pad }) => new Pad(ui));
} else {
  void import('./boot').then(({ boot }) => boot(ui));
}
