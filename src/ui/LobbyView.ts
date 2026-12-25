import qrcode from 'qrcode-generator';
import { RACE } from '../config';
import { lang, tr } from '../i18n/locale';
import { loadingRiders, type SeatView } from '../net/protocol';
import { arabicDigits } from '../util/format';
import { canFullscreen, toggleFullscreen } from '../util/fullscreen';
import { $, escapeHtml, icon, segmented, show } from './dom';
import { CAMEL, COPY, PENCIL } from './mpArt';

export interface LobbyHandlers {
  start(): void;
  back(): void;
  distance(d: number): void;
  settings(): void;
  /** "Host plays too" switched on or off. */
  plays(on: boolean): void;
  /** The host's own camel tapped: to choose another one, or change the name. */
  choose(): void;
  /** A free camel tapped: the host rides that one instead. */
  ride(post: number): void;
}

/**
 * Multiplayer lobby on the race screen: the QR code and room code to join with, and the eight camels
 * with who rides each (camels nobody picks are ridden by the computer). The host picks the distance
 * and starts, and nobody else can. With "Host plays too" on, one of the camels is the host's:
 * a tap on it goes to the camel selection, for another camel or name, and a tap on a free one takes that one.
 */
export class LobbyView {
  static readonly template = /* html */ `
<div id="lobby" class="lobby hidden">
  <header class="menu-top">
    <div class="menu-top-left"></div>
    <div class="menu-top-right">
      <div class="dist-pill"><span class="dp-label">Distance</span><div class="seg" id="lobby-dist"></div></div>
      <button class="round-btn" id="lobby-full" aria-label="Full screen">${icon('i-expand')}</button>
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
    </div>
  </div>
</div>`;

  private seats: SeatView[] = [];
  /** The host's own camel; 0 when it only shows the race. */
  private own = 0;
  /** Start has been pressed, and the race waits for the phones still loading. */
  private waiting = false;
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
    $('lobby-full').onclick = () => toggleFullscreen();
    show('lobby-full', canFullscreen());
    $('lobby-start').onclick = on.start;
    const play = $<HTMLInputElement>('lobby-play');
    play.onchange = () => on.plays(play.checked);
    const list = $('lobby-list');
    list.onclick = (e) => {
      const post = Number((e.target as Element).closest<HTMLElement>('button')?.dataset.post);
      if (post) post === this.own ? on.choose() : on.ride(post);
    };
    list.onkeydown = (e) => e.stopPropagation(); // Enter picks a camel here, instead of starting the race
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
      if (html === tiles[i]) return; // left as it is, so a tap on it isn't lost
      tiles[i] = html;
      if (list.children[i]) list.children[i].outerHTML = html;
      else list.insertAdjacentHTML('beforeend', html);
    });
    const riders = seats.filter((s) => s.rider).length;
    const full = riders === seats.length;
    const loading = loadingRiders(seats);
    const held = this.waiting && loading.length > 0;
    $('lobby-note').classList.toggle('held', held);
    $('lobby-note').textContent = held ? tr('Waiting for {0}. The race will start by itself.', loading.join(lang() === 'ar' ? '، ' : ', ')) : tr(
      own ? 'Tap your camel to change it or your name. The computer rides the free ones.' : full ? 'All camels are taken.' : 'Free camels are ridden by the computer.',
    );
    const play = $<HTMLInputElement>('lobby-play');
    play.checked = !!own;
    play.disabled = !own && full;
    $('lobby-count').textContent = `${riders} / ${this.seats.length || 8}`;
    const riding = seats.some((s) => s.online);
    $<HTMLButtonElement>('lobby-start').disabled = !riding;
    $('lobby-start').querySelector('span')!.textContent = tr(!riding ? 'Waiting for riders' : held ? 'Start anyway' : 'Start race');
  }

  /** One camel of the list: the host's own, somebody else's, or a free one. */
  private tile(s: SeatView): string {
    const mine = s.post === this.own;
    const pick = !!this.own && !s.rider; // the host can take this one instead
    const cls = mine ? ' ridden own' : pick ? ' free' : !s.rider ? '' : !s.online ? ' ridden away' : s.ready ? ' ridden' : ' ridden loading';
    const name = s.rider && `<b dir="auto">${escapeHtml(s.rider)}</b>`;
    const who = mine ? `<span class="mp-name">${name}${PENCIL}</span>` : name || `<b class="mp-invite">${pick ? tr('Free') : `+ ${tr('Invite')}`}</b>`;
    const tag = mine ? 'You' : !s.rider ? '' : !s.online ? 'Reconnecting' : s.ready ? 'Ready' : 'Loading';
    const el = mine || pick ? 'button' : 'div';
    return (
      `<${el} class="mp-slot${cls}" data-post="${s.post}" style="--c:${s.cloth};--a:${s.accent}"><span class="mp-num">${s.post}</span>${CAMEL}` +
      `<span class="mp-who">${who}<span class="mp-line"><small>${lang() === 'ar' ? s.nameAr : s.name}</small>${tag && `<i class="mp-tag">${tr(tag)}</i>`}</span></span></${el}>`
    );
  }
}
