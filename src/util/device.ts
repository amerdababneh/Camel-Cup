/** What TVs, and the boxes and sticks that go with them, call themselves in the browser's user agent. */
const TV_NAMES = /SMART[- ]?TV|HbbTV|NetCast|Web0S|webOS\.?TV|VIDAA|Viera|BRAVIA|(Android|Google|Mi) ?TV|MIBOX|Chromecast|CrKey|; AFT\w/i;

const askedTV = () => new URLSearchParams(location.search).get('tv');

/** The address of the rider's page (`?join=`), or of the home screen: a `?tv=` in this one stays in it. */
export function pageAt(query = ''): string {
  const tv = askedTV();
  const all = [query, tv && `tv=${tv}`].filter(Boolean).join('&');
  return location.pathname + (all && `?${all}`);
}

/**
 * Most likely a TV, used with a remote: it says so, or it runs Android without a touch screen, which phones and tablets
 * always have. `?tv=1` in the address makes any screen one, and `?tv=0` none.
 */
export function isTV(): boolean {
  const asked = askedTV();
  if (asked === '1' || asked === '0') return asked === '1';
  const { userAgent, maxTouchPoints } = navigator;
  return TV_NAMES.test(userAgent) || (/Android/.test(userAgent) && maxTouchPoints === 0);
}

/** Phones and tablets: touch buttons. Some TV boxes claim a touch screen too. */
export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches && !isTV();

/** iPhone or iPad. An iPad calls itself a Mac, but no Mac has a touch screen. */
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** A touch screen at least 600 points across its short side (Android's own line between phones and tablets). */
export const isTablet = () => isTouchDevice() && Math.min(screen.width, screen.height) >= 600;

/**
 * Graphics chips of cheap and older phones, too slow for High: Adreno up to 619 (and 702), the small and old Malis,
 * PowerVR before its latest series, and drawing without a chip at all.
 */
const WEAK_CHIP = /Adreno \(TM\) ([2-5]\d\d|60\d|61\d|702)\b|Mali-(4\d\d|T\d|G31|G5[127]\b|G7[12]\b)|PowerVR.*(GE8|GX6|G6\d|GT7|GM9|SGX)|Vivante|VideoCore|SwiftShader/i;

/** The graphics chip's name, '' when the browser hides it. */
function graphicsChip(): string {
  const gl = document.createElement('canvas').getContext('webgl');
  if (!gl) return '';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/**
 * A phone that would struggle with High, judged before anything is drawn: little memory, few processor cores or a weak
 * graphics chip. iPhones tell none of these; there the frame rate decides (see RenderSurface.onTooSlow).
 */
export function isWeakPhone(): boolean {
  if (!isTouchDevice() || isTablet() || /iPhone|iPod/.test(navigator.userAgent)) return false;
  const { deviceMemory: gigabytes = 8, hardwareConcurrency: cores = 8 } = navigator as Navigator & { deviceMemory?: number };
  if (gigabytes <= 2 || cores <= 4) return true;
  const chip = graphicsChip();
  return chip ? WEAK_CHIP.test(chip) : gigabytes <= 4;
}
