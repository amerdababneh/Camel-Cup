import { isIOS } from './device';

/** What older Safari calls it. */
type WebkitDocument = Document & { webkitFullscreenElement?: Element; webkitFullscreenEnabled?: boolean; webkitExitFullscreen?: () => Promise<void> };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
const doc = document as WebkitDocument;

/** Not on iPhones, where pages can't go full screen, nor on iPads, where swiping down, the way to run, leaves it. */
export const canFullscreen = () => !isIOS() && !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);

export const isFullscreen = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement);

/** Browsers only allow it from a press, and may refuse: then all stays as it is. */
export function enterFullscreen() {
  const el = doc.documentElement as WebkitElement;
  if (canFullscreen() && !isFullscreen()) (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
}

export function toggleFullscreen() {
  if (isFullscreen()) (doc.exitFullscreen || doc.webkitExitFullscreen)?.call(doc)?.catch?.(() => {});
  else enterFullscreen();
}
