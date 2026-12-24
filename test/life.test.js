'use strict';
const assert = require('assert');
const L = require('../life');

const H = L.HOUR, rules = { startHours: 72, hoursPerSol: 24, maxHours: 168 };
const test = async (name, fn) => { await fn(); console.log('PASS ' + name); };
const VENUE = 'Venue111', MINT = 'Mint111';
const venues = new Set([VENUE]);
// A trade by `payer` that spends `sol` and receives tokens.
const tx = (payer, sol, { program = VENUE, tokens = '100' } = {}) => ({
  transaction: { message: { accountKeys: [{ pubkey: payer }], instructions: [{ programId: program }] } },
  meta: { err: null, fee: 5000, preBalances: [10e9], postBalances: [10e9 - sol * 1e9 - 5000], preTokenBalances: [], postTokenBalances: [{ mint: MINT, owner: payer, uiTokenAmount: { amount: tokens } }], innerInstructions: [] },
});
const fakeRpc = (list) => async (method, params) => {
  if (method === 'getSignaturesForAddress') {
    const until = params[1].until, newest = [...list].reverse(), stop = newest.findIndex((x) => x.sig === until);
    return (stop < 0 ? newest : newest.slice(0, stop)).map((x) => ({ signature: x.sig, blockTime: x.at / 1000, err: null }));
  }
  return list.find((x) => x.sig === params[0]).tx;
};

(async () => {
  await test('a trade buys time, up to the limit', () => {
    const life = L.born(0, rules);
    L.feed(life, H, 1); assert.strictEqual(life.diesAt, 96 * H);
    L.feed(life, 2 * H, 1000); assert.strictEqual(life.diesAt, 170 * H);
  });
  await test('death is permanent', () => {
    const life = L.born(0, rules);
    L.feed(life, 80 * H, 5); assert.strictEqual(life.diedAt, 72 * H); assert.strictEqual(life.meals, 0);
    L.feed(life, 81 * H, 5); assert.strictEqual(life.diedAt, 72 * H);
  });
  await test('creator wallets, plain transfers and dust do not feed', () => {
    const none = new Set(['dev']);
    assert.strictEqual(L.tradeSol(tx('dev', 1), MINT, venues, none), null);
    assert.strictEqual(L.tradeSol(tx('a', 1, { program: 'System' }), MINT, venues, none), null);
    assert.strictEqual(L.tradeSol(tx('a', 0.001), MINT, venues, none), null);
    assert.strictEqual(L.tradeSol(tx('a', 1), MINT, venues, none), 1);
  });
  await test('a late look replays old trades at their own times', async () => {
    const list = [{ sig: '1', at: 10 * H, tx: tx('a', 1) }, { sig: '2', at: 90 * H, tx: tx('b', 1) }];
    const life = L.born(0, rules);
    assert.strictEqual(await L.catchUp(fakeRpc(list), life, MINT, venues, new Set(), 500 * H), true);
    assert.strictEqual(life.meals, 2); assert.strictEqual(life.diedAt, 120 * H);
  });
  await test('nothing is declared dead while a trade cannot be read', async () => {
    const life = L.born(0, rules);
    assert.strictEqual(await L.catchUp(fakeRpc([{ sig: '1', at: 10 * H, tx: null }]), life, MINT, venues, new Set(), 500 * H), false);
    assert.strictEqual(life.diedAt, 0); assert.strictEqual(life.lastSig, '');
    assert.strictEqual(L.stageOf(life, 500 * H), 'fading');
  });
  console.log('All life tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
