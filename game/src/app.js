// BotArena app — the five screens, all driven by the real engine in engine.js.
// No network requests, no external fonts or scripts. Open game/index.html
// from any static server (Chrome does not load ES modules from file://).
import { BOTS, BOT_VERSIONS, getBot, playDuel, duelSteps, roundRobin, compareVersions } from './engine.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // arena | replay | board | compare (screenshot mode)
const SEED = Number(params.get('seed')) || 20261223;

const state = {
  screen: SHOT || 'arena',
  botA: 'sprint',
  botB: 'taktik',
  seed: SEED,
  log: null,
  step: 0, // steps revealed in arena/replay (0..60)
  playing: false,
  timer: null,
  replaySeed: SEED,
};

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function showScreen(name) {
  state.screen = name;
  for (const s of ['arena', 'replay', 'board', 'compare', 'dev']) {
    $('screen-' + s).style.display = s === name ? 'block' : 'none';
    $('tab-' + s).classList.toggle('active', s === name);
  }
  if (name === 'board') renderBoard();
  if (name === 'compare') renderCompare();
}

function newDuel() {
  state.log = playDuel(getBot(state.botA), getBot(state.botB), state.seed);
  state.step = 0;
  state.playing = false;
  clearInterval(state.timer);
  renderArena();
}

function stepTo(n) {
  if (!state.log) return;
  state.step = Math.max(0, Math.min(60, n));
  renderArena();
  renderReplay();
}

function playPause() {
  if (!state.log) newDuel();
  state.playing = !state.playing;
  $('btn-play').textContent = state.playing ? 'Pause' : 'Play';
  clearInterval(state.timer);
  if (state.playing) {
    state.timer = setInterval(() => {
      if (state.step >= 60) { state.playing = false; $('btn-play').textContent = 'Play'; clearInterval(state.timer); return; }
      stepTo(state.step + 1);
    }, 450);
  }
}

function scoreAt(step) {
  // Running totals after `step` turns (both legs), from the duel log.
  let a = 0, b = 0, capA = 24, capB = 24;
  const steps = duelSteps(state.log);
  for (let i = 0; i < step; i++) {
    const t = steps[i];
    if (t.leg === 1) {
      if (t.winner === 'A') { a += t.earned; capA = t.capA; } else if (t.winner === 'B') { b += t.earned; capB = t.capB; }
    } else {
      // Leg 2 seats are swapped: seat A is botB, seat B is botA.
      if (t.winner === 'A') { b += t.earned; capB = t.capA; } else if (t.winner === 'B') { a += t.earned; capA = t.capB; }
    }
  }
  return { a, b, capA, capB };
}

function turnRow(t, showWhy) {
  const winnerName = t.winner === 'A' ? esc(state.log.bots.A) : t.winner === 'B' ? esc(state.log.bots.B) : '—';
  return `<tr class="${t.winner ? 'w' + t.winner : 'none'}"><td>${t.leg}·${t.order + 1}</td>`
    + `<td>${t.size}</td><td>${t.ceiling}</td><td>${t.cost}</td>`
    + `<td>${t.bidA === null ? 'pass' : t.bidA}</td><td>${t.bidB === null ? 'pass' : t.bidB}</td>`
    + `<td>${winnerName}</td><td>${t.earned}</td><td>${t.capA} / ${t.capB}</td><td>${t.scoreA} / ${t.scoreB}</td>`
    + (showWhy ? `<td class="why">${esc(t.reason)}</td>` : '') + '</tr>';
}

function renderArena() {
  const log = state.log;
  if (!log) return;
  $('arena-seed').textContent = 'SEED ' + log.seed + '  ·  LOG #' + log.hash;
  $('arena-title').textContent = getBot(state.botA).name + '  vs  ' + getBot(state.botB).name;
  const s = scoreAt(state.step);
  $('arena-score').textContent = `${getBot(state.botA).name} ${s.a} — ${s.b} ${getBot(state.botB).name}`;
  $('arena-cap').textContent = `Capacity left: ${getBot(state.botA).name} ${s.capA} · ${getBot(state.botB).name} ${s.capB}  ·  order ${Math.min(state.step, 60)} / 60`;
  const steps = duelSteps(log).slice(0, state.step);
  $('arena-table').innerHTML = steps.map((t) => turnRow(t, false)).join('')
    || '<tr><td colspan="10">Press Play or Step to run the duel order by order.</td></tr>';
  const done = state.step >= 60;
  $('arena-result').textContent = done
    ? (log.winner ? `Duel over — ${getBot(log.winner).name} wins ${log.totals[log.winner]} to ${log.totals[log.winner === state.botA ? state.botB : state.botA]}`
      : `Duel over — draw ${log.totals[state.botA]} to ${log.totals[state.botB]}`)
    : '';
  $('btn-back').disabled = state.step === 0;
  $('btn-fwd').disabled = state.step >= 60;
}

