// BotArena duel engine — pure, deterministic, no DOM, no network.
// Rules (brief): 30 delivery orders, each 1-5 capacity units, price ceiling
// 8-28 points. Each bot starts with 24 capacity. A bid is valid only if it is
// above the bot's cost (3 points per capacity unit), not above the ceiling,
// and the bot has enough capacity left. Lowest valid bid wins; equal bids are
// broken by fixed seat priority (seat A wins ties). The winner spends the
// capacity and earns bid minus cost. The same order sequence is played twice
// with the seats swapped; higher total score wins the duel, equal totals draw.
// An order with no valid bid goes to nobody.

export const ORDER_COUNT = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;

/** mulberry32 — small seeded PRNG; same seed always gives the same stream. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 orders for a seed: size 1-5, ceiling 8-28. Deterministic. */
export function generateOrders(seed) {
  const rnd = mulberry32(seed);
  const orders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const size = 1 + Math.floor(rnd() * 5);
    const ceiling = 8 + Math.floor(rnd() * 21);
    orders.push({ index: i, size, ceiling, cost: COST_PER_UNIT * size });
  }
  return orders;
}

/** FNV-1a 32-bit hash, hex — the short duel-log hash shown on replay. */
export function hashLog(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}

/**
 * Bot interface: a bot is a function (state) => integer bid or null (pass).
 * state: { order, capacityLeft, ordersLeft, seat, leg, myScore, oppScore,
 *          history } — only the visible state the brief allows.
 */
function bidSprint(state) {
  // Bids low to win volume: cost + 1, when that fits under the ceiling.
  const bid = state.order.cost + 1;
  if (bid > state.order.ceiling) return null;
  if (state.order.size > state.capacityLeft) return null;
  return bid;
}

function bidMarge(state) {
  // Bids for margin: just under the ceiling, when that still beats cost.
  const bid = state.order.ceiling - 1;
  if (bid <= state.order.cost) return null;
  if (state.order.size > state.capacityLeft) return null;
  return bid;
}

function bidTaktik(state) {
  // Adapts to remaining capacity and orders left: capacity is the scarce
  // resource (24 units vs ~90 demanded), so when capacity is scarce relative
  // to what is left, be picky — bid high and only take high-margin orders;
  // when flush, bid low to convert spare capacity into wins.
  const { order, capacityLeft, ordersLeft } = state;
  if (order.size > capacityLeft) return null;
  const scarcity = capacityLeft / Math.max(1, ordersLeft * 3);
  let bid;
  if (scarcity < 0.7) bid = order.ceiling - 1;
  else if (scarcity < 1.4) bid = Math.floor((order.cost + order.ceiling) / 2);
  else bid = order.cost + 1;
  if (bid <= order.cost) return null;
  if (bid > order.ceiling) bid = order.ceiling;
  return bid;
}

function bidZufall(state) {
  // Seeded pseudo-random: a fresh stream per duel leg, so it stays deterministic.
  const rnd = state.rnd;
  const lo = state.order.cost + 1;
  const hi = state.order.ceiling;
  if (lo > hi) return null;
  if (state.order.size > state.capacityLeft) return null;
  return lo + Math.floor(rnd() * (hi - lo + 1));
}

export const BOTS = [
  { id: 'sprint', name: 'Sprint', tag: 'bids low, wins volume', bid: bidSprint },
  { id: 'marge', name: 'Marge', tag: 'bids for margin', bid: bidMarge },
  { id: 'taktik', name: 'Taktik', tag: 'adapts to capacity left', bid: bidTaktik },
  { id: 'zufall', name: 'Zufall-fix', tag: 'seeded pseudo-random', bid: bidZufall },
];

/** Versioned variants used by the version-comparison screen. */
export const BOT_VERSIONS = {
  taktik: [
    { id: 'taktik', version: 'v1', name: 'Taktik v1', tag: 'midpoint bids', bid: (s) => {
      if (s.order.size > s.capacityLeft) return null;
      const bid = Math.floor((s.order.cost + s.order.ceiling) / 2);
      return bid > s.order.cost ? bid : null;
    } },
    { id: 'taktik', version: 'v2', name: 'Taktik v2', tag: 'adaptive (current)', bid: bidTaktik },
  ],
  sprint: [
    { id: 'sprint', version: 'v1', name: 'Sprint v1', tag: 'cost + 2', bid: (s) => {
      if (s.order.size > s.capacityLeft) return null;
      const bid = s.order.cost + 2;
      return bid <= s.order.ceiling ? bid : null;
    } },
    { id: 'sprint', version: 'v2', name: 'Sprint v2', tag: 'cost + 1 (current)', bid: bidSprint },
  ],
};

