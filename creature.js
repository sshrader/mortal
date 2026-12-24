'use strict';
// Keeps each listed coin's creature up to date from the chain.
const lifeLib = require('./life');
const chain = require('./chain');

// Programs that count as a trade: the launch curves, and the pools a coin moves to.
const PUMP_SWAP = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const CPMM = { mainnet: 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C', devnet: 'DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb' };
const venuesFor = (cluster) => new Set([chain.PROGRAMS[cluster], chain.PUMP, PUMP_SWAP, CPMM[cluster]]);
const EVERY_MS = 60 * 1000;

module.exports = function creature({ dataDir, cfg, rpc, loadBook }) {
  const lives = lifeLib.store(dataDir);
  const busy = new Map(), looked = new Map();

  function birth(c, mint, at = Date.now()) {
    const all = lives.load(c.cluster);
    if (!all[mint]) lives.save(c.cluster, mint, lifeLib.born(at, lifeLib.rules()));
    return lives.load(c.cluster)[mint];
  }

  async function update(c, rec) {
    const life = lives.load(c.cluster)[rec.mint] || birth(c, rec.mint, rec.at);
    if (life.diedAt) return life;
    const excluded = new Set([rec.wallet, ...(rec.creatorWallets || [])]);
    await lifeLib.catchUp((m, p) => rpc(c, m, p), life, rec.mint, venuesFor(c.cluster), excluded, Date.now());
    lives.save(c.cluster, rec.mint, life);
    return life;
  }

  // At most one look per coin per minute, and never two at once. A failed read leaves the creature as it was.
  function look(c, rec) {
    const key = c.cluster + ':' + rec.mint;
    if (busy.has(key)) return busy.get(key);
    if (Date.now() - (looked.get(key) || 0) < EVERY_MS) return Promise.resolve(lives.load(c.cluster)[rec.mint]);
    const p = update(c, rec)
      .catch((e) => { console.log('creature ' + rec.mint + ': ' + e.message); return lives.load(c.cluster)[rec.mint]; })
      .finally(() => { busy.delete(key); looked.set(key, Date.now()); });
    busy.set(key, p);
    return p;
  }

  // Looks after every creature even when nobody is on the site, one coin at a time.
  function start() {
    const round = async () => {
      try {
        const c = cfg();
        for (const rec of Object.values(loadBook(c).launched)) await look(c, rec);
      } catch (e) { console.log('creature round: ' + e.message); }
      setTimeout(round, 5 * 60 * 1000).unref();
    };
    setTimeout(round, 5000).unref();
  }

  return { lives, birth, look, start };
};
