import { lang, tr } from '../i18n/locale';
import { STYLE_LABEL, type CamelDef } from '../race/field';

/** Element by id; the UI templates are mounted once, so every id is known to exist. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export const show = (id: string, visible: boolean) => $(id).classList.toggle('hidden', !visible);

/** Text from another player, such as a name, made safe to put into HTML. */
export const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Saddle-cloth number badge in the camel's colours. */
export const badge = (d: CamelDef, cls = 'cloth') => `<span class="${cls}" style="--c:${d.look.cloth};--a:${d.look.accent}">${d.post}</span>`;

/** A row of buttons where exactly one is selected. */
export function segmented<T>(container: HTMLElement, values: readonly T[], selected: T, html: (v: T) => string, onPick: (v: T) => void) {
  container.innerHTML = '';
  for (const v of values) {
    const b = document.createElement('button');
    b.className = v === selected ? 'selected' : '';
    b.innerHTML = html(v);
    b.addEventListener('click', () => {
      container.querySelectorAll('button').forEach((x) => x.classList.toggle('selected', x === b));
      onPick(v);
    });
    container.appendChild(b);
  }
}

/** The camel's name in the current language. */
export const camelName = (d: CamelDef) => (lang() === 'ar' ? d.nameAr : d.name);

export const styleLabel = (d: CamelDef) => tr(STYLE_LABEL[d.style]);

/** Inline SVG icon from the sprite in index.html. */
export const icon = (id: string, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;
