/** Keys some TV remotes only number: OK, the arrows, and Back on LG and Samsung. */
const BY_NUMBER: Record<number, string> = { 13: 'Enter', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 461: 'GoBack', 10009: 'GoBack' };

const OK = new Set(['Enter', 'NumpadEnter', 'Select', 'Accept']);
const BACK = new Set(['Escape', 'GoBack', 'BrowserBack']);

const given = (name: string) => (name && name !== 'Unidentified' ? name : '');

/** The key pressed, as `KeyboardEvent.code` names it. Some remotes leave that empty: then the key's own name stands in, or its number. */
export function codeOf(e: KeyboardEvent): string {
  const { code, key, keyCode } = e;
  if (given(code)) return code;
  if (key === ' ') return 'Space';
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  return given(key) || BY_NUMBER[keyCode] || '';
}

/** Enter, or OK on a remote. */
export const isOk = (e: KeyboardEvent) => OK.has(codeOf(e)) || OK.has(e.key);

/** Escape, or Back on a remote. */
export const isBack = (e: KeyboardEvent) => BACK.has(codeOf(e)) || BACK.has(e.key) || BY_NUMBER[e.keyCode] === 'GoBack';