export function getBot(id) {
  const bot = BOTS.find((b) => b.id === id);
  if (!bot) throw new Error('unknown bot: ' + id);
  return bot;
}

/** One leg: the same orders, one seat order. Returns the leg record. */
function playLeg(botA, botB, orders, seed, legIndex) {
  const rndA = mulberry32((seed ^ 0x9e3779b9 ^ (legIndex * 7919)) >>> 0);
  const rndB = mulberry32((seed ^ 0x85ebca6b ^ (legIndex * 104729)) >>> 0);
  let capA = START_CAPACITY;
  let capB = START_CAPACITY;
  let scoreA = 0;
  let scoreB = 0;
  const turns = [];
  const history = [];
  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const ordersLeft = orders.length - i;
    const stateA = { order, capacityLeft: capA, ordersLeft, seat: 'A', leg: legIndex, myScore: scoreA, oppScore: scoreB, history, rnd: rndA };
    const stateB = { order, capacityLeft: capB, ordersLeft, seat: 'B', leg: legIndex, myScore: scoreB, oppScore: scoreA, history, rnd: rndB };
    const bidA = botA.bid(stateA);
    const bidB = botB.bid(stateB);
    const validA = Number.isInteger(bidA) && bidA > order.cost && bidA <= order.ceiling && order.size <= capA;
    const validB = Number.isInteger(bidB) && bidB > order.cost && bidB <= order.ceiling && order.size <= capB;
    let winner = null;
    let reason = '';
    if (validA && validB) {
      if (bidA < bidB) { winner = 'A'; reason = 'lowest valid bid'; }
      else if (bidB < bidA) { winner = 'B'; reason = 'lowest valid bid'; }
      else { winner = 'A'; reason = 'equal bids — fixed seat priority (A)'; }
    } else if (validA) { winner = 'A'; reason = 'only valid bid'; }
    else if (validB) { winner = 'B'; reason = 'only valid bid'; }
    else { reason = 'no valid bid — order goes to nobody'; }
    let earned = 0;
    if (winner === 'A') { capA -= order.size; earned = bidA - order.cost; scoreA += earned; }
    if (winner === 'B') { capB -= order.size; earned = bidB - order.cost; scoreB += earned; }
    const turn = {
      order: i, size: order.size, ceiling: order.ceiling, cost: order.cost,
      bidA: validA ? bidA : null, bidB: validB ? bidB : null,
      winner, reason, earned, capA, capB, scoreA, scoreB,
    };
    turns.push(turn);
    history.push(turn);
  }
  return { leg: legIndex, turns, scoreA, scoreB, capA, capB };
}

/**
 * A full duel: the same order sequence twice, seats swapped in leg 2.
 * botA/botB are bot objects; returns the complete duel log (JSON-safe).
 */
export function playDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const leg1 = playLeg(botA, botB, orders, seed, 1);
  const leg2 = playLeg(botB, botA, orders, seed, 2); // seats swapped
  // leg2 scores are recorded from seat B's view; map them back to botA/botB.
  const totalA = leg1.scoreA + leg2.scoreB;
  const totalB = leg1.scoreB + leg2.scoreA;
  const winner = totalA > totalB ? botA.id : totalB > totalA ? botB.id : null;
  const log = {
    game: 'BotArena',
    seed,
    bots: { A: botA.id, B: botB.id },
    orders,
    legs: [
      { leg: 1, seatA: botA.id, seatB: botB.id, turns: leg1.turns, scoreA: leg1.scoreA, scoreB: leg1.scoreB },
      { leg: 2, seatA: botB.id, seatB: botA.id, turns: leg2.turns, scoreA: leg2.scoreB, scoreB: leg2.scoreA },
    ],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winner,
    draw: winner === null,
  };
  log.hash = hashLog(JSON.stringify(log));
  return log;
}

