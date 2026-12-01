import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
const root = resolve(import.meta.dirname, '..');
const read = name => JSON.parse(readFileSync(resolve(root, `data/${name}.json`), 'utf8'));
const app = readFileSync(resolve(root, 'app.js'), 'utf8');
const state = { generatorConfig: read('generators'), generatorMaterialConfig: read('generator-materials'),
  progressionConfig: read('progression'), ordersConfig: read('orders') };
const json = value => JSON.parse(JSON.stringify(value));
const c = createContext({ state, byId: new Map(), GIFT_PACKS: {}, BOARD_ROWS:7, BOARD_COLUMNS:7,
  BONUS_COIN_PREFIX:'bonus_coin_', BONUS_COIN_VALUES:[0,10,30,80,250],
  itemAssetSrc:item=>item?.asset ?? '',
  isBoardCellLocked:()=>false, activeStoryChapter:()=>1, currentOrderCoinReward:()=>20,
  countItem:id=>state.board.filter(x=>x===id).length,
  removeItems:(id,n)=>{ for(let i=0;i<n;i++)state.board[state.board.indexOf(id)]=null; },
  recordActivity(){},showCoinBurst(){},recordRecentOrder(){},recordCaravanRenownOrder(){},keeper(){},
  syncVisibleOrders(){},syncCaravanRenownOrders(){},render(){},toast(){},maybePromptRepairGuide(){},
  historicalNoteForOrder:()=>null,saveState:()=>{c.saved=json(state);},
  playSfx(){},clearPulseSoon(){},els:{orders:{children:[]},orderDetailModal:{open:false}},
});
function load(name) {
  const start=app.indexOf(`function ${name}(`);assert.ok(start>=0,name);
  runInContext(app.slice(start,app.indexOf('\n}',start)+2),c);
}
for(const name of ['getOrder','generatorItemId','buildConfiguredGeneratorItems','generatorProgressRewardId',
  'generatorCategoriesForOrder','recordGeneratorOrderProgress','syncGeneratorProgressRewards','grantRewardItem',
  'neighborEmptyIndices','randomUnlockedEmptyIndex','generatorMaterialItemId','buildConfiguredGeneratorMaterialItems',
  'bonusCoinId','coinRewardPieceIds','mappedGiftMaterialId','orderProgressGiftOutputs','completeOrder']) load(name);
c.byId=new Map([...read('items').items,...c.buildConfiguredGeneratorItems(state.generatorConfig),
  ...c.buildConfiguredGeneratorMaterialItems(state.generatorMaterialConfig)].map(item=>[item.id,item]));
for(let i=1;i<=4;i++)c.byId.set(c.bonusCoinId(i),{id:c.bonusCoinId(i),type:'bonus_coin'});
c.byId.set('bonus_ruby_01',{id:'bonus_ruby_01',type:'bonus_ruby'});
for(const pack of state.progressionConfig.orderProgressPacks)c.GIFT_PACKS[pack.id]={...pack,orderProgress:true,
  rewards:[{type:'coins',amount:pack.coinAmount},{type:'rubies',amount:pack.rubyQuantity},{type:'mapped_material',quantity:pack.materialQuantity}]};
