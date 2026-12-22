import qrcode from 'qrcode-generator';
import { RACE } from '../config';
import { lang, tr } from '../i18n/locale';
import { loadingRiders, sanitizeName, type SeatView } from '../net/protocol';
import { arabicDigits } from '../util/format';
import { NAME_KEY, load, store } from '../util/storage';
import { $, escapeHtml, icon, segmented, show } from './dom';
import { CAMEL, COPY, PENCIL } from './mpArt';

export interface LobbyHandlers {
  start(): void;
  back(): void;
  distance(d: number): void;
  fresh(): void;
  settings(): void;
  /** The host rides camel `post` under this name; 0: it only shows the race. */
  ride(post: number, name: string): void;
  rename(name: string): void;
}

/**
 * Multiplayer lobby on the race screen: the QR code and room code to join with, and the eight camels
 * with who rides each (camels nobody picks are ridden by the computer). The host picks the distance
 * and starts; the first phone in can start too. With "Host plays too" on, one of the camels is the host's:
 * its name is typed right on the camel, and any free one can be picked instead.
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
        <div class="mp-phead">
          <div class="mp-count"><span>Players:</span> <b id="lobby-count">0 / 8</b></div>
          <label class="mp-host"><span>Host plays too</span><input type="checkbox" class="switch" role="switch" id="lobby-play" /></label>
        </div>
        <div class="mp-slots" id="lobby-list"></div>
        <p class="lobby-note" id="lobby-note"></p>
      </div>
    </div>
    <div class="mp-go">
      <button class="btn primary mp-main" id="lobby-start">${icon('i-flag')}<span>Start race</span></button>
      <button class="mp-pill" id="lobby-fresh">New camels</button>
    </div>
  </div>
</div>`;

  private seats: SeatView[] = [];
  /** The host's own camel, 0 when it only shows the race, and the name it rides under, as typed. */
  private own = 0;
  /** Start has been pressed, and the race waits for the phones still loading. */
  private waiting = false;
  private name = load(NAME_KEY);
  /** The camels as they are on screen. */
  private readonly tiles: string[] = [];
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
    const play = $<HTMLInputElement>('lobby-play');
    play.onchange = () => on.ride(play.checked ? (this.seats.find((s) => !s.rider)?.post ?? 0) : 0, this.riderName());
    const list = $('lobby-list');
    list.onclick = (e) => {
      const free = (e.target as Element).closest<HTMLElement>('.free');
      if (free) on.ride(Number(free.dataset.post), this.riderName());
    };
    list.oninput = () => {
      this.name = $<HTMLInputElement>('lobby-name').value;
      store(NAME_KEY, sanitizeName(this.name));
      on.rename(this.riderName());
    };
    list.onkeydown = (e) => {
      e.stopPropagation(); // Enter picks a camel or ends the name here, instead of starting the race
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.target.blur();
    };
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

  /** Who rides what; `own` is the host's camel (0: it only shows the race); `waiting`: the start is held for phones still loading. */
  setSeats(seats: SeatView[], own: number, waiting: boolean) {
    this.seats = seats;
    this.own = own;
    this.waiting = waiting;
    this.drawSeats();
  }

  private riderName() {
    return sanitizeName(this.name) || tr('Host');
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
    const { seats, own, tiles } = this;
    const list = $('lobby-list');
    seats.forEach((s, i) => {
      const html = this.tile(s);
      if (html === tiles[i]) return; // left as it is, so the host can go on typing a name
      tiles[i] = html;
      if (list.children[i]) list.children[i].outerHTML = html;
      else list.insertAdjacentHTML('beforeend', html);
    });
    const field = own ? $<HTMLInputElement>('lobby-name') : null;
    if (field && field.value !== this.name) field.value = this.name;
    const riders = seats.filter((s) => s.rider).length;
    const full = riders === seats.length;
    const loading = loadingRiders(seats);
    const held = this.waiting && loading.length > 0;
    $('lobby-note').classList.toggle('held', held);
    $('lobby-note').textContent = held ? tr('Waiting for {0} to load. The race will start by itself.', loading.join(lang() === 'ar' ? '، ' : ', ')) : tr(
      full ? 'All camels are taken.' : own ? 'Tap a free camel to switch. The computer rides the rest.' : 'Free camels are ridden by the computer.',
    );
    const play = $<HTMLInputElement>('lobby-play');
    play.checked = !!own;
    play.disabled = !own && full;
    $('lobby-count').textContent = `${riders} / ${this.seats.length || 8}`;
    $<HTMLButtonElement>('lobby-start').disabled = riders === 0;
    $('lobby-start').querySelector('span')!.textContent = tr(!riders ? 'Waiting for riders' : held ? 'Start anyway' : 'Start race');
  }

  /** One camel of the list: the host's own with its name to type, somebody else's, or a free one. */
  private tile(s: SeatView): string {
    const mine = s.post === this.own;
    const pick = !!this.own && !s.rider; // the host can take this one instead
    const cls = mine ? ' ridden own' : pick ? ' free' : !s.rider ? '' : !s.online ? ' ridden away' : s.ready ? ' ridden' : ' ridden loading';
    const who = mine
      ? `<span class="mp-name"><input id="lobby-name" maxlength="12" autocomplete="nickname" enterkeyhint="done" dir="auto" placeholder="${tr('Host')}" aria-label="${tr('Player name')}" />${PENCIL}</span>`
      : s.rider
        ? `<b dir="auto">${escapeHtml(s.rider)}</b>`
        : `<b class="mp-invite">${pick ? tr('Free') : `+ ${tr('Invite')}`}</b>`;
    const tag = mine ? 'You' : !s.rider ? '' : !s.online ? 'Reconnecting' : s.ready ? 'Ready' : 'Loading';
    const el = pick ? 'button' : 'div';
    return (
      `<${el} class="mp-slot${cls}" data-post="${s.post}" style="--c:${s.cloth};--a:${s.accent}"><span class="mp-num">${s.post}</span>${CAMEL}` +
      `<span class="mp-who">${who}<span class="mp-line"><small>${lang() === 'ar' ? s.nameAr : s.name}</small>${tag && `<i class="mp-tag">${tr(tag)}</i>`}</span></span></${el}>`
    );
  }
}
