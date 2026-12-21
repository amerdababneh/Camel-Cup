/** Inline art for the multiplayer screens (role cards, lobby slots, copy and edit marks). */

export const CROWN = /* html */ `<svg viewBox="0 0 120 90" class="mp-art" aria-hidden="true">
  <defs><linearGradient id="mp-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a6"/><stop offset=".55" stop-color="#ffc83a"/><stop offset="1" stop-color="#d98a0c"/></linearGradient></defs>
  <path d="M14 30 36 52 60 18 84 52 106 30 98 72H22Z" fill="url(#mp-gold)" stroke="#a8620a" stroke-width="3" stroke-linejoin="round"/>
  <rect x="20" y="70" width="80" height="12" rx="6" fill="url(#mp-gold)" stroke="#a8620a" stroke-width="3"/>
  <circle cx="14" cy="28" r="7" fill="url(#mp-gold)" stroke="#a8620a" stroke-width="3"/><circle cx="60" cy="14" r="7" fill="url(#mp-gold)" stroke="#a8620a" stroke-width="3"/><circle cx="106" cy="28" r="7" fill="url(#mp-gold)" stroke="#a8620a" stroke-width="3"/>
</svg>`;

export const GAMEPAD = /* html */ `<svg viewBox="0 0 120 90" class="mp-art" aria-hidden="true">
  <path d="M30 18h60c14 0 24 12 26 30l3 22c1 10-10 15-17 8L91 66H29L18 78c-7 7-18 2-17-8l3-22c2-18 12-30 26-30Z" fill="#f4f8ff" stroke="#9fb7d6" stroke-width="3"/>
  <path d="M30 36v8h-8v8h8v8h8v-8h8v-8h-8v-8Z" fill="#4c6a92"/>
  <circle cx="86" cy="38" r="5" fill="#f2c230"/><circle cx="96" cy="46" r="5" fill="#e74c3c"/><circle cx="76" cy="46" r="5" fill="#3d8ee8"/><circle cx="86" cy="54" r="5" fill="#3cbf5a"/>
</svg>`;

/** A camel side-on, in `currentColor`. */
export const CAMEL = /* html */ `<svg viewBox="0 0 24 24" class="mp-camel" aria-hidden="true"><use href="#i-camel"/></svg>`;

export const COPY = /* html */ `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2.5"/><path d="M5 16V5.5A2.5 2.5 0 0 1 7.5 3H16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;

export const PENCIL = /* html */ `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 17.5 11-11 3.5 3.5-11 11H4zM16.5 5 18 3.5a1.5 1.5 0 0 1 2 0L20.5 4a1.5 1.5 0 0 1 0 2L19 7.5z"/><path d="M4 22h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
