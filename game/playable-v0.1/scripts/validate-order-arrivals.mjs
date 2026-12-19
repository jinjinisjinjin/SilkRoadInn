import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const source = readFileSync(resolve(root, 'app.js'), 'utf8');
const read = name => JSON.parse(readFileSync(resolve(root, `data/${name}.json`), 'utf8'));
const orders = read('orders'), generators = read('generators'), progression = read('progression');
let randomCalls = 0;
const math = Object.create(Math);
math.random = () => { randomCalls++; return .99; };
const c = createContext({ Math: math, byId: new Map(), isBoardCellLocked: () => false,
  CARAVAN_RENOWN_QA_MODE: false, LV4_MARKET_ORDERS_QA_MODE: false, GENERATOR_ORDER_QA_MODE: false,
  milestoneInnLevel: milestone => Number(milestone.innLevel) || 1,
  state: { ordersConfig: orders, economyConfig: read('economy'), generatorConfig: generators,
    progressionConfig: progression, generatorMaterialConfig: {}, board: ['gen_mill_05', 'gen_dairy_05', 'gen_spice_01'],
    bag: [], innLevel: 4, unlockedGeneratorCategories: ['mill', 'dairy', 'spice'],
    unlockedFoodLevels: { hubing: 5, dairy: 3, spice: 2 },
    completedOrders: 169, completedOrderIds: [], visibleOrders: [], recentOrderIds: [],
    unlockedCodex: new Set(), generatorLineOrderCounts: { mill: 100, dairy: 30, spice: 2 },
    renovationChoices: Object.fromEntries(progression.milestones.slice(0, 5).map(m => [m.id, 'completed'])),
  },
});
for (const name of ['repairPartCosts', 'normalizeRepairPartIndex', 'normalizeRepairCompletedParts',
  'firstIncompleteRepairPart', 'canEnterRepairPage', 'nextRepairMilestone', 'milestoneView', 'rewardText',
  'getMilestoneChecks', 'progressCheck', 'nextStepText', 'getStoryViews', 'storyLockText', 'isConditionMet',
  'generatorItemId', 'buildConfiguredGeneratorItems', 'migrateLegacyGeneratorId', 'isGeneratorPiece',
  'highestOwnedGeneratorLevel', 'orderUnlockConditionMet', 'orderDemandLinesUnlocked', 'orderProgressConditionsMet',
  'dairyIntroductionAllows', 'isOrderEligible', 'orderItemCoinValue', 'calculatedOrderCoinReward', 'orderPricingBand',
  'orderMatchesBand', 'rollVisibleOrderTarget', 'missingVisibleOrderBandId', 'repairConditions', 'nextStoryOrderId', 'normalizeOrderArrivalSupport', 'observeOrderArrivalOwnership', 'missingFoodUnits', 'canSupplyDairy', 'boardProductionCapacity', 'boardOrderStamina', 'dairyCooldownOrder', 'createOrderArrivalSupportEvent', 'effectiveBoardItemCount', 'syncStoryOrderAvailability', 'syncVisibleOrders',
  'getOrder', 'orderRecipeKey', 'progressedOrderCandidates', 'pickOrder', 'emptyCellCount', 'countItem', 'canCompleteOrder',
  'staminaRecoveryIntervalMs', 'availableProductionMultipliers', 'productionOutputLevel', 'boardGeneratorStateKey',
  'neighborEmptyIndices', 'blockedDairyMove', 'foodItemsForLine', 'mergeDemandReservations',
  'generatorProgressRewardId', 'generatorUpgradeStatus', 'masteryDiscovery', 'masteryMergePair', 'masteryHintRecord']) {
  const start = source.indexOf(`function ${name}(`), end = source.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, name);
  runInContext(source.slice(start, end + 2), c);
}
c.byId = new Map([...read('items').items, ...c.buildConfiguredGeneratorItems(generators)].map(i => [i.id, i]));
runInContext(readFileSync(resolve(root, 'progression-help.js'), 'utf8'), c);
const ids = () => Array.from(c.state.visibleOrders);
const waiting = ['order_exp_goal_001', 'order_007_persian_attendant_congchi',
  'order_exp_quick_007', 'order_019_sogdian_huma_laojiang'];
c.state.completedOrderIds = progression.milestones.slice(0, 6).flatMap(m => m.conditions.completedOrderIds ?? []);
c.state.visibleOrders = [...waiting];
for (const id of waiting) assert.equal(c.isOrderEligible(c.getOrder(id), { ignoreVisible: true, preserveExisting: true }), true, id);

// Reloading a sparse, valid queue must neither draw an arrival nor consume RNG.
for (let i = 0; i < 20; i++) c.syncVisibleOrders({ allowArrivals: false });
assert.deepEqual(ids(), waiting, 'Repeated load must retain the saved waiting queue exactly');
assert.equal(randomCalls, 0, 'Restoring a valid queue must not reroll arrivals');
c.state.ordersConfig = { ...orders, arrivalPolicy: { ...orders.arrivalPolicy, preserveWaitingGuests: false } };
c.syncVisibleOrders({ allowArrivals: false });
assert.deepEqual(ids(), waiting, 'Load restores saved guests even if gameplay replacement policy differs');
c.state.ordersConfig = orders;

// A delivery still opens arrivals and keeps the other waiting guests.
c.state.visibleOrders = waiting.slice(1);
c.syncVisibleOrders();
assert.ok(ids().length > 3, 'A gameplay event still refills');
assert.ok(waiting.slice(1).every(id => ids().includes(id)), 'Undelivered guests stay');
assert.ok(ids().every(id => c.isOrderEligible(c.getOrder(id), { ignoreVisible: true, preserveExisting: true })));
assert.equal(new Set(ids()).size, ids().length, 'No duplicate customers');

// Empty or invalid old saves recover once, then remain stable across reloads.
for (const broken of [[], ['missing-order-id']]) {
  c.state.visibleOrders = broken;
  c.syncVisibleOrders({ allowArrivals: false });
  assert.ok(ids().length > 0, 'Recover a playable queue');
  const repaired = ids(), calls = randomCalls;
  c.syncVisibleOrders({ allowArrivals: false });
  assert.deepEqual(ids(), repaired);
  assert.equal(randomCalls, calls);
}

// Restore may expose a missing, now-reachable main prerequisite, not random guests.
c.state.visibleOrders = waiting.slice(0, 1);
c.state.completedOrderIds = c.state.completedOrderIds.filter(id => id !== 'order_story_rain_rumi');
const beforeMainCalls = randomCalls;
c.syncVisibleOrders({ allowArrivals: false });
assert.deepEqual(ids(), ['order_story_rain_rumi', waiting[0]]);
assert.equal(randomCalls, beforeMainCalls);
c.syncVisibleOrders({ allowArrivals: false });
assert.equal(ids().filter(id => id === 'order_story_rain_rumi').length, 1);

// A newly introduced category remains eligible for the normal post-delivery arrival path.
c.state.completedOrderIds.push('order_story_rain_rumi');
c.state.visibleOrders = [...waiting];
c.state.ordersConfig = { ...orders, orders: orders.orders.filter(order => waiting.includes(order.id) || order.id === 'order_033_hubing_spice') };
c.syncVisibleOrders();
assert.ok(ids().includes('order_033_hubing_spice'), 'New spice introductory demand can still arrive after gameplay');

