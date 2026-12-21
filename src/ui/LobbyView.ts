import qrcode from 'qrcode-generator';
import { RACE } from '../config';
import { lang, tr } from '../i18n/locale';
import type { SeatView } from '../net/protocol';
import { arabicDigits } from '../util/format';
import { $, icon, segmented, show } from './dom';
import { CAMEL, COPY } from './mpArt';

export interface LobbyHandlers {
  start(): void;
  back(): void;
  distance(d: number): void;
  fresh(): void;
  settings(): void;
}

/**
 * Multiplayer lobby on the race screen: the QR code and room code to join with, and the eight camels
 * with who rides each (camels nobody picks are ridden by the computer). The host picks the distance
 * and starts; the first phone in can start too.
 */
export class LobbyView {
  static readonly template = /* html */ `
<div id="lobby" class="lobby hidden">
  <header class="menu-top">
    <div class="menu-top-left"></div>
    <div class="menu-top-right">
      <div class="dist-pill"><span class="dp-label">Distance</span><div class="seg" id="lobby-dist"></div></div>
      <button class="round-btn" id="lobby-settings" aria-label="Settings">${icon('i-gear')}</button>
    </div>
  </header>
  <div class="mp-panel mp-lobby">
    <button class="round-btn mp-back" id="lobby-back" aria-label="Back">${icon('i-chev-l')}</button>
    <h2 class="mp-title">Room lobby</h2>
    <button class="mp-chip" id="lobby-copy" aria-label="Copy the join link"><span>Room ID:</span> <b id="lobby-code">····</b>${COPY}</button>
    <div class="mp-cols">
      <div class="mp-box mp-qrbox">
        <div class="lobby-qr" id="lobby-qr"></div>
        <div class="mp-qr-title">Scan or share QR</div>
        <div class="mp-qr-sub">Share with friends to join your race</div>
        <div class="lobby-url" id="lobby-url"></div>
        <p class="lobby-status" id="lobby-status">Opening the room…</p>
      </div>
      <div class="mp-players">
        <div class="mp-count"><span>Players:</span> <b id="lobby-count">0 / 8</b></div>
        <div class="mp-slots" id="lobby-list"></div>
        <p class="lobby-note">Free camels are ridden by the computer.</p>
      </div>
    </div>
    <button class="btn primary mp-main" id="lobby-start">${icon('i-flag')}<span>Start race</span></button>
    <button class="mp-pill" id="lobby-fresh">New camels</button>
  </div>
</div>`;

  private seats: SeatView[] = [];
  private distance: number = RACE.defaultDistance;
  private on: LobbyHandlers | null = null;
  private status = 'Opening the room…';
  private statusArgs: (string | number)[] = [];
  private url = '';

  get isOpen() {
    return !$('lobby').classList.contains('hidden');
  }

  show(distance: number, on: LobbyHandlers) {
    this.distance = distance;
    this.on = on;
    $('lobby-back').onclick = on.back;
    $('lobby-settings').onclick = on.settings;
    $('lobby-fresh').onclick = on.fresh;
    $('lobby-start').onclick = () => this.seats.some((s) => s.rider) && on.start();
    $('lobby-copy').onclick = () => {
      if (this.url) void navigator.clipboard?.writeText(this.url).then(() => this.setStatus('Join link copied.'), () => {});
    };
    this.drawDistance();
    this.drawSeats();
    show('lobby', true);
  }

  hide() {
    show('lobby', false);
  }

  /** The room is open: QR, code and address. */
  setRoom(code: string, url: string) {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    $('lobby-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    this.url = url;
    $('lobby-code').textContent = code;
    $('lobby-url').textContent = url.replace(/^https?:\/\//, '');
    this.setStatus('Scan the code, or open the address and type the room code.');
  }

  /** A status line under the code (English source text; translated here). */
  setStatus(text: string, ...args: (string | number)[]) {
    this.status = text;
    this.statusArgs = args;
    $('lobby-status').textContent = tr(text, ...args);
  }

  setSeats(seats: SeatView[]) {
    this.seats = seats;
    this.drawSeats();
  }

  /** Redraw in the current language. */
  refresh() {
    if (!this.on) return;
    this.drawDistance();
    this.drawSeats();
    $('lobby-status').textContent = tr(this.status, ...this.statusArgs);
  }

  private drawDistance() {
    const on = this.on;
    if (!on) return;
    segmented($('lobby-dist'), RACE.distances, this.distance, (d) => (lang() === 'ar' ? `${arabicDigits(d)} م` : `${d} m`), (d) => {
      this.distance = d;
      on.distance(d);
    });
  }

  private drawSeats() {
    const list = $('lobby-list');
    list.innerHTML = '';
    for (const s of this.seats) {
      const el = document.createElement('div');
      el.className = `mp-slot${s.rider ? ' ridden' : ''}${s.rider && !s.online ? ' away' : ''}`;
      el.style.setProperty('--c', s.cloth);
      el.style.setProperty('--a', s.accent);
      const name = lang() === 'ar' ? s.nameAr : s.name;
      el.innerHTML = s.rider
        ? `<span class="mp-num">${s.post}</span>${CAMEL}<span class="mp-who"><b>${s.rider}</b><small>${name}</small>` +
          `<i class="mp-tag">${tr(s.online ? 'Ready' : 'Reconnecting')}</i></span>`
        : `<span class="mp-num">${s.post}</span>${CAMEL}<span class="mp-who"><b class="mp-invite">+ ${tr('Invite')}</b><small>${name}</small></span>`;
      list.appendChild(el);
    }
    const riders = this.seats.filter((s) => s.rider).length;
    $('lobby-count').textContent = `${riders} / ${this.seats.length || 8}`;
    $<HTMLButtonElement>('lobby-start').disabled = riders === 0;
    $('lobby-start').querySelector('span')!.textContent = riders ? tr('Start race') : tr('Waiting for riders');
  }
}
