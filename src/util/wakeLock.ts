// Keeps the screen on during a race (same approach as LaddersNSlides lib/wakeLock.js): the Wake Lock API
// where it exists (HTTPS), otherwise a hidden, muted, playing video made from a canvas stream, the
// NoSleep.js idea, so there is no file to ship. Must be started from a tap.

interface Lock {
  release(): Promise<void>;
  addEventListener?(type: 'release', fn: () => void): void;
}

let lock: Lock | null = null;
let video: HTMLVideoElement | null = null;
let wanted = false;

async function request() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Lock> } };
  if (nav.wakeLock && window.isSecureContext) {
    try {
      lock = await nav.wakeLock.request('screen');
      lock.addEventListener?.('release', () => (lock = null));
      return;
    } catch {
      /* fall back to the video */
    }
  }
  startVideo();
}

function startVideo() {
  try {
    if (!video) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 2;
      const g = canvas.getContext('2d');
      const stream = (canvas as HTMLCanvasElement & { captureStream?(fps: number): MediaStream }).captureStream?.(1);
      if (!stream || !g) return;
      let k = 0; // a changing pixel keeps the stream "playing"
      setInterval(() => {
        g.fillStyle = k++ & 1 ? '#010101' : '#000';
        g.fillRect(0, 0, 2, 2);
      }, 1000);
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('aria-hidden', 'true');
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0.01;pointer-events:none;top:0;left:0';
      video.srcObject = stream;
      document.body.append(video);
    }
    void video.play().catch(() => {});
  } catch {
    /* not supported: the screen may dim */
  }
}

/** Call from a tap when riding starts. */
export function keepAwake() {
  wanted = true;
  void request();
}

export function allowSleep() {
  wanted = false;
  void lock?.release().catch(() => {});
  lock = null;
  video?.pause();
}

// the lock is dropped whenever the page is hidden: take it again on return
document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') void request();
});
