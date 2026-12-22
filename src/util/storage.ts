/** The name a person rides under on this device, as last typed: on a rider's phone, or as a host that plays too. */
export const NAME_KEY = 'camel-cup.pad.name';

/** Read from the browser's storage: '' when there is nothing, or when storage is blocked (private mode). */
export function load(key: string, from: () => Storage = () => localStorage): string {
  try {
    return from().getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function store(key: string, v: string, to: () => Storage = () => localStorage) {
  try {
    to().setItem(key, v);
  } catch {
    /* private mode */
  }
}
