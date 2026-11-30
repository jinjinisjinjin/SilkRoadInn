import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const source = readFileSync(resolve(root, 'app.js'), 'utf8');
const copy = value => JSON.parse(JSON.stringify(value));
let today = '2026-11-30', opened = true;
const trace = [];
const state = {};
const rewards = Array.from({ length: 7 }, (_, index) => ({
  items: [{ itemId: `food_${index}`, quantity: index + 1 }, ...(index === 6 ? [{ packId: 'daily', quantity: 1 }] : [])],
  coins: index * 2, label: `reward ${index}`,
}));
const context = createContext({
  state, WEEKLY_CHECKIN_REWARDS: rewards,
  byId: new Map(rewards.map((_, index) => [`food_${index}`, { type: 'food' }])),
  currentLocalDayKey: () => today,
  weeklyRewardForDay: index => rewards[index],
  captureWeeklyCheckinParcel: index => opened ? { index } : null,
  grantGiftPack: (id, quantity) => state.giftPacks.push({ id, quantity }),
  saveState: () => { context.saved = copy(state); trace.push('save'); },
  playSfx() {}, render() { trace.push('render'); }, renderWeeklyCheckin() {}, toast() {},
  playWeeklyCheckinOpening(details) {
    assert.equal(context.saved.weeklyCheckinClaimedDays, details.index + 1);
    assert.ok(context.saved.weeklyCheckinRewardReceipts[`${state.weeklyCheckinRound}:${details.index}`]);
    assert.deepEqual(context.saved.rewardItems, copy(state.rewardItems));
    trace.push('opening');
  },
});
for (const name of ['syncWeeklyCheckinRound', 'canClaimWeeklyCheckin', 'grantRewardItem', 'claimWeeklyCheckin']) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  runInContext(source.slice(start, source.indexOf('\n}', start) + 2), context);
}

for (let index = 0; index < 7; index++) {
  Object.assign(state, { weeklyCheckinClaimedDays: index, weeklyCheckinLastClaimDay: '', weeklyCheckinRound: 1,
    weeklyCheckinRewardReceipts: { '0:6': { label: 'old receipt' } }, rewardItems: [], giftPacks: [], coins: 17, coinsEarned: 19,
    board: Array(63).fill('occupied'), bag: Array(8).fill('occupied') });
  trace.length = 0;
  context.claimWeeklyCheckin();
  assert.equal(state.weeklyCheckinClaimedDays, index + 1);
  assert.equal(state.weeklyCheckinLastClaimDay, today);
  assert.deepEqual(copy(state.rewardItems), [{ itemId: `food_${index}`, quantity: index + 1 }]);
  assert.equal(state.coins, 17 + index * 2);
  assert.equal(state.coinsEarned, 19 + index * 2);
  assert.deepEqual(copy(state.weeklyCheckinRewardReceipts['0:6']), { label: 'old receipt' });
  assert.deepEqual(state.board, Array(63).fill('occupied'), 'Full board is not consumed by check-in');
  assert.deepEqual(state.bag, Array(8).fill('occupied'), 'Full storage keeps rewards in the reward bag');
  assert.ok(trace.indexOf('save') < trace.indexOf('render'));
  assert.ok(trace.indexOf('save') < trace.indexOf('opening'));
  const claimed = copy(state);
  context.claimWeeklyCheckin();
  assert.deepEqual(copy(state), claimed, 'A second rapid claim cannot pay twice');
}

// Closed or interrupted presentation cannot undo a committed receipt.
opened = false;
Object.assign(state, { weeklyCheckinClaimedDays: 0, weeklyCheckinLastClaimDay: '', weeklyCheckinRound: 2, rewardItems: [], giftPacks: [] });
context.claimWeeklyCheckin();
const stored = copy(context.saved);
Object.assign(state, stored);
context.claimWeeklyCheckin();
assert.deepEqual(copy(state), stored, 'Restore after skipping the animation remains claimed');

state.weeklyCheckinClaimedDays = 7;
state.weeklyCheckinLastClaimDay = today;
const oldReceipts = copy(state.weeklyCheckinRewardReceipts);
today = '2026-12-01';
context.syncWeeklyCheckinRound();
assert.equal(state.weeklyCheckinClaimedDays, 0);
assert.equal(state.weeklyCheckinRound, 3);
assert.deepEqual(copy(state.weeklyCheckinRewardReceipts), oldReceipts, 'Next round preserves receipt history');
console.log('Weekly check-in: all seven payouts, quantities, coins, full-board fallback, save-before-animation, repeated claims, restore and next-round receipt history passed.');