/** Flatten a duel log into one step list (leg 1 turns then leg 2 turns). */
export function duelSteps(log) {
  const steps = [];
  for (const leg of log.legs) {
    for (const t of leg.turns) steps.push({ leg: leg.leg, ...t });
  }
  return steps;
}

/** Round-robin of all built-in bots, each pair in both seat orders. */
export function roundRobin(seeds) {
  const rows = BOTS.map((b) => ({ id: b.id, name: b.name, w: 0, d: 0, l: 0, points: 0, scoreSum: 0, duels: 0 }));
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  const results = [];
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      for (const seed of seeds) {
        const log = playDuel(BOTS[i], BOTS[j], seed);
        const a = byId[BOTS[i].id];
        const b = byId[BOTS[j].id];
        a.scoreSum += log.totals[BOTS[i].id]; b.scoreSum += log.totals[BOTS[j].id];
        a.duels++; b.duels++;
        let outcome;
        if (log.winner === BOTS[i].id) { a.w++; b.l++; a.points += 3; outcome = BOTS[i].id; }
        else if (log.winner === BOTS[j].id) { b.w++; a.l++; b.points += 3; outcome = BOTS[j].id; }
        else { a.d++; b.d++; a.points += 1; b.points += 1; outcome = 'draw'; }
        results.push({ seed, a: BOTS[i].id, b: BOTS[j].id, winner: outcome, scoreA: log.totals[BOTS[i].id], scoreB: log.totals[BOTS[j].id] });
      }
    }
  }
  for (const r of rows) r.avgScore = r.duels ? Math.round((r.scoreSum / r.duels) * 10) / 10 : 0;
  rows.sort((x, y) => y.points - x.points || y.avgScore - x.avgScore);
  return { rows, results };
}

/**
 * Version comparison: bot version X vs version Y against the same three
 * opponents on the same seeds; lists the orders where the result changed.
 */
export function compareVersions(botId, versionX, versionY, opponents, seeds) {
  const versions = BOT_VERSIONS[botId];
  if (!versions) throw new Error('no versions for bot: ' + botId);
  const vx = versions.find((v) => v.version === versionX);
  const vy = versions.find((v) => v.version === versionY);
  if (!vx || !vy) throw new Error('unknown version for ' + botId);
  const rows = [];
  const changedOrders = [];
  for (const oppId of opponents) {
    const opp = getBot(oppId);
    for (const seed of seeds) {
      const logX = playDuel(vx, opp, seed);
      const logY = playDuel(vy, opp, seed);
      // Versions share the base bot id, so totals are keyed by botId.
      const totX = logX.totals[botId];
      const totY = logY.totals[botId];
      rows.push({ opponent: oppId, seed, scoreX: totX, scoreY: totY, diff: totY - totX });
      // Per-order changes: the result of an order changed when its winner
      // changed, or when our bot won it for a different amount (a losing
      // bid that stays losing changes nothing about the result).
      for (let leg = 0; leg < 2; leg++) {
        // Leg 1: our bot is seat A. Leg 2: seats swap, our bot is seat B.
        const ourSeat = leg === 0 ? 'A' : 'B';
        for (let i = 0; i < ORDER_COUNT; i++) {
          const tx = logX.legs[leg].turns[i];
          const ty = logY.legs[leg].turns[i];
          const winnerChanged = tx.winner !== ty.winner;
          const earnedChanged = tx.winner === ourSeat && ty.winner === ourSeat && tx.earned !== ty.earned;
          if (winnerChanged || earnedChanged) {
            const bidX = ourSeat === 'A' ? tx.bidA : tx.bidB;
            const bidY = ourSeat === 'A' ? ty.bidA : ty.bidB;
            const who = (w) => (w === null ? 'none' : w === ourSeat ? 'us' : 'opp');
            changedOrders.push({ opponent: oppId, seed, leg: leg + 1, order: i, bidX, bidY, winnerX: who(tx.winner), winnerY: who(ty.winner) });
          }
        }
      }
    }
  }
  const totalDiff = rows.reduce((s, r) => s + r.diff, 0);
  return { botId, versionX, versionY, rows, changedOrders, totalDiff };
}