function renderReplay() {
  const log = state.log;
  if (!log) return;
  $('replay-seed').textContent = 'SEED ' + log.seed + '  ·  LOG #' + log.hash;
  $('replay-title').textContent = 'Replay: ' + getBot(state.botA).name + ' vs ' + getBot(state.botB).name;
  const steps = duelSteps(log);
  const cur = steps[Math.min(state.step, 59)];
  $('replay-why').textContent = state.step === 0
    ? 'No order played yet — step forward to see why each order was won or lost.'
    : `Order ${cur.leg}·${cur.order + 1}: size ${cur.size}, ceiling ${cur.ceiling}, cost ${cur.cost}. `
      + `Bids ${cur.bidA === null ? 'pass' : cur.bidA} vs ${cur.bidB === null ? 'pass' : cur.bidB}. `
      + (cur.winner ? `${getBot(cur.winner === 'A' ? state.botA : state.botB).name} wins it (+${cur.earned}) — ${cur.reason}.`
        : `Nobody wins it — ${cur.reason}.`);
  $('replay-table').innerHTML = steps.slice(0, state.step).map((t) => turnRow(t, true)).join('')
    || '<tr><td colspan="11">Nothing replayed yet.</td></tr>';
}

function renderBoard() {
  const lb = roundRobin([1, 2, 3]);
  $('board-table').innerHTML = lb.rows.map((r, i) =>
    `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td>`
    + `<td><b>${r.points}</b></td><td>${r.avgScore}</td><td>${r.duels}</td></tr>`).join('');
  $('board-note').textContent = 'Round-robin, every pair in both seat orders, seeds 1–3. 3 points per win, 1 per draw.';
}

function renderCompare() {
  const cmp = compareVersions('taktik', 'v1', 'v2', ['sprint', 'marge', 'zufall'], [11, 22]);
  $('compare-title').textContent = `Taktik v1 vs v2 — total difference ${cmp.totalDiff >= 0 ? '+' : ''}${cmp.totalDiff} points over ${cmp.rows.length} duels`;
  $('compare-table').innerHTML = cmp.rows.map((r) =>
    `<tr><td>${esc(r.opponent)}</td><td>${r.seed}</td><td>${r.scoreX}</td><td>${r.scoreY}</td>`
    + `<td class="${r.diff >= 0 ? 'pos' : 'neg'}">${r.diff >= 0 ? '+' : ''}${r.diff}</td></tr>`).join('');
  const shown = cmp.changedOrders.slice(0, 12);
  $('compare-changed').innerHTML = shown.map((c) =>
    `<li>vs ${esc(c.opponent)} · seed ${c.seed} · leg ${c.leg} · order ${c.order + 1}: `
    + `bid ${c.bidX === null ? 'pass' : c.bidX} → ${c.bidY === null ? 'pass' : c.bidY}, `
    + `winner ${c.winnerX || 'none'} → ${c.winnerY || 'none'}</li>`).join('')
    + (cmp.changedOrders.length > 12 ? `<li>…and ${cmp.changedOrders.length - 12} more changed orders.</li>` : '');
  $('compare-note').textContent = `${cmp.changedOrders.length} orders changed result between v1 and v2 across the same opponents and seeds.`;
}

function exportLog() {
  if (!state.log) return;
  const blob = new Blob([JSON.stringify(state.log, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-duel-seed-${state.log.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function importLog(text) {
  try {
    const log = JSON.parse(text);
    if (!log || log.game !== 'BotArena' || !Array.isArray(log.legs)) throw new Error('not a BotArena duel log');
    state.log = log;
    state.botA = log.bots.A;
    state.botB = log.bots.B;
    state.seed = log.seed;
    state.step = 0;
    $('import-status').textContent = `Imported duel seed ${log.seed}, log #${log.hash}. Use Replay to step through it.`;
    renderArena();
    renderReplay();
    showScreen('replay');
  } catch (e) {
    $('import-status').textContent = 'Import failed: ' + e.message;
  }
}

function botOptions(select, selected) {
  select.innerHTML = BOTS.map((b) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${esc(b.name)} — ${esc(b.tag)}</option>`).join('');
}

function init() {
  botOptions($('sel-a'), state.botA);
  botOptions($('sel-b'), state.botB);
  $('seed-input').value = state.seed;
  $('sel-a').addEventListener('change', (e) => { state.botA = e.target.value; newDuel(); });
  $('sel-b').addEventListener('change', (e) => { state.botB = e.target.value; newDuel(); });
  $('seed-input').addEventListener('change', (e) => { state.seed = Number(e.target.value) || 1; newDuel(); });
  $('btn-play').addEventListener('click', playPause);
  $('btn-back').addEventListener('click', () => stepTo(state.step - 1));
  $('btn-fwd').addEventListener('click', () => stepTo(state.step + 1));
  $('btn-new').addEventListener('click', () => { state.seed = Math.floor(Math.random() * 900000) + 1; $('seed-input').value = state.seed; newDuel(); });
  $('btn-export').addEventListener('click', exportLog);
  $('btn-import').addEventListener('click', () => importLog($('import-box').value));
  $('import-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    if (!f) return;
    f.text().then(importLog);
  });
  for (const s of ['arena', 'replay', 'board', 'compare', 'dev']) {
    $('tab-' + s).addEventListener('click', () => showScreen(s));
  }
  // Screenshot mode: pre-run the duel so the capture shows a live state.
  newDuel();
  if (SHOT === 'arena') stepTo(17);
  if (SHOT === 'replay') { stepTo(23); showScreen('replay'); }
  if (SHOT === 'board') showScreen('board');
  if (SHOT === 'compare') showScreen('compare');
  if (!SHOT) showScreen('arena');
}

document.addEventListener('DOMContentLoaded', init);
