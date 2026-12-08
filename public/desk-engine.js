// Authoritative trade and upgrade engine, shared by the Durable Object (truth) and the client (preview).
export function exchangeEngine({ countries, resources, cards, upgrades = {}, nonTradable = [] }) {
  const codes = Object.keys(countries), kinds = Object.keys(resources);
  const engines = Object.keys(upgrades.engines || {});
  const blocked = new Set(nonTradable);
  const startLevel = Number.isSafeInteger(upgrades.startLevel) ? upgrades.startLevel : 1;
  const maxLevel = Number.isSafeInteger(upgrades.maxLevel) ? upgrades.maxLevel : startLevel;
  const makeRound = (id, opened = null, production = null) => ({ id, opened, ended: null, production, trades: [], upgrades: [], adjustments: [] });
  const initial = () => ({ version: 2, rounds: [makeRound(1)] });

  function apply(state, event) {
    const r = state.rounds.find((x) => x.id === event.round) || state.rounds.at(-1);
    switch (event.type) {
      case 'trade': r.trades.push({ id: event.id, time: event.time, moves: event.moves }); break;
      case 'upgrade': (r.upgrades ||= []).push({ id: event.id, time: event.time, c: event.c, engine: event.engine, level: event.level, costs: event.costs, spends: event.spends }); break;
      case 'adjust': (r.adjustments ||= []).push({ id: event.id, time: event.time, changes: event.changes }); break;
      case 'undo': {
        if (event.kind === 'upgrade') {
          const u = (r.upgrades || []).find((x) => x.id === event.id);
          if (u) u.voided = event.time;
          refreshProduction(state);
        } else {
          const t = r.trades.find((x) => x.id === event.id);
          if (t) t.voided = event.time;
        }
        break;
      }
      case 'end': r.ended = event.time; break;
      case 'resume': r.ended = null; break;
      case 'new': state.rounds.push(makeRound(r.id + 1, event.time, event.production)); break;
    }
    return state;
  }

  function inventory(round) {
    const quantities = {}, lots = {};
    for (const c of codes) quantities[c] = Object.fromEntries(kinds.map((k) => [k, countries[c].facts[k].units]));
    for (const [c, grants] of Object.entries(round.production || {}))
      for (const [k, n] of Object.entries(grants)) quantities[c][k] += n;
    for (const [id, [c, , n]] of Object.entries(cards)) lots[id] = { [c]: n };
    for (const t of round.trades) if (!t.voided) for (const m of t.moves) {
      const k = cards[m.id][1]; lots[m.id][m.from] -= m.n; lots[m.id][m.to] = (lots[m.id][m.to] || 0) + m.n;
      quantities[m.from][k] -= m.n; quantities[m.to][k] += m.n;
    }
    for (const u of round.upgrades || []) if (!u.voided) {
      for (const s of u.spends || []) lots[s.id][u.c] -= s.n;
      for (const cost of u.costs) quantities[u.c][cost.k] -= cost.n;
    }
    for (const a of round.adjustments || []) for (const ch of a.changes) {
      const kind = cards[ch.id][1];
      lots[ch.id][ch.c] = (lots[ch.id][ch.c] || 0) + ch.n;
      quantities[ch.c][kind] += ch.n;
    }
    return { quantities, lots };
  }

  // Replays a round's trades and upgrades in order; false if any entry no longer balances.
  function validRound(round) {
    const quantities = {}, lots = {};
    for (const c of codes) quantities[c] = Object.fromEntries(kinds.map((k) => [k, countries[c].facts[k].units]));
    for (const [c, grants] of Object.entries(round.production || {}))
      for (const [k, n] of Object.entries(grants)) quantities[c][k] += n;
    for (const [id, [c, , n]] of Object.entries(cards)) lots[id] = { [c]: n };
    const levels = {};
    for (const c of codes) levels[c] = Object.fromEntries(engines.map((e) => [e, startLevel]));
    const events = [];
    for (const t of round.trades) if (!t.voided) events.push({ time: t.time, trade: t });
    for (const u of round.upgrades || []) if (!u.voided) events.push({ time: u.time, upgrade: u });
    for (const a of round.adjustments || []) events.push({ time: a.time, adjust: a });
    events.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    for (const e of events) {
      if (e.adjust) {
        for (const ch of e.adjust.changes) {
          const kind = cards[ch.id][1], next = (lots[ch.id][ch.c] || 0) + ch.n;
          if (next < 0 || quantities[ch.c][kind] + ch.n < 0) return false;
          lots[ch.id][ch.c] = next; quantities[ch.c][kind] += ch.n;
        }
        continue;
      }
      if (e.trade) for (const m of e.trade.moves) {
        const k = cards[m.id][1], held = lots[m.id]?.[m.from] || 0;
        if (!k || held < m.n || quantities[m.from][k] < m.n) return false;
        lots[m.id][m.from] -= m.n; lots[m.id][m.to] = (lots[m.id][m.to] || 0) + m.n;
        quantities[m.from][k] -= m.n; quantities[m.to][k] += m.n;
      } else if (e.upgrade.level !== levels[e.upgrade.c][e.upgrade.engine] + 1) return false;
      if (e.upgrade) for (const cost of e.upgrade.costs) {
        if (quantities[e.upgrade.c][cost.k] < cost.n) return false;
        quantities[e.upgrade.c][cost.k] -= cost.n;
      }
      if (e.upgrade) {
        for (const s of e.upgrade.spends || []) {
          if (!lots[s.id] || (lots[s.id][e.upgrade.c] || 0) < s.n) return false;
          lots[s.id][e.upgrade.c] -= s.n;
        }
        levels[e.upgrade.c][e.upgrade.engine] = e.upgrade.level;
      }
    }
    return true;
  }

  // Rebuilds every round's production from the upgrades that are still in force.
  function refreshProduction(state) {
    const levels = {};
    for (const c of codes) levels[c] = Object.fromEntries(engines.map((e) => [e, startLevel]));
    for (const r of state.rounds) {
      if (r.id > 1) {
        const row = {};
        for (const c of codes) {
          const grants = {};
          for (const e of engines) if (levels[c][e] > 0) grants[e] = levels[c][e];
          if (Object.keys(grants).length) row[c] = grants;
        }
        r.production = row;
      }
      for (const u of r.upgrades || []) if (!u.voided) levels[u.c][u.engine] = Math.max(levels[u.c][u.engine], u.level);
    }
  }

  function normalize(offers) {
    if (!Array.isArray(offers) || offers.length !== 2) throw Error('Choose two delegations.');
    return offers.map((o) => ({
      c: o?.c,
      items: Array.isArray(o?.items)
        ? o.items.map((item) => ({ k: item?.k, n: item?.n }))
        : (o && o.k ? [{ k: o.k, n: o.n }] : []),
    }));
  }
  function check(offers, inv) {
    const legs = normalize(offers);
    for (const leg of legs) {
      if (!Object.hasOwn(countries, leg.c)) throw Error('Choose a country or delegate from the roster.');
      const totals = new Map();
      for (const item of leg.items) {
        if (!Object.hasOwn(resources, item.k) || !Number.isSafeInteger(item.n) || item.n <= 0) throw Error('Choose a resource and a positive whole number of units.');
        if (blocked.has(item.k)) throw Error(resources[item.k].label + ' cannot be traded. Spend it on upgrades instead.');
        totals.set(item.k, (totals.get(item.k) || 0) + item.n);
      }
      for (const [k, n] of totals) if (n > inv.quantities[leg.c][k]) throw Error(countries[leg.c].short + ' holds only ' + inv.quantities[leg.c][k] + ' ' + resources[k].label + '.');
    }
    if (legs[0].c === legs[1].c) throw Error('Choose two different countries.');
    if (!legs.some((leg) => leg.items.length)) throw Error('Add at least one resource to the trade.');
    return legs;
  }
  function movesFor(offers, inv) {
    const legs = check(offers, inv);
    const moves = [];
    for (const [index, leg] of legs.entries()) {
      const totals = new Map();
      for (const item of leg.items) totals.set(item.k, (totals.get(item.k) || 0) + item.n);
      for (const [k, n] of totals) {
        let left = n;
        const ids = Object.keys(cards).filter((id) => cards[id][1] === k && inv.lots[id][leg.c] > 0)
          .sort((a, b) => Number(cards[a][0] === leg.c) - Number(cards[b][0] === leg.c));
        for (const id of ids) {
          const take = Math.min(left, inv.lots[id][leg.c]); moves.push({ id, n: take, from: leg.c, to: legs[1 - index].c });
          left -= take; if (!left) break;
        }
        if (left) throw Error('The balance changed. Review the trade and try again.');
      }
    }
    return moves;
  }

  function levelsFor(state, c) {
    const levels = Object.fromEntries(engines.map((e) => [e, startLevel]));
    for (const r of state.rounds) for (const u of r.upgrades || []) if (!u.voided && u.c === c && Object.hasOwn(levels, u.engine)) levels[u.engine] = Math.max(levels[u.engine], u.level);
    return levels;
  }
  function productionFor(state) {
    const grants = {};
    for (const c of codes) {
      const levels = levelsFor(state, c), row = {};
      for (const e of engines) if (levels[e] > 0) row[e] = levels[e];
      if (Object.keys(row).length) grants[c] = row;
    }
    return grants;
  }
  function upgradeCost(engine, level) {
    return Object.entries(upgrades.engines[engine].costs || {}).map(([k, per]) => ({ k, n: per * level }));
  }
  function spend(c, k, n, inv, out) {
    let left = n;
    const ids = Object.keys(cards).filter((id) => cards[id][1] === k && (inv.lots[id][c] || 0) > 0);
    for (const id of ids) {
      const take = Math.min(left, inv.lots[id][c]);
      out.push({ id, n: take }); inv.lots[id][c] -= take; left -= take;
      if (!left) break;
    }
    // Units produced by engines have no printed lot; they are spent without a token record.
  }
  function upgradePlan(state, c, engine, inv) {
    if (!Object.hasOwn(countries, c)) throw Error('Choose a country or delegate from the roster.');
    if (!Object.hasOwn(upgrades.engines || {}, engine)) throw Error('Choose an engine to upgrade.');
    const spec = upgrades.engines[engine], level = levelsFor(state, c)[engine];
    if (level >= maxLevel) throw Error(spec.label + ' is already at its maximum level.');
    const costs = upgradeCost(engine, level);
    for (const cost of costs) if (cost.n > inv.quantities[c][cost.k]) throw Error(countries[c].short + ' needs ' + cost.n + ' ' + resources[cost.k].label + ' to upgrade ' + spec.label + '.');
    const spends = [];
    for (const cost of costs) spend(c, cost.k, cost.n, inv, spends);
    return { level: level + 1, costs, spends };
  }

  function decide(state, command, time) {
    const latest = state.rounds.at(-1);
    const r = state.rounds.find((x) => x.id === command?.round);
    if (!r) throw Error('The round changed. Review the current round.');
    const type = command.type, isLatest = r.id === latest.id;
    if ((type === 'new' || type === 'resume') && (!isLatest || !r.ended)) throw Error(isLatest ? 'This round is still open.' : 'Only the newest round can be reopened.');
    if (['trade', 'end', 'upgrade'].includes(type) && (!isLatest || r.ended)) throw Error('This round has ended.');
    if (type === 'trade') return { type, round: r.id, time, id: (r.trades.at(-1)?.id || 0) + 1, moves: movesFor(command.offers, inventory(r)) };
    if (type === 'undo') {
      if (command.kind === 'upgrade') {
        const u = (r.upgrades || []).find((x) => x.id === command.id);
        if (!u) throw Error('That upgrade is not in this round.');
        if (u.voided) throw Error('That upgrade was already reverted.');
        const later = state.rounds.some((x) => (x.upgrades || []).some((y) => !y.voided && y.c === u.c && y.engine === u.engine && String(y.time) > String(u.time)));
        if (later) throw Error('Revert the later ' + upgrades.engines[u.engine].label + ' upgrade first.');
        const trial = structuredClone(r);
        trial.upgrades.find((x) => x.id === command.id).voided = time;
        if (!validRound(trial)) throw Error('Reverting it would leave a later trade or upgrade short. Revert later entries first.');
        return { type, round: r.id, time, kind: 'upgrade', id: u.id };
      }
      const t = r.trades.find((x) => x.id === command.id);
      if (!t) throw Error('That trade is not in this round.');
      if (t.voided) throw Error('That trade was already reverted.');
      const trial = structuredClone(r);
      trial.trades.find((x) => x.id === command.id).voided = time;
      if (!validRound(trial)) throw Error('Reverting it would leave a later trade or upgrade short. Revert later entries first.');
      return { type, round: r.id, time, id: t.id };
    }
    if (type === 'adjust') {
      if (!isLatest) throw Error('Only the newest round can be adjusted.');
      const inv = inventory(r), changes = [];
      for (const ch of Array.isArray(command.changes) ? command.changes : []) {
        if (!Object.hasOwn(cards, ch?.id) || !Object.hasOwn(countries, ch?.c) || !Number.isSafeInteger(ch?.n) || ch.n < 0) throw Error('Every lot edit needs a known lot, country and non-negative count.');
        const now = inv.lots[ch.id][ch.c] || 0;
        if (ch.n !== now) changes.push({ id: ch.id, c: ch.c, n: ch.n - now });
      }
      if (!changes.length) throw Error('No lot count changed.');
      return { type, round: r.id, time, id: (r.adjustments?.at(-1)?.id || 0) + 1, changes };
    }
    if (type === 'upgrade') {
      const plan = upgradePlan(state, command.c, command.engine, inventory(r));
      return { type, round: r.id, time, id: (r.upgrades?.at(-1)?.id || 0) + 1, c: command.c, engine: command.engine, level: plan.level, costs: plan.costs, spends: plan.spends };
    }
    if (type === 'new') return { type, round: r.id, time, production: productionFor(state) };
    if (['end', 'resume'].includes(type)) return { type, round: r.id, time };
    throw Error('Unknown desk action.');
  }
  return { initial, apply, inventory, check, movesFor, decide, levelsFor, upgradeCost };
}
