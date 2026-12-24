import { sanitizeName } from '../net/protocol';
import { NAME_KEY, load, store } from '../util/storage';
import { PENCIL } from './mpArt';

/** The name people ride under on this device, as last typed; '' before that. */
export const savedName = () => sanitizeName(load(NAME_KEY));

/** The field itself, with its pencil; `bindNameField` makes it work. */
export const nameInput = (id: string) =>
  `<input id="${id}" maxlength="12" autocomplete="nickname" enterkeyhint="done" dir="auto" placeholder="Enter your name" aria-label="Player name" />${PENCIL}`;

/** A name that can be changed while already in a room: every key is kept on this device and told to `changed`. Left empty, the name it had comes back. */
export function bindNameField(input: HTMLInputElement, changed: (name: string) => void) {
  let before = savedName();
  const typed = () => {
    const name = sanitizeName(input.value);
    if (!name) return;
    store(NAME_KEY, name);
    changed(name);
  };
  input.value = before;
  input.onfocus = () => (before = input.value);
  input.oninput = typed;
  input.onblur = () => {
    if (sanitizeName(input.value)) return;
    input.value = before;
    typed();
  };
  // in braces: a handler that returns false, as `… && …` does for every other key, stops that key from typing
  input.onkeydown = (e) => {
    if (e.key === 'Enter') input.blur();
  };
}
