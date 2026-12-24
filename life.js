'use strict';
// The mortal mascot. A coin's creature lives until `diesAt`. Every trade from an outside wallet pushes that time further out;
// once it passes, the creature is dead for good. Trades are replayed oldest first with their own block times, so the result
// is the same however late the server looks, and a restart cannot kill or revive anything.
//
// Limits worth knowing: this is this site's record, not something on-chain. Creator wallets do not count, but nothing can
// stop someone trading through other wallets to keep a creature alive.
const fs = require('fs');
const path = require('path');

const HOUR = 3600 * 1000;
const MIN_TRADE_SOL = 0.01;
const MAX_PER_TICK = 150; // transactions read per coin per look, to stay inside RPC limits
const MAX_PAGES = 30; // signature pages of 1000

const num = (name, fallback) => { const n = Number(process.env[name]); return n > 0 ? n : fallback; };
const rules = () => ({ startHours: num('LIFE_START_HOURS', 72), hoursPerSol: num('LIFE_HOURS_PER_SOL', 24), maxHours: num('LIFE_MAX_HOURS', 168) });

// The SOL an outside wallet traded in one transaction, or null when it does not count.
function tradeSol(tx, mint, venues, excluded) {
  if (!tx || !tx.meta || tx.meta.err) return null;
  const msg = tx.transaction.message;
  const keys = msg.accountKeys.map((k) => String(k.pubkey || k));
  const payer = keys[0];
  if (excluded.has(payer)) return null;
  // The launchpad or its pool has to actually run: a plain transfer between wallets is not a trade.
  const all = (msg.instructions || []).concat((tx.meta.innerInstructions || []).flatMap((x) => x.instructions));
  if (!all.some((ix) => venues.has(String(ix.programId)))) return null;
  const held = (list) => (list || []).filter((b) => b.mint === mint && b.owner === payer).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  if (held(tx.meta.preTokenBalances) === held(tx.meta.postTokenBalances)) return null;
  const sol = Math.abs(tx.meta.postBalances[0] - tx.meta.preBalances[0] + tx.meta.fee) / 1e9;
  return sol >= MIN_TRADE_SOL ? sol : null;
}

function born(at, r) { return { bornAt: at, diesAt: at + r.startHours * HOUR, rules: r, meals: 0, fedSol: 0, lastMealAt: 0, lastSig: '', diedAt: 0 }; }

// Applies one trade made at `at`. A trade after the time of death changes nothing.
function feed(life, at, sol) {
  if (life.diedAt || at < life.bornAt) return life;
  if (at >= life.diesAt) { life.diedAt = life.diesAt; return life; }
  life.diesAt = Math.max(life.diesAt, Math.min(life.diesAt + sol * life.rules.hoursPerSol * HOUR, at + life.rules.maxHours * HOUR));
  life.meals++; life.fedSol += sol; life.lastMealAt = at;
  return life;
}

// Reads the trades since the last look. Death is only declared once every older trade has been read.
async function catchUp(rpc, life, mint, venues, excluded, now) {
  let sigs = [], before, complete = false;
  for (let page = 0; page < MAX_PAGES && !complete; page++) {
    const opts = { limit: 1000, commitment: 'confirmed' };
    if (before) opts.before = before;
    if (life.lastSig) opts.until = life.lastSig;
    const r = await rpc('getSignaturesForAddress', [mint, opts]);
    if (!Array.isArray(r)) throw new Error('No signature list');
    sigs = sigs.concat(r);
    if (r.length < 1000) complete = true; else before = r[r.length - 1].signature;
  }
  if (!complete) return false;
  sigs.reverse();
  let read = 0;
  for (const s of sigs) {
    const at = s.blockTime ? s.blockTime * 1000 : now;
    if (!s.err) {
      if (read >= MAX_PER_TICK) return false;
      const tx = await rpc('getTransaction', [s.signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 0 }]);
      if (!tx) return false; // try this one again next time rather than skip a meal
      read++;
      const sol = tradeSol(tx, mint, venues, excluded);
      if (sol !== null) feed(life, at, sol);
    }
    life.lastSig = s.signature;
    if (life.diedAt) break;
  }
  if (!life.diedAt && now >= life.diesAt) life.diedAt = life.diesAt;
  return true;
}

function stageOf(life, now) {
  if (life.diedAt) return 'dead';
  const left = (life.diesAt - now) / HOUR, start = life.rules.startHours;
  if (left <= 0) return 'fading'; // out of time, waiting for the last trades to be read
  if (left < start * 0.15) return 'starving';
  if (left < start * 0.5) return 'hungry';
  return left > start ? 'thriving' : 'content';
}
const view = (life, now = Date.now()) => (life ? { stage: stageOf(life, now), bornAt: life.bornAt, diesAt: life.diesAt, diedAt: life.diedAt, meals: life.meals, fedSol: Math.round(life.fedSol * 1000) / 1000, hoursPerSol: life.rules.hoursPerSol } : null);

// One file per network in the data folder. On Railway that folder must be a volume, or a redeploy loses every creature.
function store(dataDir) {
  const file = (cluster) => path.join(dataDir, 'life-' + cluster + '.json');
  const load = (cluster) => {
    let text;
    try { text = fs.readFileSync(file(cluster), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
    return JSON.parse(text); // a damaged file must not silently give every dead coin a new life
  };
  const save = (cluster, mint, life) => {
    const all = load(cluster); all[mint] = life;
    fs.writeFileSync(file(cluster) + '.tmp', JSON.stringify(all)); fs.renameSync(file(cluster) + '.tmp', file(cluster));
  };
  return { load, save };
}

module.exports = { rules, born, feed, catchUp, tradeSol, stageOf, view, store, HOUR };
