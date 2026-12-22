import './fonts/fonts.css'; // Fredoka + Tajawal, served from src/fonts (same as Shabra-Qamar)
import './styles/index.css';

const ui = document.getElementById('ui')!;

if (new URLSearchParams(location.search).has('join')) {
  // Block Safari's native pinch zoom without cancelling the rider's pointer events.
  document.body.classList.add('pad-mode');
  for (const event of ['gesturestart', 'gesturechange']) {
    document.addEventListener(event, e => e.preventDefault(), { passive: false });
  }
  // a phone opened the race screen's QR code (?join=1234): a rider's page, which loads the 3D race behind it
  void import('./pad/Pad').then(({ Pad }) => new Pad(ui));
} else {
  void import('./boot').then(({ boot }) => boot(ui));
}
