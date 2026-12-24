/**
 * Keeps the page at its size on iPhones, which ignore the viewport tag's "no zoom". The styles (touch-action, see
 * base.css) stop two fingers and double taps everywhere but on lists that scroll; the gesture events stop two fingers
 * there. And the page goes back to its place after the keyboard, which pushes it up to show the field.
 */
export function keepSize() {
  for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  addEventListener('focusout', () => setTimeout(() => document.activeElement instanceof HTMLInputElement || scrollTo(0, 0)));
}
