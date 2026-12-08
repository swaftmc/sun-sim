# Continuation prompt — Assembly Exchange

Continue the Assembly Exchange project in `C:\Users\taylo\ai-sandbox\sun sim`. Do not rebuild it from scratch. Read `README.md`, `src/engine.js`, `src/desk.js`, `src/app.js`, `public/desk.js`, `public/index.html`, and the tests before editing.

## What the project is

Assembly Exchange is a classroom UN-simulation trade desk. Students trade printed resource lots between country delegations. The app tracks wallets, multi-resource trades, engine upgrades, round results, history/reverts, and a lot-level admin editor. A Cloudflare Worker serves the app, a Durable Object stores shared state, and `assembly-exchange.html` is a single-file offline build.

## Integration context

This app is one module inside a larger Model UN / United Nations simulation game. Do not treat the trade desk as the whole game. The surrounding game may own the country roster, player assignments, round schedule, scoring, and presentation layer.

Keep these boundaries integration-friendly:

- Stable ISO3 country codes, resource keys, lot IDs (`TO-XXX`), and QR payloads (`?card=XXX`). Other tools may depend on them.
- Versioned state (`version: 2`) and event-shaped history. Trades, upgrades, reverts, production and admin edits should stay replayable.
- One Worker + Durable Object per game instance or period. P2 and P3 are already separate instances; future periods should follow the same pattern rather than sharing state.
- JSON APIs under `/api/*` and the `x-desk-token` session header. Prefer integration through the API over screen-scraping.
- Per-deployment QR/PDF origins. Printed cards must point at the correct instance.
- No classroom-specific assumptions in the engine. The roster belongs in data, not in logic.

Before changing the integration surface, ask the teacher for the game contract: how the main game identifies countries/players, starts and ends rounds, reads scores, and authenticates. Do not guess at an external schema.

## Live deployments

- Period 2: <https://assembly-exchange.swaft.workers.dev/>
- Period 3: <https://assembly-exchange-p3.swaft.workers.dev/>
- GitHub: <https://github.com/swaftmc/sun-sim> — public, MIT, `main` branch.

P2 and P3 are separate Workers with independent Durable Object state and independent passwords. Both default to password `12345`; change it from **Admin → Desk password**.

## Current state

P2 uses `src/data.json`: 34 countries, 603 printed lots, the updated names (`Kevin Z`, `Kevin c`, `Armit`, `Taniya`, etc.), 5 upgrade levels.

P3 uses `src/data-p3.json`: the original 30-country roster from `assembly-exchange-original.html` (Julian, James, Graham, Henry, etc.), 566 printed lots, 5 upgrade levels. It excludes the four P2-only countries (`SSD`, `ETH`, `LBY`, `PAK`). P3 cards need to be printed from the P3 PDF.

Both live desks are on a clean Round 01.

## Features already implemented

- Multi-resource trades on either side, including typed `+` deals and guided add/remove rows.
- Manpower and Land are non-tradable; they are only spent on upgrades.
- Trade Credits removed from data, wallets, cards, CSV and PDFs.
- Five engine levels. Upgrade cost is current level × the engine's paired resource cost.
- Engine production is granted at the start of each new round but produces no printed lots.
- Upgrades can be bought during an open round; blocked after End round.
- History can revert trades and upgrades, including older rounds, with dependency checks.
- Clear history resets the whole desk.
- Physical USB barcode scanner works anywhere on the page (`TO-XXX` + Enter); camera scanning retained.
- Admin page: full lot-by-lot editor for every country, action-log CSV download, password change.
- Durable Object persists desk state, password hash, sessions and the action log.
- Standalone offline build forces `window.__OFFLINE__ = true`.

## Architecture

- `src/engine.js`: authoritative trade/upgrade/revert/production engine.
- `src/data.json`: P2 data; `src/data-p3.json`: P3 data.
- `src/app.js`: shared Worker routes (`/api/data`, `/api/login`, `/api/state`, `/api/command`, `/api/log`, QR, PDF).
- `src/desk.js`: Durable Object factory (`makeDesk(DATA)`).
- `src/desk-p2.js`, `src/desk-p3.js`: deployment-specific Desk classes.
- `src/worker.js`, `src/worker-p3.js`: deployment entries.
- `public/desk.js`: client UI, trade flow, history, admin, scanner, auth gate.
- `public/desk-engine.js`: deployed copy of `src/engine.js`.
- `tests/engine-check.mjs`, `tests/p3-check.mjs`: runnable assertions.
- `tools/build-standalone.mjs`, `tools/build-p3-data.mjs`: build/data generators.
- `wrangler.jsonc`, `wrangler.p3.jsonc`: P2/P3 deployment configs.

## Invariants to preserve

- Keep P2 and P3 data separate; do not make P3 inherit P2 player names.
- Keep the exact requested names and 34 P2 countries.
- Do not reintroduce Trade Credits.
- Do not make Manpower or Land tradable.
- Do not make production grants re-tradable as printed lots.
- Do not reset live desk state without explicit permission; it erases history.
- Keep the app usable by a USB keyboard-wedge scanner without focusing an input.
- Rebuild `public/desk-engine.js` and `assembly-exchange.html` after engine/client changes.
- Preserve the external integration contract: ISO3 codes, lot IDs, QR URLs, API paths, and state version.
- Do not couple the engine to one classroom, one period, or one scoring scheme.

## Commands

```powershell
cd "C:\Users\taylo\ai-sandbox\sun sim"
Copy-Item src\engine.js public\desk-engine.js -Force
node tests\engine-check.mjs
node tests\p3-check.mjs
node tools\build-standalone.mjs
node tools\build-p3-data.mjs
npx wrangler deploy
npx wrangler deploy --config wrangler.p3.jsonc
```

Local test server:

```powershell
npx wrangler dev --port 8792 --local --persist-to .wrangler/test
```

## Suggested next work

1. Ask the teacher for the main UN game’s integration contract before adding adapters or changing the API.
2. Test the admin lot editor end-to-end on a local Worker, then confirm P3’s roster with the teacher.
3. Reprint P3 cards from `https://assembly-exchange-p3.swaft.workers.dev/delegation-cards.pdf`; P2 cards remain unchanged.
4. Decide whether admin should have a separate password. Right now anyone with the site password can edit lots.
5. Consider expiring login sessions and adding a route-level auth/log test.
6. Verify both PDFs still contain no Trade Credits after any data change.
7. Commit and push to `main` only after tests pass.

## Handoff note

The current implementation is deployed and verified. Prefer small, targeted changes and rerun both test files before deploying.
