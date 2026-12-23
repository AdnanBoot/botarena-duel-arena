# BotArena — a replayable duel arena for autonomous bots

[![BotArena](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/AdnanBoot/botarena-duel-arena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![Reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/AdnanBoot/botarena-duel-arena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete browser app where two autonomous bot strategies duel over sealed-bid
delivery orders — with deterministic replays, a leaderboard, and a version
comparison. Built for the [BotArena bounty](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

## How to open the app

No build step. Serve `game/` with any static server and open it in desktop Chrome:

```sh
node serve.ts        # serves game/ on http://localhost:8080
```

Or: `python3 -m http.server --directory game 8080`. (Chrome does not load ES
modules from a `file://` URL, so a static server is needed — any one works.)

## The duel

- 30 delivery orders per leg. Each order needs 1–5 capacity units and pays at
  most 8–28 points (its price ceiling).
- Each bot starts with 24 capacity units.
- On every order both bots see the size, the ceiling, and their own remaining
  capacity, then submit one hidden integer bid — or pass.
- A bid is valid only if it is above the bot's cost (3 points per capacity
  unit), not above the ceiling, and the bot has enough capacity left.
- The lowest valid bid wins the order. Equal bids are broken by fixed seat
  priority (seat A wins ties). An order with no valid bid goes to nobody.
- The winner spends the capacity and earns its bid minus its cost.
- The same order sequence is played twice with the seats swapped. The higher
  total score wins the duel; equal totals are a draw.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play the duel order by order with
   both bids, the winner, capacity left and running score visible; play, pause,
   step forward and back.
2. **Replay** — open any finished duel from its seed and step through every
   order; each row says why the order was won or lost. The seed and a short
   hash of the duel log are shown large at the top.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders, seeds 1–3), with wins, draws, losses, league points (3 per win,
   1 per draw) and average score.
4. **Version comparison** — Taktik v1 vs v2 against the same three opponents
   on the same seeds, with the score difference and the orders where the
   result changed.
5. **Developer** — the bot interface, plus JSON export and import of a full
   duel log.

## Determinism

The same seed and the same two bots always produce exactly the same duel log.
Orders come from a seeded PRNG (mulberry32); the random bot draws from a
seeded stream too. The replay screen shows the seed and the FNV-1a hash of
the duel log.

## The bot interface

A bot is a JavaScript function that receives the visible state and returns an
integer bid, or `null` to pass:

```js
function myBot(state) {
  // state.order: { size, ceiling, cost }
  // state.capacityLeft, state.ordersLeft, state.seat ('A' | 'B')
  // state.myScore, state.oppScore, state.history, state.rnd (seeded)
  const bid = state.order.cost + 1;
  if (bid > state.order.ceiling) return null;
  if (state.order.size > state.capacityLeft) return null;
  return bid;
}
```

Add your bot to the `BOTS` array in `game/src/engine.js` — it joins the
leaderboard automatically. To compare two versions of a bot, add both to
`BOT_VERSIONS` in the same file.

## Built-in bots

| Bot | Behaviour |
| --- | --- |
| Sprint | Bids low (cost + 1) to win volume |
| Marge | Bids for margin (ceiling − 1) |
| Taktik | Adapts: picky (high bids) when capacity is scarce, low bids when flush |
| Zufall-fix | Seeded pseudo-random bid between cost + 1 and the ceiling |

## Files

- `game/` — the app: `index.html` plus `src/engine.js` (duel engine, bots,
  leaderboard, version comparison) and `src/app.js` (the five screens).
- `main.ts` — the entry program (Node 22, stdlib only): copies `game/` and
  `screenshots/` to `/output` and writes `dossier.json` with the vendored
  make.fun game library. Run locally with
  `MAKEFUN_OUTPUT_DIR=out node main.ts`.
- `screenshots/` — real captures of the running app (arena, replay,
  leaderboard, version comparison).
- `serve.ts` — tiny static server for local play.
- `vendor/makefun-game.ts` — the make.fun dossier library, vendored from the
  competition kit, unchanged.

No network requests, no tracking, no external fonts or scripts, no wallets or
sign-in anywhere in the app. No general-purpose libraries are used.

## Referral

Built with make.fun — referral code `26nwh9gf`.