runInContext(readFileSync(resolve(root,'regular-customer-gifts.js'),'utf8'),c);
runInContext(readFileSync(resolve(root,'generator-order-gifts.js'),'utf8'),c);
Object.assign(c,{queueGuestDeparture(){},showCustomerGiftReceived(){
  assert.deepEqual(c.saved.board,json(state.board));assert.deepEqual(c.saved.rewardItems,json(state.rewardItems));
  assert.deepEqual(c.saved.claimedGeneratorProgressRewards,json(state.claimedGeneratorProgressRewards));
}});
const orderId='order_ch1_guide_mill_lubing', order=c.getOrder(orderId);
function reset() {
  Object.assign(state,{ board:Array(49).fill(null),rewardItems:[],giftPacks:[],giftBoxStates:{},storedGiftBoxStates:{},
    completedOrders:3,completedOrderIds:['order_001_guard_lubing'],visibleOrders:[orderId],
    chapterOrderCounts:{1:3},generatorLineOrderCounts:{mill:3},unlockedGeneratorCategories:['mill'],
    claimedGeneratorProgressRewards:[],pendingGeneratorProgressGifts:[],claimedOrderProgressPacks:[],
    regularCustomerGifts:{version:2,assignment:null},coins:0,coinsEarned:0,tutorialStep:6 });
}
function earn() { let i=0;for(const d of order.demand)for(let n=0;n<d.quantity;n++)state.board[i++]=d.itemId;c.completeOrder(orderId); }
reset();state.generatorLineOrderCounts.mill=2;assert.equal(c.previewGeneratorGifts(order).length,0);
state.generatorLineOrderCounts.mill=3;
const beforePreview=json(state);assert.equal(c.previewGeneratorGifts(order)[0].itemId,'gen_mill_01');
assert.deepEqual(json(state),beforePreview,'Reward preview never claims or modifies inventory');
earn();assert.equal(state.coins,20);assert.equal(state.completedOrders,4);
assert.equal(state.pendingGeneratorProgressGifts.length,1);assert.equal(state.pendingGeneratorProgressGifts[0].rewardId,'mill:lv2');
assert.deepEqual(state.rewardItems,[]);assert.deepEqual(state.claimedGeneratorProgressRewards,[]);
assert.equal(c.saved.pendingGeneratorProgressGifts.length,1,'Unopened reward is saved with the completed order');
const paidOrder=json(state);c.completeOrder(orderId);assert.deepEqual(json(state),paidOrder,'Duplicate delivery cannot advance again');
state.pendingGeneratorProgressGifts=c.normalizePendingGeneratorGifts(json(state.pendingGeneratorProgressGifts));
assert.equal(c.syncGeneratorProgressRewards().length,0,'Reload cannot queue a second copy');
assert.equal(c.collectCustomerGift(orderId),true);assert.equal(state.board.filter(x=>x==='gen_mill_01').length,1);
assert.equal(state.rewardItems.length,0);assert.equal(state.pendingGeneratorProgressGifts.length,0);
assert.deepEqual(json(state.claimedGeneratorProgressRewards),['mill:lv2']);
const collected=json(state);assert.equal(c.collectCustomerGift(orderId),false);assert.deepEqual(json(state),collected);
assert.equal(c.syncGeneratorProgressRewards().length,0,'Paid reward stays paid after another sync');

// Full board/storage and a simultaneous regular gift must use one saved claim.
reset();const regular=state.progressionConfig.orderProgressPacks[0];
state.regularCustomerGifts.assignment={orderId,packId:regular.id};earn();
state.board.fill('bonus_ruby_01');state.bag=Array(3).fill('bonus_ruby_01');
const full=json(state.board);assert.equal(c.collectCustomerGift(orderId),true);
assert.deepEqual(json(state.board),full,'Full board pieces are never replaced');
assert.equal(state.rewardItems.find(e=>e.itemId==='gen_mill_01').quantity,1);
assert.deepEqual(json(state.claimedOrderProgressPacks),[regular.id]);
assert.deepEqual(json(state.claimedGeneratorProgressRewards),['mill:lv2']);
const both=json(state);assert.equal(c.collectCustomerGift(orderId),false);assert.deepEqual(json(state),both);

// Existing paid receipts retain old raw generators; never wrap or reissue them.
reset();state.generatorLineOrderCounts.mill=18;state.claimedGeneratorProgressRewards=['mill:lv2','mill:lv3','mill:lv4'];
state.rewardItems=[{itemId:'gen_mill_01',quantity:1},{itemId:'gen_mill_02',quantity:1},{itemId:'gen_mill_03',quantity:1}];
const legacy=json(state);assert.equal(c.syncGeneratorProgressRewards().length,0);assert.deepEqual(json(state),legacy);

// Six lines × five milestones keep exact equipment budgets and mastery gates.
for(const category of state.generatorConfig.categories) {
  reset();state.unlockedGeneratorCategories=[category.id];state.generatorLineOrderCounts={[category.id]:48};
  assert.equal(c.syncGeneratorProgressRewards().length,4,'Final reward needs the mastery order');
  state.completedOrderIds.push(category.masteryOrderId);
  assert.equal(c.syncGeneratorProgressRewards().length,1);
  assert.equal(state.pendingGeneratorProgressGifts.length,5);
  const original=json(state.pendingGeneratorProgressGifts);
  state.pendingGeneratorProgressGifts=c.normalizePendingGeneratorGifts([...original,...original,{rewardId:'invalid'}]);
  assert.equal(state.pendingGeneratorProgressGifts.length,5,'Normalize deduplicates valid promises');
  state.board.fill('bonus_ruby_01');
  for(const id of new Set(state.pendingGeneratorProgressGifts.map(gift=>gift.orderId)))assert.ok(c.collectCustomerGift(id));
  assert.equal(state.claimedGeneratorProgressRewards.length,5);
  for(const milestone of state.generatorConfig.duplicateRewardMilestones) {
    const id=c.generatorGiftDefinition(category.id,milestone).itemId;
    assert.equal(state.rewardItems.find(entry=>entry.itemId===id)?.quantity,1,id);
  }
  assert.equal(c.syncGeneratorProgressRewards().length,0);
}
console.log('Equipment gifts: threshold preview, real delivery transaction, pending reload, duplicate delivery/claim protection, direct board placement, full-board bag fallback, combined regular gifts, legacy paid receipts, and all 30 milestone budgets/mastery gates passed.');
