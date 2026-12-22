import type { Runner } from '../race/Race';
import { margin, ordinal } from '../util/format';
import { tr } from '../i18n/locale';
import { $, badge, camelName, escapeHtml, show } from './dom';

export interface ResultsHandlers {
  again(): void;
  fresh(): void;
}

/** A line of the result: a `Runner`, or what the host sent about it. */
export type Finisher = Pick<Runner, 'def' | 'place' | 'finishTime'>;

/** Podium and full result table after the race. */
export class ResultsView {
  static readonly template = /* html */ `
<div id="results" class="overlay hidden">
  <div class="sheet results-sheet">
    <div class="kicker" id="res-kicker">Official result</div>
    <h2 id="res-title"></h2>
    <div class="podium" id="podium"></div>
    <div class="res-scroll">
      <table class="res-table">
        <thead><tr><th>Pos</th><th>Camel</th><th class="num">Time</th><th class="num">Margin</th></tr></thead>
        <tbody id="res-body"></tbody>
      </table>
    </div>
    <div class="sheet-buttons" id="res-buttons"><button class="btn primary" id="btn-again">Race again</button><button class="btn" id="btn-new">New field</button></div>
    <p class="res-wait hidden" id="res-wait">Waiting for the next race…</p>
  </div>
</div>`;

  private last: Parameters<ResultsView['show']> | null = null;
  private player: Finisher | null = null;
  private rider: ((r: Finisher) => string | null) | null = null;

  /**
   * `player` is this screen's own rider, null on a multiplayer host's: its title names the winning rider instead.
   * `rider` (multiplayer): who rode each camel, null for the computer. A phone has no say in what comes next: `on` is null.
   */
  show(order: Finisher[], player: Finisher | null, distance: number, on: ResultsHandlers | null, rider?: (r: Finisher) => string | null) {
    this.last = [order, player, distance, on, rider];
    this.player = player;
    this.rider = rider ?? null;
    const winner = order[0];
    $('res-kicker').textContent = tr('Official result · {0} m', distance);
    const winnerRider = rider?.(winner);
    $('res-title').innerHTML = !player
      ? `${tr('{0} wins', camelName(winner.def))}${winnerRider ? ` <span>· ${escapeHtml(winnerRider)}</span>` : ''}`
      : player.place === 1
        ? tr('You won with {0}', `<em>${camelName(player.def)}</em>`)
        : `${tr('{0} wins', camelName(winner.def))} <span>${tr('· you were {0}', ordinal(player.place))}</span>`;
    this.podium(order);
    this.table(order);
    show('res-buttons', !!on);
    show('res-wait', !on);
    $<HTMLButtonElement>('btn-again').onclick = on && on.again;
    $<HTMLButtonElement>('btn-new').onclick = on && on.fresh;
    show('results', true);
  }

  hide() {
    show('results', false);
  }

  /** Redraw in the current language if open. */
  refresh() {
    if (this.last && !$('results').classList.contains('hidden')) this.show(...this.last);
  }

  private podium(order: Finisher[]) {
    const podium = $('podium');
    podium.innerHTML = '';
    [1, 0, 2].forEach((k) => {
      const r = order[k];
      if (!r) return;
      const el = document.createElement('div');
      el.className = `step p${k + 1}` + (r === this.player ? ' me' : '');
      el.style.setProperty('--c', r.def.look.cloth);
      el.style.setProperty('--a', r.def.look.accent);
      el.innerHTML = `<div class="step-num">${r.def.post}</div><div class="step-name">${camelName(r.def)}</div><div class="step-time">${r.finishTime.toFixed(2)}s</div><div class="step-block">${k + 1}</div>`;
      podium.appendChild(el);
    });
  }

  private table(order: Finisher[]) {
    const body = $('res-body');
    body.innerHTML = '';
    order.forEach((r, i) => {
      const tr = document.createElement('tr');
      const who = this.rider?.(r);
      if (this.player ? r === this.player : who) tr.className = 'me';
      const m = i === 0 ? '' : margin(r.finishTime - order[i - 1].finishTime);
      tr.innerHTML = `<td>${ordinal(r.place)}</td><td>${badge(r.def)}${camelName(r.def)}${who ? ` <small>· ${escapeHtml(who)}</small>` : ''}</td><td class="num">${r.finishTime.toFixed(2)}s</td><td class="num">${m}</td>`;
      body.appendChild(tr);
    });
  }
}