// New games get their initial batch; persisted games choose restoration.
assert.match(source, /syncVisibleOrders\(\{ allowArrivals: !saved \}\)/);
assert.match(source, /state\.visibleOrders = state\.visibleOrders\.filter\([\s\S]*?syncVisibleOrders\(\);/);
console.log('Order arrivals: stable reloads, no load RNG, delivery refill, preserved guests, empty/invalid saves, missing main, and new spice category passed.');

// Isolate the support event from random arrivals; retain real food eligibility.
const base = structuredClone(c.state);
base.ordersConfig = orders;
const actualPick = c.pickOrder;
c.rollVisibleOrderTarget = () => 2;
c.pickOrder = () => null;
const restore = () => {
  c.state = structuredClone(base);
  c.state.unlockedCodex = new Set(base.unlockedCodex);
  c.state.board = ['gen_mill_05', 'gen_dairy_05', 'gen_spice_01'];
  c.state.bag = [];
  c.state.visibleOrders = [...waiting];
  c.state.completedOrders = 200;
  c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(null, 200);
  c.observeOrderArrivalOwnership();
};
const deliver = id => {
  c.state.visibleOrders = c.state.visibleOrders.filter(x => x !== id);
  c.state.completedOrders++;
  c.syncVisibleOrders();
};
restore();
const untouched = JSON.stringify([c.state.board,c.state.coins,c.state.gems,c.state.stamina]);
const initialCalls = randomCalls;
for (let i=0;i<10;i++) c.syncVisibleOrders({allowArrivals:false});
assert.equal(c.state.orderArrivalSupport.shortDrought,0);
assert.equal(randomCalls,initialCalls);
deliver(waiting[2]);
assert.deepEqual(ids(),[waiting[0],waiting[1],waiting[3]],'First delivery alone does not force a refill');
assert.equal(c.state.orderArrivalSupport.shortDrought,1);
// A real serialization/load round trip retains the first missing short target.
c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(JSON.parse(JSON.stringify(c.state.orderArrivalSupport)),201);
c.syncVisibleOrders({allowArrivals:false});
assert.equal(c.state.orderArrivalSupport.shortDrought,1);
deliver(waiting[3]);
const shortId = ids().find(id=>!waiting.includes(id));
assert.ok(shortId,'Second delivery offers a short target even without a normal arrival slot');
const cost = order => order.demand.reduce((n,d)=>n+d.quantity*2**(c.byId.get(d.itemId).level-1),0);
assert.ok(cost(c.getOrder(shortId))>=2&&cost(c.getOrder(shortId))<=4);
assert.ok(c.getOrder(shortId).demand.every(d=>c.byId.get(d.itemId).line!=='dairy'));
assert.equal(c.state.orderArrivalSupport.lastProtectedOrder,202);
assert.equal(JSON.stringify([c.state.board,c.state.coins,c.state.gems,c.state.stamina]),untouched);
// No further protection until four more delivery events, even if the queue dries up.
for(let count=203;count<=206;count++) {
  c.state.visibleOrders=[waiting[0],waiting[1],waiting[2]];
  deliver(waiting[2]);
  assert.equal(ids().length,count===206?3:2,`Cooldown at delivery ${count}`);
}
assert.equal(c.state.orderArrivalSupport.lastProtectedOrder,206);
const savedGuests=ids(),savedCounter=JSON.stringify(c.state.orderArrivalSupport),savedCalls=randomCalls;
for(let i=0;i<10;i++){c.observeOrderArrivalOwnership();c.syncVisibleOrders({allowArrivals:false});}
assert.deepEqual(ids(),savedGuests);assert.equal(JSON.stringify(c.state.orderArrivalSupport),savedCounter);assert.equal(randomCalls,savedCalls);

// Ready stock and correctly mergeable milk are short targets; higher milk cannot be split.
for(const [stock,expectSupport] of [
  [['hubing_05_youhubing','hubing_05_youhubing','hubing_05_youhubing'],false],
  [[],true],
]) {
  restore();
  // Use the actual long recipe's item ID, independent of naming conventions.
  if(stock.length)for(const d of c.getOrder(waiting[0]).demand)c.state.board.push(...Array(d.quantity).fill(d.itemId));
  c.state.visibleOrders=waiting.slice(0,2);c.state.orderArrivalSupport.shortDrought=1;
  deliver('hypothetical-removed-guest');
  assert.equal(ids().length,expectSupport?3:2,'Ready expensive food suppresses unnecessary short support');
}
const milk = level => [...c.byId.values()].find(i=>i.line==='dairy'&&i.level===level).id;
const milkOrder={id:'milk-check',npcId:'milk-check',weight:1,demand:[{itemId:milk(1),quantity:1},{itemId:milk(2),quantity:1}]};
for(const [stock,expectSupport] of [ [[milk(3)],true], [[milk(1),milk(1)],true], [[milk(1),milk(1),milk(1)],false], [[milk(1),milk(2)],false] ]) {
  restore();c.state.ordersConfig={...orders,orders:[...orders.orders,milkOrder]};
  c.state.board.push(...stock);c.state.visibleOrders=[waiting[0],milkOrder.id];
  // This synthetic recipe has no unlock metadata; assess the event before queue filtering.
  c.state.orderArrivalSupport.shortDrought=1;c.state.completedOrders++;
  const event=c.createOrderArrivalSupportEvent();
  assert.equal(Boolean(event.pick({force:true})),expectSupport,`Exact dairy inventory ${stock}`);
}
restore();c.state.visibleOrders=waiting.slice(0,2);c.state.orderArrivalSupport.shortDrought=1;
for(const d of c.getOrder(waiting[0]).demand)c.state.bag.push(...Array(d.quantity).fill(d.itemId));
c.state.completedOrders++;assert.equal(c.createOrderArrivalSupportEvent().pick({force:true}),null,'Retrievable bag food is usable');
// Locked board food is excluded; unclaimed reward bag is not available inventory.
c.state.rewardBag=[...c.state.bag];c.state.board.push(...c.state.bag);c.state.bag=[];
c.isBoardCellLocked=index=>index>=3;
assert.ok(c.createOrderArrivalSupportEvent().pick({force:true}));c.isBoardCellLocked=()=>false;

// Owned new categories get a <=Lv2 guide within two deliveries, at most one per event.
restore();c.state.board.push('gen_fruit_01');c.state.unlockedGeneratorCategories.push('fruit');
c.state.generatorLineOrderCounts.fruit=0;c.observeOrderArrivalOwnership();
deliver(waiting[2]);assert.ok(!ids().some(id=>c.getOrder(id).guideGeneratorCategory==='fruit'));
c.state.orderArrivalSupport=c.normalizeOrderArrivalSupport(JSON.parse(JSON.stringify(c.state.orderArrivalSupport)),201);
c.syncVisibleOrders({allowArrivals:false});deliver(waiting[3]);
assert.equal(ids().length,3);
const guide=ids().map(c.getOrder).find(o=>o.guideGeneratorCategory==='fruit');assert.ok(guide);
assert.ok(guide.demand.every(d=>c.byId.get(d.itemId).level<=2));
assert.equal(c.state.orderArrivalSupport.acquiredAtOrders.fruit,200);
// A normal arrival slot uses introduction priority immediately, without a forced duplicate.
restore();c.state.board.push('gen_fruit_01');c.state.unlockedGeneratorCategories.push('fruit');
c.state.visibleOrders=[waiting[0]];c.syncVisibleOrders();
assert.equal(ids().length,2);assert.ok(ids().map(c.getOrder).some(o=>o.guideGeneratorCategory==='fruit'));
// No generator, no guide, including a stale acquisition record after generator removal.
restore();c.state.orderArrivalSupport.acquiredAtOrders.fruit=0;c.state.orderArrivalSupport.shortDrought=1;
c.state.completedOrders++;c.syncVisibleOrders();assert.ok(!ids().map(c.getOrder).some(o=>o.guideGeneratorCategory==='fruit'));
// A full legal queue must not be displaced or exceed its capacity.
restore();c.state.visibleOrders=[];
c.state.visibleOrders=orders.orders.filter(o=>c.isOrderEligible(o)).slice(0,7).map(o=>o.id);
const full=ids();assert.equal(full.length,7);c.state.orderArrivalSupport.shortDrought=2;c.state.completedOrders+=2;c.syncVisibleOrders();
assert.deepEqual(ids(),full);
// Legacy or damaged counters migrate at the current order count, not at day zero.
const legacy=c.normalizeOrderArrivalSupport(undefined,250);
assert.equal(legacy.lastCompletedOrders,250);assert.equal(legacy.shortDrought,0);assert.equal(legacy.lastProtectedOrder,null);
const corrupt=c.normalizeOrderArrivalSupport({schemaVersion:1,lastCompletedOrders:999,shortDrought:-1,lastProtectedOrder:'2',acquiredAtOrders:{fruit:999,meat:2,unknown:1}},250);
assert.equal(corrupt.lastCompletedOrders,250);assert.equal(corrupt.shortDrought,0);assert.equal(corrupt.lastProtectedOrder,null);
assert.equal(JSON.stringify(corrupt.acquiredAtOrders),'{"meat":2}');
assert.match(source,/orderArrivalSupport: normalizeOrderArrivalSupport\(data.orderArrivalSupport, data.completedOrders\)/);
assert.match(source,/orderArrivalSupport: state.orderArrivalSupport/);
c.pickOrder=actualPick;
console.log('Bounded support: saved counters, legacy migration, second-delivery fallback, four-delivery cooldown, exact milk levels, usable bag/locked stock, new-category priority, eligibility and full queue passed.');

// A story meal bypasses discovery and introductory lesson counts, never the generator.
restore();
c.state.renovationChoices=Object.fromEntries(progression.milestones.slice(0,21).map(m=>[m.id,'completed']));
c.state.completedOrderIds=progression.milestones.slice(0,21).flatMap(m=>m.conditions.completedOrderIds??[]);
c.state.innLevel=10;c.state.unlockedFoodLevels.hubing=3;
c.state.generatorLineOrderCounts.dairy=0;
const story=c.getOrder('order_024_lantern_continuation');
assert.equal(c.nextStoryOrderId(),story.id);
assert.equal(c.orderDemandLinesUnlocked(story),true,'The banquet is visible before oil bread discovery');
assert.equal(c.orderDemandLinesUnlocked({...story,id:'ordinary-oil-bread'}),false,'Ordinary discovery gate remains');
c.state.board=c.state.board.filter(id=>!id.startsWith('gen_mill_'));
assert.equal(c.orderDemandLinesUnlocked(story),false,'No inaccessible producer');
c.state.board.push('gen_mill_01');assert.equal(c.orderDemandLinesUnlocked(story),false,'Producer level remains required');
assert.match(c.orderGateDescription(story), /磨坊升到 2 级/);
c.state.board[c.state.board.length-1]='gen_mill_05';
c.state.visibleOrders=[]; c.syncVisibleOrders({allowArrivals:false});assert.equal(ids()[0],story.id);
assert.match(c.orderGateDescription(story),/油胡饼.*乳糜/);
c.state.completedOrderIds.push(story.id);
c.syncVisibleOrders({allowArrivals:false});assert.ok(!ids().includes(story.id));

// Every existing guest waits for missing milk: rescue without an extra delivery or refresh farming.
restore();
const milkGuests=orders.orders.filter(order=>c.isOrderEligible(order)&&order.demand.some(d=>c.byId.get(d.itemId).line==='dairy')).slice(0,3).map(o=>o.id);
assert.equal(milkGuests.length,3);
c.state.visibleOrders=milkGuests;c.state.orderArrivalSupport.lastProtectedOrder=c.state.completedOrders;
const rescueCalls=randomCalls;
c.syncVisibleOrders({allowArrivals:false});
const rescued=ids();assert.equal(rescued.length,4);assert.ok(milkGuests.every(id=>rescued.includes(id)));
const rescuedOrder=c.getOrder(rescued.find(id=>!milkGuests.includes(id)));
assert.ok(rescuedOrder.demand.every(d=>c.byId.get(d.itemId).line!=='dairy'));
assert.ok(cost(rescuedOrder)>=2&&cost(rescuedOrder)<=4);
for(let i=0;i<10;i++)c.syncVisibleOrders({allowArrivals:false});
assert.deepEqual(ids(),rescued);assert.equal(randomCalls,rescueCalls,'Reload adds no random guests');
restore();c.state.visibleOrders=milkGuests;
for(const d of c.getOrder(milkGuests[0]).demand) if(c.byId.get(d.itemId).line==='dairy') c.state.bag.push(...Array(d.quantity).fill(d.itemId));
c.syncVisibleOrders({allowArrivals:false});assert.deepEqual(ids(),milkGuests,'Usable warehouse milk suppresses rescue');
// The exceptional all-milk recovery preserves even a full queue. One extra
// manual order is allowed; repeated loads cannot keep growing the queue.
restore();
const fullMilkQueue=orders.orders.filter(order=>c.isOrderEligible(order)
  &&order.demand.some(d=>c.byId.get(d.itemId).line==='dairy')).slice(0,7).map(o=>o.id);
assert.equal(fullMilkQueue.length,7);
c.state.visibleOrders=fullMilkQueue;
c.syncVisibleOrders({allowArrivals:false});
const fullMilkRescued=ids();assert.equal(fullMilkRescued.length,8);
assert.ok(fullMilkQueue.every(id=>fullMilkRescued.includes(id)));
for(let i=0;i<10;i++)c.syncVisibleOrders({allowArrivals:false});
assert.deepEqual(ids(),fullMilkRescued,'Only one exceptional manual slot');
console.log('Integration: current repair discovery exception with producer gates, deterministic milk rescue, preserved guests and no refresh farming passed.');

// Start with the two known foods and a full enough queue that a normal
// arrival roll of two would not bring in anybody else.
const firstTaste = c.getOrder('order_003_sogdian_humabing');
const bundle = c.getOrder('order_exp_regular_001');
const pair = c.getOrder('order_004_changan_lubing');
const samePair = c.getOrder('order_ch1_variant_03_mill_lubing_pair');
const mixed = c.getOrder('order_ch1_variant_02_mill_mixed_dough');
const doughPair = c.getOrder('order_ch1_guide_mill_dough_pair');
const fourth = generators.duplicateRewardMilestones.find(m => m.targetLevel === 2).lineOrders;
assert.equal(firstTaste.discoveryAfterLineOrders, fourth);
assert.deepEqual(firstTaste.demand, [{itemId: 'hubing_03_humabing', quantity: 1}]);
assert.equal(firstTaste.oneTime, true);
restore();
Object.assign(c.state, {
  board: ['gen_mill_01'], bag: [], innLevel: 1, unlockedGeneratorCategories: ['mill'],
  unlockedFoodLevels: {hubing: 2}, generatorLineOrderCounts: {mill: fourth - 1},
  renovationChoices: {}, visibleOrders: [pair.id, mixed.id, doughPair.id],
  completedOrders: fourth - 1, completedOrderIds: ['order_001_guard_lubing'],
  recentOrderIds: [], orderArrivalSupport: c.normalizeOrderArrivalSupport(null, fourth - 1),
});
assert.equal(c.isOrderEligible(firstTaste), false, 'No early discovery order');
c.state.generatorLineOrderCounts.mill++;
c.state.board = [];
assert.equal(c.isOrderEligible(firstTaste), false, 'Still requires the mill');
c.state.board = ['gen_mill_01'];
c.state.unlockedFoodLevels.hubing = 1;
assert.equal(c.isOrderEligible(firstTaste), false, 'Cannot skip a food level');
c.state.unlockedFoodLevels.hubing = 2;
assert.ok(c.isOrderEligible(firstTaste));
assert.equal(c.isOrderEligible(bundle), false, 'The full Lv3 pool stays locked');
assert.equal(c.isOrderEligible(c.getOrder('order_013_temple_donor_humabing')), false);
deliver(doughPair.id);
assert.deepEqual(ids(), [firstTaste.id, pair.id, mixed.id], 'The new dish is on-screen, with both waiting guests retained');
const callsBeforeReload = randomCalls;
c.syncVisibleOrders({allowArrivals: false});
assert.deepEqual(ids(), [firstTaste.id, pair.id, mixed.id]);
assert.equal(randomCalls, callsBeforeReload);
assert.equal(c.state.unlockedFoodLevels.hubing, 2, 'Seeing the order does not discover the dish');
const afterIntroduction = structuredClone(c.state);
c.state.visibleOrders = [pair.id, mixed.id];
c.syncVisibleOrders({allowArrivals: false});
assert.deepEqual(ids(), [pair.id, mixed.id], 'Old saves wait for a delivery instead of spawning a guest on reload');
c.state.completedOrderIds = [];
c.state.visibleOrders.push(doughPair.id);
deliver(doughPair.id);
assert.deepEqual(ids(), ['order_001_guard_lubing', firstTaste.id, pair.id, mixed.id], 'Keep the main request in front');
c.state = afterIntroduction;
c.state.unlockedFoodLevels.hubing = 3;
c.state.completedOrderIds.push(firstTaste.id);
deliver(firstTaste.id);
assert.ok(!c.isOrderEligible(firstTaste), 'The single-serving introduction cannot repeat');
assert.ok(c.isOrderEligible(bundle));

// Recent servings take priority over filling a missing price band.
c.state.recentOrderIds = [bundle.id];
assert.equal(c.pickOrder('regular'), null, 'Do not repeat the only regular dish');
assert.ok(c.pickOrder(), 'A different recipe can fill this slot');
assert.equal(c.progressedOrderCandidates([samePair, doughPair]).map(o => o.id).join(), doughPair.id,
  'Two different guests asking for the same quantity still share a recipe');
c.state.visibleOrders = [];
c.state.recentOrderIds = [pair.id];
assert.equal(c.progressedOrderCandidates([samePair, mixed]).map(o => o.id).join(), mixed.id);
c.state.recentOrderIds = [mixed.id];
assert.equal(c.progressedOrderCandidates([{...mixed, demand: [...mixed.demand].reverse()}, pair])[0], pair,
  'Changing the tray order must not defeat recipe rotation');
assert.equal(c.progressedOrderCandidates([mixed])[0], mixed, 'Keep a playable fallback for tiny pools');
c.state.unlockedGeneratorCategories.push('dairy');
assert.equal(c.progressedOrderCandidates([mixed, pair]).length, 2, 'Later lines keep normal rotation');
console.log('Opening: single-serving discovery, production safety, stable reload, recipe rotation and small-pool fallback passed.');

const oil = c.getOrder('order_014_musician_youhubing');
assert.equal(oil.discoveryAfterLineOrders, 12);
assert.deepEqual(oil.demand, [{itemId: 'hubing_04_youhubing', quantity: 1}]);
assert.equal(oil.reward.coins, 33);
restore();
Object.assign(c.state, {
  board: ['gen_mill_03'], bag: [], innLevel: 1, unlockedGeneratorCategories: ['mill'],
  unlockedFoodLevels: {hubing: 3}, generatorLineOrderCounts: {mill: 11},
  renovationChoices: {}, visibleOrders: [pair.id, mixed.id, doughPair.id],
  completedOrders: 11, completedOrderIds: ['order_001_guard_lubing', firstTaste.id],
  recentOrderIds: [], orderArrivalSupport: c.normalizeOrderArrivalSupport(null, 11),
});
assert.equal(c.isOrderEligible(oil), false);
c.state.generatorLineOrderCounts.mill++;
c.state.board = ['gen_mill_01'];
assert.equal(c.isOrderEligible(oil), false, 'The first mill cannot invite the oil guest');
c.state.board = ['gen_mill_03'];
c.state.unlockedFoodLevels.hubing = 2;
assert.equal(c.isOrderEligible(oil), false, 'No jump directly from Lv2 to Lv4');
c.state.unlockedFoodLevels.hubing = 3;
assert.ok(c.isOrderEligible(oil));
assert.equal(c.isOrderEligible(c.getOrder('order_exp_goal_001')), false, 'No triple serving before discovery');
deliver(doughPair.id);
assert.deepEqual(ids(), [oil.id, pair.id, mixed.id]);
c.syncVisibleOrders({allowArrivals: false});
assert.deepEqual(ids(), [oil.id, pair.id, mixed.id]);
assert.equal(c.state.unlockedFoodLevels.hubing, 3);
c.state.completedOrderIds.push(oil.id);
c.state.visibleOrders = [pair.id, mixed.id];
c.state.unlockedFoodLevels.hubing = 4;
assert.ok(c.isOrderEligible(oil), 'The regular recipe can recur after actual discovery');

// Exercise the real selector, the ordinary refill and the saved-guest path together.
const lessons = orders.orders.filter(o => o.id.startsWith('order_ch1_guide_dairy_'));
const [milkFirst, porridgeFirst, milkLast, porridgeLast] = lessons.map(o => o.id);
assert.equal(lessons.length, 4);
c.ownsGeneratorCategory = category => c.state.unlockedGeneratorCategories.includes(category);
Object.assign(c.state, {
  board: ['gen_mill_03', 'gen_dairy_01', 'dairy_02_rumi'],
  innLevel: 2, unlockedGeneratorCategories: ['mill', 'dairy'],
  unlockedFoodLevels: {hubing: 4, dairy: 2}, generatorLineOrderCounts: {mill: 21, dairy: 2},
  completedOrders: 23, orderArrivalSupport: c.normalizeOrderArrivalSupport(null, 23),
  visibleOrders: [pair.id, mixed.id],
});
c.state.completedOrderIds.push(milkFirst, porridgeFirst);
assert.ok(lessons.every(o => !c.isOrderEligible(o)), 'No random milk lessons');
assert.equal(c.syncMilkIntroductionOrder(), true);
assert.deepEqual(ids(), [porridgeLast, pair.id, mixed.id], 'Serve available porridge before fresh milk');
assert.equal(c.syncMilkIntroductionOrder(), false, 'No duplicate');
c.state.visibleOrders = [milkLast, pair.id, mixed.id];
c.syncVisibleOrders({allowArrivals: false});
assert.ok(c.syncMilkIntroductionOrder());
assert.deepEqual(ids(), [porridgeLast, milkLast, pair.id, mixed.id], 'Keep an existing milk guest');
c.state.visibleOrders = [pair.id, mixed.id];
c.state.completedOrderIds.push(porridgeLast);
c.state.generatorLineOrderCounts.dairy++;
c.state.board[2] = 'dairy_03_laojiang';
assert.equal(c.syncMilkIntroductionOrder(), false, 'Cannot split high food');
c.state.board.push('dairy_01_milk');
c.isBoardCellLocked = index => index === 3;
assert.equal(c.syncMilkIntroductionOrder(), false, 'A covered milk tile is not stock');
c.isBoardCellLocked = () => false;
assert.equal(c.syncMilkIntroductionOrder(), true, 'Milk can arrive with real replenishment');
assert.deepEqual(ids(), [milkLast, pair.id, mixed.id]);
const monk = c.getOrder('order_005_monk_humabing');
assert.equal(c.orderGateDescription(monk), '先交奶食订单 3/4');
c.state.visibleOrders.unshift(monk.id);
assert.match(c.orderGateDescription(monk), /求法僧人/, 'Already waiting guests take precedence');
c.state.visibleOrders.shift();
c.state.generatorLineOrderCounts.dairy = 4;
assert.match(c.orderGateDescription(monk), /求法僧人.*胡麻饼.*乳糜/, 'Show the actual main request once available');
console.log('Oil discovery, regular repeats, supply-aware milk lessons and legacy guest retention passed.');

// Reaching the menu repair must not require finishing the timed milk lessons.
const kitchenDone = { tutorial_complete: 'completed', kitchen_repair: 'completed' };
function menuState(dairy, foods, guests = [pair.id]) {
  Object.assign(c.state, {
    renovationChoices: { ...kitchenDone }, storyFlags: {}, visibleOrders: guests,
    completedOrderIds: ['order_001_guard_lubing', 'order_011_dunhuang_woman_lubing'],
    board: ['gen_mill_03', 'gen_dairy_01', ...foods], bag: [],
    generatorLineOrderCounts: { mill: 25, dairy },
  });
}
for (const [count, stock] of [[0, []], [3, ['dairy_02_rumi']], [4, ['dairy_03_laojiang']]]) {
  menuState(count, stock);
  assert.equal(c.nextStoryOrderId(), null, 'No mandatory guest for the menu');
  c.syncVisibleOrders({allowArrivals:false});
  assert.deepEqual(ids(), [pair.id]);
}
for (const milkFree of [false, true]) {
  menuState(3, [], [pair.id, monk.id]);
  c.state.storyFlags['milkFree:'+monk.id] = milkFree;
  const tray = milkFree ? monk.milkFreeRecipe.demand : monk.demand;
  for (const count of [3, 4]) {
    c.state.generatorLineOrderCounts.dairy = count;
    c.state.board.push('dairy_02_rumi');
    c.syncVisibleOrders({allowArrivals:false});
    assert.deepEqual(ids(), [pair.id, monk.id]);
    assert.deepEqual(c.getOrder(monk.id).demand, tray, 'Never rewrite an existing guest');
    assert.equal(c.calculatedOrderCoinReward(c.getOrder(monk.id)), 30);
  }
}
menuState(0, ['dairy_01_milk','dairy_01_milk']);
c.state.innLevel=4;
c.state.renovationChoices=Object.fromEntries(progression.milestones.slice(0,5).map(m=>[m.id,'completed']));
const rain=c.getOrder('order_story_rain_rumi');
assert.equal(c.nextStoryOrderId(),rain.id);
assert.equal(c.isOrderEligible(rain),false,'The rain meal cannot arrive at random');
c.state.board = ['gen_mill_03'];
assert.equal(c.syncStoryOrderAvailability(), false, 'Do not request the meal without a milk producer');
assert.match(c.orderGateDescription(rain), /先开启奶房/);
c.state.board.push('gen_dairy_01', 'dairy_01_milk', 'dairy_01_milk');
assert.equal(c.canSupplyDairy(rain),true);
assert.equal(c.syncStoryOrderAvailability(),true);
assert.deepEqual(ids(),[rain.id,pair.id]);
assert.match(c.orderGateDescription(rain), /孟氏.*乳糜/);
assert.equal(c.syncMilkIntroductionOrder(),false,'Do not compete with the rain meal for the same milk');
c.state.visibleOrders=[pair.id];
c.state.activeRepairId='lv2_flower_rack';
assert.equal(c.nextStoryOrderId(),null,'Never block an existing repair after upgrade');
c.state.activeRepairId=null;
c.state.repairProgress={lv2_flower_rack:{completedParts:[0]}};
assert.equal(c.nextStoryOrderId(),null,'Keep a paid part even without activeRepairId');
delete c.state.repairProgress;
c.state.completedOrderIds.push(rain.id);
assert.equal(c.nextStoryOrderId(),null);
c.state.innLevel=2;
console.log('Free menu, legacy trays, rainy night, in-progress upgrades and the banquet passed.');

// A delivery at the second inn used to force the only goal recipe straight
// back into the queue, even if another guest could order a different tray.
const triple = c.getOrder('order_exp_goal_001');
const seated = [mixed.id, 'order_012_changan_maid_lubing', oil.id];
menuState(3, ['dairy_03_laojiang'], [...seated]);
delete c.state.renovationChoices.kitchen_repair;
Object.assign(c.state, {
  completedOrders: 30, recentOrderIds: [triple.id],
  unlockedFoodLevels: { hubing: 4, dairy: 3 },
  orderArrivalSupport: c.normalizeOrderArrivalSupport(null, 29),
});
c.state.completedOrderIds.push(firstTaste.id, oil.id, triple.id, milkFirst, porridgeFirst, porridgeLast);
assert.ok(c.isOrderEligible(triple));
assert.equal(c.pickOrder('goal').id, bundle.id, 'Keep the nearest available payout after serving three oil cakes');
c.rollVisibleOrderTarget = () => 7;
c.syncVisibleOrders();
const rotated = ids();
assert.deepEqual(rotated.slice(0, seated.length), seated);
assert.ok(rotated.includes(bundle.id) && !rotated.includes(triple.id), 'No immediate repeat on multi-guest refill');
assert.ok(!rotated.includes(pair.id) && !rotated.includes(samePair.id), 'Different guests cannot duplicate a waiting recipe');
c.syncVisibleOrders({allowArrivals: false});
assert.deepEqual(ids(), rotated);
c.state.visibleOrders = [];
c.state.recentOrderIds = [pair.id];
assert.deepEqual(c.progressedOrderCandidates([samePair, mixed]), [mixed]);
assert.deepEqual(c.progressedOrderCandidates([samePair]), [samePair], 'Limited pools can still provide a meal');
assert.ok(c.progressedOrderCandidates([{...samePair, oneTime: true}, mixed]).length === 2);
assert.equal(c.pickOrder('goal').id, triple.id, 'The oil tray is available again after another recipe');

runInContext(readFileSync(resolve(root, 'regular-customer-gifts.js'), 'utf8'), c);
const lowQueue = [milkLast, triple.id, bundle.id, pair.id];
c.state.visibleOrders = [...lowQueue];
c.state.stamina = 7;
c.state.board = ['gen_mill_04', 'gen_dairy_01', 'dairy_03_laojiang', null, null, null, null];
const presented = () => Array.from(c.orderPresentationEntries(), e => e.orderId);
assert.deepEqual(presented(), [milkLast, pair.id, triple.id, bundle.id]);
assert.deepEqual(ids(), lowQueue, 'Only the presentation changes');
c.state.board.length = 5;
assert.equal(presented()[1], pair.id, 'Two empty cells suffice for two ×2 mill outputs');
c.state.board.pop();
assert.deepEqual(presented(), lowQueue, 'One space cannot hold the pair');
c.state.board.push(null, null, null);
c.state.stamina = 11;
assert.deepEqual(presented(), lowQueue);
c.state.stamina = 3;
assert.deepEqual(presented(), lowQueue, 'Insufficient stamina');
c.state.board[3] = 'hubing_01_dough';
assert.equal(presented()[1], pair.id, 'One usable dough saves one bell');
c.isBoardCellLocked = i => i === 3;
assert.deepEqual(presented(), lowQueue, 'Covered food is not free inventory');
c.isBoardCellLocked = () => false;
c.state.board[0] = null;
assert.deepEqual(presented(), lowQueue, 'No usable mill');
c.state.board[0] = 'gen_mill_04';
c.state.board[4] = 'dairy_01_milk';
assert.deepEqual(presented(), lowQueue, 'A ready meal stays first');
c.state.board[4] = null;
c.state.pendingGeneratorProgressGifts = [{ orderId: oil.id, rewardId: 'gift', position: 0 }];
c.state.claimedGeneratorProgressRewards = [];
assert.equal(presented()[0], oil.id, 'Gift collection keeps its seat');
console.log('Second inn: recipe rotation, payout fallback, reload and low-energy visibility passed.');

// Late-game checkpoints. Presentation may change, never the saved queue.
restore();
const millQueue = ['order_exp_regular_023', 'order_lv4_central_market_feast', 'order_exp_regular_060',
  'order_013_temple_donor_humabing', 'order_ch1_variant_05_mill_huma_stock'];
Object.assign(c.state, { innLevel: 4, visibleOrders: [...millQueue], stamina: 4, board: ['gen_mill_06', null] });
assert.equal(presented()[1], millQueue[3], 'One space and four bells can produce a level-three flatbread');
assert.deepEqual(ids(), millQueue);
assert.deepEqual(Array.from(c.orderPresentationEntries(millQueue), x => x.orderId), millQueue, 'Keep seats while scrolling');
c.state.stamina = 3;
assert.deepEqual(presented(), millQueue);
const mixedQueue = ['order_exp_goal_011', 'order_exp_regular_009', 'order_exp_regular_005',
  'order_exp_quick_009', 'order_exp_regular_057', 'order_exp_regular_053'];
Object.assign(c.state, { visibleOrders: [...mixedQueue], stamina: 5,
  board: ['gen_meat_06', 'gen_spice_06', ...Array(8).fill(null)] });
assert.equal(presented()[1], mixedQueue[3], 'Combine the meat and spice costs');
assert.deepEqual(ids(), mixedQueue);
c.state.stamina--;
assert.deepEqual(presented(), mixedQueue);
c.state.stamina++;
c.isBoardCellLocked = i => i === 1;
assert.deepEqual(presented(), mixedQueue, 'A covered spice generator is unavailable');
c.isBoardCellLocked = () => false;
const drinkQueue = ['order_exp_goal_024', 'order_exp_regular_027', 'order_exp_regular_046',
  'order_ch1_regular_farmer_breakfast', 'order_017_temple_laojiang', 'order_027_drink_putaozhi_pair'];
Object.assign(c.state, { visibleOrders: [...drinkQueue], board: ['gen_drink_06', null, null] });
for (const bells of [11, 12, 13]) {
  c.state.stamina = bells;
  assert.equal(presented()[1], drinkQueue[bells <= 12 ? 5 : 1], 'Extend only the ×4 window to three taps');
  assert.deepEqual(ids(), drinkQueue);
}

// The left edge has five neighbours, not eight. A hint must not refill stock.
Object.assign(c, { BOARD_COLUMNS: 7, BOARD_ROWS: 9 });
const room = { itemId: 'gen_dairy_03', remainingOutputs: 12, cooldownEnd: 0 };
Object.assign(c.state, { board: Array(63).fill(null), generatorStates: { 'board:21': room },
  visibleOrders: ['order_exp_regular_051', 'order_017_temple_laojiang'] });
c.state.board[21] = room.itemId;
for (const i of [14, 15, 22, 28, 29]) c.state.board[i] = 'hubing_01_dough';
const snapshot = JSON.stringify(c.state);
const move = c.blockedDairyMove();
assert.equal(move.source, 21);
assert.ok(!c.state.board[move.target] && c.neighborEmptyIndices(move.target).length);
assert.equal(JSON.stringify(c.state), snapshot);
c.isBoardCellLocked = i => ![0, 1, 2, 14, 15, 21, 22, 28, 29].includes(i);
assert.ok([0, 1, 2].includes(c.blockedDairyMove().target));
c.isBoardCellLocked = i => ![0, 1, 14, 15, 21, 22, 28, 29].includes(i);
assert.equal(c.blockedDairyMove(), null, 'Do not fill a nearly full board');
c.isBoardCellLocked = () => false;
room.cooldownEnd = 100;
assert.equal(c.blockedDairyMove(), null);
room.cooldownEnd = 0;
room.remainingOutputs = 0;
assert.equal(c.blockedDairyMove(), null);
room.remainingOutputs = 12;
c.state.board[0] = 'dairy_03_laojiang';
assert.equal(c.blockedDairyMove(), null, 'Another room may already have supplied a usable serving');
c.state.board[0] = null;
c.state.board[22] = null;
assert.equal(c.blockedDairyMove(), null, 'A free adjacent space is already usable');
c.state.board[22] = 'hubing_01_dough';
c.state.visibleOrders.pop();
assert.equal(c.blockedDairyMove(), null, 'One guest is not a backlog');
console.log('Later inns: low-energy seats, combined costs and blocked dairy moves passed.');

// Walk entry checks without any optional order receipts, including each payment boundary.
restore();
Object.assign(c, { REPAIR_PART_COUNT: 9, GIFT_PACKS: {} });
Object.assign(c.state, { completedOrderIds: [], completedOrders: 0, activeRepairId: null,
  renovationChoices: {}, repairProgress: {}, visibleOrders: [], storyFlags: {} });
const requiredMeals = new Map([[1, 'order_001_guard_lubing'], [6, rain.id], [22, story.id]]);
const notes = ['story_local_help', 'story_kitchen_repair', 'story_codex_phase'];
for (const [index, milestone] of progression.milestones.entries()) {
  const meal = requiredMeals.get(index + 1);
  c.state.innLevel = milestone.innLevel;
  c.state.coins = milestone.repairParts[0].cost;
  assert.equal(c.nextStoryOrderId(), meal ?? null, milestone.id);
  assert.equal(c.canEnterRepairPage().ok, !meal, milestone.id);
  if (meal) {
    c.state.completedOrderIds.push(meal);
    c.state.completedOrders++;
    assert.equal(c.nextStoryOrderId(), null);
  }
  if (notes[index]) assert.ok(c.getStoryViews().find(note => note.id === notes[index]).unlocked, notes[index]);
  const completedParts = [];
  c.state.repairProgress[milestone.id] = { completedParts };
  for (const [part, { cost }] of milestone.repairParts.entries()) {
    c.state.coins = cost - 1;
    assert.match(c.canEnterRepairPage().reason, /还需1枚/, milestone.id);
    c.state.coins++;
    const entry = c.canEnterRepairPage();
    assert.ok(entry.ok, milestone.id);
    assert.equal(entry.milestone.id, milestone.id);
    completedParts.push(part);
  }
  c.state.renovationChoices[milestone.id] = 'completed';
}
assert.equal(c.canEnterRepairPage().milestone, null);
console.log('All 22 repair entries, 198 payment boundaries and early archive unlocks passed.');

// The temple guest can take a spare bowl, but must never require making one.
const [rule, ...manualRules] = orders.arrivalPolicy.surplus;
const [temple, monkGuest] = rule.orderIds.map(c.getOrder);
const bowl = temple.demand[0].itemId;
assert.equal(rule.itemId, bowl);
assert.equal(rule.minOnBoard, 2);
assert.equal(rule.heldOrders, 10);
assert.ok(rule.orderIds.every(id => c.getOrder(id).stockOnly && c.getOrder(id).weight === 0));
assert.deepEqual(monkGuest.demand, temple.demand);
assert.deepEqual(temple.demand, [{ itemId: 'dairy_08_fo_rumi', quantity: 1 }]);
assert.equal(temple.weight, 0);
assert.equal(c.calculatedOrderCoinReward(temple), 160);
const seats = ['order_004_changan_lubing', 'order_014_musician_youhubing'];
const prepareStock = () => {
  restore();
  Object.assign(c.state, {
    innLevel: 6, board: ['gen_mill_06', 'gen_dairy_06', bowl, bowl, null],
    unlockedFoodLevels: { hubing: 8, dairy: 8 }, unlockedGeneratorCategories: ['mill', 'dairy'],
    generatorLineOrderCounts: { mill: 80, dairy: 80 },
    renovationChoices: Object.fromEntries(progression.milestones.slice(0, 10).map(m => [m.id, 'completed'])),
    completedOrderIds: orders.orders.filter(o => o.oneTime || o.storyMeal).map(o => o.id),
    visibleOrders: [...seats], recentOrderIds: [],
  });
  c.rollVisibleOrderTarget = () => 3;
  c.observeOrderArrivalOwnership();
};
const advance = n => { c.state.completedOrders += n; c.syncVisibleOrders(); };
const held = (id = bowl) => c.state.orderArrivalSupport.surplus.items[id];
prepareStock();
assert.equal(held().since, 200, 'Old saves start observing at load');
assert.equal(c.isOrderEligible(temple), false, 'Cannot draw the recipe randomly');
advance(9);
assert.ok(!ids().includes(temple.id));
c.state.visibleOrders = [...seats];
c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(JSON.parse(JSON.stringify(c.state.orderArrivalSupport)), 209);
c.syncVisibleOrders({ allowArrivals: false });
assert.deepEqual(ids(), seats);
advance(1);
assert.deepEqual(ids(), [...seats, temple.id], 'Use one natural vacancy and keep seated guests');
assert.equal(c.canCompleteOrder(temple), true);
assert.equal(c.state.orderArrivalSupport.surplus.lastRepair, progression.milestones[10].id);
const booked = JSON.stringify(c.state.orderArrivalSupport);
for (let i = 0; i < 3; i++) {
  c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(JSON.parse(booked), 210);
  c.syncVisibleOrders({ allowArrivals: false });
  assert.deepEqual(ids(), [...seats, temple.id]);
  assert.equal(JSON.stringify(c.state.orderArrivalSupport), booked);
}
c.state.board[2] = null;
c.observeOrderArrivalOwnership();
assert.ok(ids().includes(temple.id), 'An already seated guest only needs one bowl');
c.state.board[3] = null;
c.observeOrderArrivalOwnership();
assert.deepEqual(ids(), seats, 'No demand is stranded after selling or storing the last bowl');
c.state.board[2] = c.state.board[3] = bowl;
c.observeOrderArrivalOwnership();
advance(10);
assert.ok(!ids().includes(temple.id), 'One visit per repair even after withdrawal');
c.state.renovationChoices[progression.milestones[10].id] = 'completed';
c.state.visibleOrders = [...seats];
advance(1);
assert.ok(ids().includes(temple.id));

prepareStock();
c.state.board.push(bowl);
c.observeOrderArrivalOwnership();
c.state.completedOrders += 8;
c.state.board.pop();
c.observeOrderArrivalOwnership();
assert.equal(held().since, 208, 'A reduction restarts the ten-delivery window');
c.state.bag = [bowl];
c.isBoardCellLocked = i => i === 2;
advance(10);
assert.equal(held().since, null, 'Locked and stored bowls are not ready servings');
assert.ok(!ids().includes(temple.id));
c.isBoardCellLocked = () => false;
for (const unavailable of ['producer', 'discovery', 'upgrade', 'duplicate', 'full', 'story']) {
  prepareStock();
  if (unavailable === 'producer') c.state.board[1] = 'gen_dairy_05';
  if (unavailable === 'discovery') c.state.unlockedFoodLevels.dairy = 7;
  if (unavailable === 'upgrade') c.state.completedOrderIds = c.state.completedOrderIds.filter(id => id !== 'order_mastery_dairy');
  if (unavailable === 'duplicate') c.state.visibleOrders = ['order_013_temple_donor_humabing', 'order_ch1_variant_08_dairy_lubing'];
  if (unavailable === 'full') c.rollVisibleOrderTarget = () => 2;
  if (unavailable === 'story') {
    c.state.visibleOrders.push(rain.id);
    c.state.completedOrderIds = c.state.completedOrderIds.filter(id => id !== rain.id);
    c.rollVisibleOrderTarget = () => 4;
  }
  advance(10);
  assert.ok(!ids().some(id => rule.orderIds.includes(id)), unavailable);
  assert.equal(c.state.orderArrivalSupport.surplus.lastRepair, null, unavailable);
}
prepareStock();
c.state.visibleOrders.push('order_007_persian_attendant_congchi');
c.rollVisibleOrderTarget = () => 4;
advance(10);
assert.deepEqual(ids(), [...seats, 'order_007_persian_attendant_congchi', temple.id],
  'A waiting high-level dish should not block an already made serving');
prepareStock();
c.state.visibleOrders[0] = 'order_013_temple_donor_humabing';
advance(10);
assert.deepEqual(ids(), ['order_013_temple_donor_humabing', seats[1], monkGuest.id]);
c.state.renovationChoices[progression.milestones[10].id] = 'completed';
c.state.visibleOrders.shift();
advance(10);
assert.equal(ids().filter(id => rule.orderIds.includes(id)).length, 1, 'Do not request a second bowl while one is pending');
console.log('Stock guest: spare bowls, reloads, natural vacancies, protected arrivals and withdrawal passed.');

// Upgrade the original milk-only counter without aging unrelated dishes.
const legacyStock = c.normalizeOrderArrivalSupport({ schemaVersion: 1,
  surplus: { since: 197, stock: 4, lastRepair: 'previous' } }, 208).surplus;
assert.equal(legacyStock.lastRepair, 'previous');
assert.deepEqual({ ...legacyStock.items[bowl] }, { since: 197, stock: 4 });
assert.equal(manualRules.length, 4);
for (const { itemId, orderIds, minOnBoard, heldOrders } of manualRules) {
  assert.deepEqual({ ...legacyStock.items[itemId] }, { since: null, stock: 0 });
  const dish = c.byId.get(itemId), customer = c.getOrder(orderIds[0]);
  assert.equal(dish.level, 8);
  assert.equal(minOnBoard, 1);
  assert.equal(heldOrders, 12);
  assert.equal(customer.weight, 0);
  assert.ok(customer.stockOnly);
  assert.deepEqual(customer.demand, [{ itemId, quantity: 1 }]);
  assert.equal(c.calculatedOrderCoinReward(customer), customer.reward.coins);
  prepareStock();
  const { line } = dish;
  const stockSeats = ['order_ch1_variant_01_mill_dough_bundle', seats[1]];
  c.state.visibleOrders = [...stockSeats];
  c.state.generatorLineOrderCounts[line] = 48;
  c.state.unlockedFoodLevels[line] = 8;
  c.state.unlockedGeneratorCategories.push(line);
  c.state.board = ['gen_mill_06', 'gen_dairy_06', c.generatorItemId(line, 5), itemId, null];
  c.state.orderArrivalSupport.acquiredAtOrders[line] = 0;
  c.observeOrderArrivalOwnership();
  advance(11);
  assert.ok(!ids().includes(customer.id));
  c.state.visibleOrders = [...stockSeats];
  advance(1);
  assert.ok(!ids().includes(customer.id), 'Keep the level gate');
  c.state.board[2] = c.generatorItemId(line, 6);
  c.state.visibleOrders = [...stockSeats];
  c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(c.state.orderArrivalSupport, 212);
  c.syncVisibleOrders({ allowArrivals: false });
  assert.deepEqual(ids(), stockSeats);
  assert.equal(c.isOrderEligible(customer), false, 'No random draw');
  advance(1);
  assert.deepEqual(ids(), [...stockSeats, customer.id]);
  assert.equal(c.canCompleteOrder(customer), true);
  c.state.bag.push(itemId);
  c.state.board[3] = null;
  c.observeOrderArrivalOwnership();
  assert.deepEqual(ids(), stockSeats, 'Withdrawal leaves regular guests');
  assert.equal(held(itemId).since, null);
  c.state.board[3] = itemId;
  c.state.board.push(bowl, bowl);
  c.observeOrderArrivalOwnership();
  advance(12);
  assert.ok(!ids().some(id => c.getOrder(id).stockOnly), 'Share the visit limit with milk');
  c.state.visibleOrders = [...stockSeats];
  c.state.renovationChoices[progression.milestones[10].id] = 'completed';
  c.state.orderArrivalSupport.surplus.items[itemId].since--;
  advance(1);
  assert.deepEqual(ids(), [...stockSeats, customer.id], 'The older dish gets the seat');
}
console.log('Stock guest: four manual dishes, shared cap, old milk counters, independent ages and level gates passed.');

// A visual clue cannot grant discovery, change a queue or consume a roll.
for (const { id, foodLineId: line, masteryOrderId } of generators.categories) {
  prepareStock();
  const item = c.byId.get(c.generatorItemId(id, 5));
  const mastery = c.getOrder(masteryOrderId);
  const rewardId = c.generatorProgressRewardId(id, 6);
  Object.assign(c.state, {
    items: read('items').items, board: [item.id, null], visibleOrders: [],
    unlockedGeneratorCategories: [id], generatorLineOrderCounts: { [id]: 47 },
    unlockedFoodLevels: { [line]: 4 }, claimedGeneratorProgressRewards: [],
    pendingGeneratorProgressGifts: [], revealedCells: [3, 4],
    completedOrderIds: c.state.completedOrderIds.filter(value => value !== masteryOrderId),
  });
  const hint = () => c.masteryDiscovery(item);
  assert.equal(hint(), null, id + ' below 48');
  c.state.generatorLineOrderCounts[id]++;
  assert.equal(c.masteryDiscovery(c.byId.get(c.generatorItemId(id, 4))), null);
  assert.equal(c.masteryDiscovery(c.byId.get(item.mergeTo)), null);
  const before = JSON.stringify(c.state), rolls = randomCalls;
  const discovery = hint();
  assert.equal(discovery.next.line, line);
  assert.equal(discovery.next.level, 5);
  assert.equal(discovery.goal.id, mastery.demand[0].itemId);
  c.isBoardCellRevealed = i => i === 4;
  c.lockedCellItemId = i => {
    assert.equal(i, 4, 'Never read covered sand');
    return discovery.next.mergeFrom;
  };
  const pair = () => c.masteryMergePair(discovery);
  assert.equal(pair(), null, 'No playable copy');
  assert.equal(JSON.stringify(c.state), before);
  assert.equal(randomCalls, rolls);
  assert.equal(c.isOrderEligible(mastery), false);
  const ingredient = c.byId.get(discovery.next.mergeFrom);
  const part = ingredient.mergeFrom;
  c.state.board[1] = part;
  assert.equal(pair(), null, 'One part alone cannot be merged');
  c.state.board.push(part);
  assert.deepEqual({ ...pair() }, { source: 1, target: 2, prep: true });
  c.isBoardCellLocked = i => i === 2;
  assert.equal(pair(), null, 'Both parts must be movable');
  c.isBoardCellLocked = () => false;
  c.state.board[1] = ingredient.id;
  c.state.board.pop();
  assert.deepEqual({ ...pair() }, { source: 1, target: 4, prep: false });
  c.isBoardCellRevealed = () => false;
  assert.equal(pair(), null);
  c.isBoardCellRevealed = i => i === 4;
  c.lockedCellItemId = () => discovery.next.id;
  assert.equal(pair(), null, 'Do not point at an example of the result');
  c.lockedCellItemId = () => discovery.goal.id;
  assert.equal(pair(), null, 'Do not merge past mastery');
  const prep = c.masteryHintRecord(null, discovery, true);
  assert.equal(c.masteryHintRecord(prep, discovery, true), null);
  const direct = c.masteryHintRecord(prep, discovery, false);
  assert.ok(direct, 'Can follow preparation immediately');
  assert.equal(c.masteryHintRecord(direct, discovery, true), null, 'No backward hints');
  c.state.generatorLineOrderCounts[id] += 9;
  assert.equal(c.masteryHintRecord(direct, hint(), false), null);
  c.state.generatorLineOrderCounts[id]++;
  const reminder = c.masteryHintRecord(direct, hint(), false);
  assert.ok(reminder?.reminded);
  const afterPrep = c.masteryHintRecord(c.masteryHintRecord(prep, hint(), true), hint(), false);
  assert.ok(afterPrep?.reminded, 'Following up a prep hint does not reset the reminder');
  c.state.generatorLineOrderCounts[id] += 10;
  assert.equal(c.masteryHintRecord(reminder, hint(), false), null, 'One reminder only');
  assert.equal(c.masteryHintRecord(afterPrep, hint(), false), null);
  c.state.generatorLineOrderCounts[id] = 48;
  if (id === 'mill') {
    c.state.visibleOrders.push('order_014_musician_youhubing');
    c.lockedCellItemId = () => discovery.next.mergeFrom;
    assert.equal(pair(), null, 'The last bread is reserved');
    c.state.board.push(ingredient.id);
    assert.deepEqual({ ...pair() }, { source: 2, target: 4, prep: false }, 'Use only the spare bread');
    c.state.board = [item.id, part, part];
    assert.equal(pair(), null, 'The next bread would still be reserved');
    c.state.visibleOrders.pop();
  }
  for (const [field, value] of [['bag', item.id], ['bag', item.mergeTo], ['visibleOrders', masteryOrderId],
    ['completedOrderIds', masteryOrderId], ['pendingGeneratorProgressGifts', { rewardId }],
    ['claimedGeneratorProgressRewards', rewardId]]) {
    c.state[field].push(value);
    assert.equal(hint(), null, id + ' ' + field);
    c.state[field].pop();
  }
  c.state.unlockedFoodLevels[line] = 5;
  assert.equal(hint().next.id, discovery.goal.id);
  assert.ok(c.masteryHintRecord(reminder, hint(), false), 'New dish allows a new hint');
  c.state.board = [item.id, discovery.next.id];
  c.lockedCellItemId = () => discovery.next.id;
  assert.deepEqual({ ...c.masteryMergePair(hint()) }, { source: 1, target: 4, prep: false });
  assert.equal(randomCalls, rolls);
  assert.equal(c.isOrderEligible(mastery), false);
  c.state.unlockedFoodLevels[line] = 6;
  assert.equal(hint(), null);
  assert.equal(c.isOrderEligible(mastery), true);
  assert.equal(actualPick('goal')?.id, masteryOrderId, id + ' uses the normal order pool');
}
console.log('Mastery hints: six recipes, playable pairs, reservations, one 10-order reminder, no rerolls and natural availability passed.');

// After order 611, one guest still needed milk and the other needed 80 bells.
// Exercise normal queue maintenance, not just the candidate selector.
{
  const now = 1798470049345;
  const pending = ['order_exp_goal_005', 'order_exp_regular_046'];
  const spare = 'order_exp_quick_014';
  const milkRoom = i => c.state.generatorStates['board:' + i];
  const room = () => ({ cooldownEnd: now + 3600000, remainingOutputs: 0 });
  const main = c.nextStoryOrderId;
  c.Date = { now: () => now };
  c.STAMINA_RECOVERY_MINUTES = 2;
  c.isBoardCellRevealed = i => i === 60;
  c.lockedCellItemId = i => {
    assert.equal(i, 60, 'Never inspect covered sand');
    return milk(1);
  };
  const reset = () => {
    prepareStock();
    c.rollVisibleOrderTarget = () => 2;
    Object.assign(c.state, {
      innLevel: 10, completedOrders: 610, stamina: 13, staminaMax: 100,
      orderArrivalSupport: c.normalizeOrderArrivalSupport({ schemaVersion: 1, lastProtectedOrder: 604 }, 610),
      visibleOrders: [...pending], revealedCells: [], recentOrderIds: [],
      board: ['gen_dairy_06', 'gen_dairy_02', 'gen_mill_06', 'gen_spice_06', 'gen_fruit_06',
        'gen_meat_06', 'gen_drink_06', milk(4), milk(1), ...Array(12).fill(null)],
      generatorStates: { 'board:0': room(), 'board:1': room() },
      unlockedGeneratorCategories: generators.categories.map(cat => cat.id),
      generatorLineOrderCounts: Object.fromEntries(generators.categories.map(cat => [cat.id, 80])),
      unlockedFoodLevels: Object.fromEntries(generators.categories.map(cat => [cat.foodLineId, 6])),
    });
    c.observeOrderArrivalOwnership();
  };
  reset();
  const stock = () => JSON.stringify([c.state.stamina, c.state.board, c.state.bag, c.state.generatorStates]);
  const original = stock(), rolls = randomCalls;
  c.syncVisibleOrders({ allowArrivals: false });
  c.syncVisibleOrders();
  assert.deepEqual(ids(), pending, 'Opening a save or rendering again does not grant an order');
  advance(1);
  assert.deepEqual(ids(), [spare, ...pending]);
  assert.equal(c.boardOrderStamina(c.getOrder(spare), c.boardProductionCapacity()), 5);
  assert.equal(c.state.orderArrivalSupport.lastProtectedOrder, 611);
  for (let n = 0; n < 3; n++) {
    c.state.orderArrivalSupport = c.normalizeOrderArrivalSupport(c.state.orderArrivalSupport, 611);
    c.syncVisibleOrders({ allowArrivals: false });
    assert.deepEqual(ids(), [spare, ...pending]);
  }
  assert.equal(stock(), original, 'No stock, batch or stamina changes');
  assert.equal(randomCalls, rolls, 'Support never rerolls the normal draw');
  deliver(spare);
  assert.deepEqual(ids(), pending, 'No consecutive support');
  reset();
  c.nextStoryOrderId = () => pending[0];
  advance(1);
  assert.deepEqual(ids(), [pending[0], spare, pending[1]], 'Retain a leading story guest');
  c.nextStoryOrderId = main;
  reset();
  c.state.orderArrivalSupport.lastProtectedOrder = 607;
  advance(1);
  assert.equal(ids().length, 3, 'Fourth delivery reopens the shared slot');
  for (const [label, change] of [
    ['one room', () => { c.state.board[1] = null; }],
    ['room blocked but stocked', () => { milkRoom(0).remainingOutputs = 1; }],
    ['unknown batch', () => { delete c.state.generatorStates['board:0']; }],
    ['ready at 30 minutes', () => { milkRoom(1).cooldownEnd = now + 1800000; }],
    ['energy sufficient at 30 minutes', () => { c.state.stamina = 65; }],
    ['low energy', () => { c.state.stamina = 3; }],
    ['stored milk food', () => { c.state.bag = [milk(2), milk(2)]; }],
    ['three spaces', () => { c.state.board.length = 12; }],
    ['third customer', () => { c.state.visibleOrders.push(spare); }],
    ['recent support', () => { c.state.orderArrivalSupport.lastProtectedOrder = 608; }],
    ['two-seat limit', () => { c.state.ordersConfig = { ...orders, maxVisibleOrders: 2 }; }],
  ]) {
    reset();
    change();
    const before = ids();
    advance(1);
    assert.deepEqual(ids(), before, label);
  }
  reset();
  c.state.revealedCells = [59, 60];
  const wanted = c.getOrder(pending[1]);
  const milkNeeded = () => c.missingFoodUnits(wanted, 'dairy', { includeRevealed: true });
  assert.equal(milkNeeded(), 2, 'One matching sand tile can replace one milk');
  c.state.board[8] = null;
  assert.equal(milkNeeded(), 3, 'Still need a movable half');
  c.state.board[8] = milk(1);
  c.state.board[9] = milk(2);
  assert.equal(milkNeeded(), 0);
  advance(1);
  assert.deepEqual(ids(), pending, 'A revealed merge can finish the dairy portion');
  const selectOnly = (o) => {
    c.state.ordersConfig = { ...orders, orders: [...pending.map(id => orders.orders.find(x => x.id === id)), o] };
    return c.dairyCooldownOrder(pending.map(c.getOrder))?.id;
  };
  reset();
  const candidate = c.getOrder(spare);
  c.state.stamina = 4;
  assert.equal(selectOnly(candidate), undefined, 'Cannot spend five with four in hand');
  c.state.board[9] = candidate.demand[0].itemId;
  assert.equal(selectOnly(candidate), spare, 'Actual missing portions cost exactly four');
  c.state.board[10] = candidate.demand[0].itemId;
  assert.equal(selectOnly(candidate), undefined, 'Below minimum remaining cost');
  reset();
  c.state.recentOrderIds = [spare];
  assert.equal(selectOnly(candidate), undefined, 'Do not repeat a recent recipe');
  reset();
  c.state.bag = [c.state.board[5]];
  c.state.board[5] = null;
  assert.equal(selectOnly(candidate), undefined, 'Stored producer cannot make a new meal');
  reset();
  for (const flag of ['oneTime', 'stockOnly', 'storyMeal', 'discoveryAfterLineOrders', 'guideGeneratorCategory', 'generatorMasteryCategory']) {
    assert.equal(selectOnly({ ...candidate, [flag]: true }), undefined, flag);
  }
  const platter = { ...candidate, demand: [{ itemId: 'hubing_03_humabing', quantity: 3 }] };
  assert.equal(selectOnly(platter), spare, 'Twelve bells allowed');
  assert.equal(selectOnly({ ...platter, demand: [...platter.demand, candidate.demand[1]] }), undefined, 'Thirteen bells excluded');
}
console.log('Dairy cooldown: real delivery only, mixed blocked queue, affordable spare, stock and sand, spacing and reloads passed.');
