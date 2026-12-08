# Assembly Exchange

Source: <https://github.com/swaftmc/sun-sim>

Trade-desk app for the Assembly Exchange classroom simulation. A Cloudflare Worker serves the desk UI, a Durable Object holds the shared state, and a single-file offline build works without a server.

## Deployments

- Period 2: <https://assembly-exchange.swaft.workers.dev/>
- Period 3: <https://assembly-exchange-p3.swaft.workers.dev/>

The P3 Worker uses the original 30-country roster from `assembly-exchange-original.html`. The P2 Worker uses the expanded 34-country data in `src/data.json`.

Both apps start with the shared desk password `12345`. Change it from **Admin → Desk password** after deploying.

## Commands

```sh
node tests/engine-check.mjs
node tools/build-standalone.mjs
node tools/build-p3-data.mjs
npx wrangler deploy
npx wrangler deploy --config wrangler.p3.jsonc
```

`assembly-exchange.html` is the offline single-file build. Rebuild it after changing the client, engine or data.

## Data

- `src/data.json`: Period 2 roster, 34 countries.
- `src/data-p3.json`: Period 3 roster, 30 countries, generated from the original HTML roster.
- `public/desk-engine.js`: deployed copy of `src/engine.js`; refresh it before deploying.
