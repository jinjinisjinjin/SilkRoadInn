import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
const root=resolve(import.meta.dirname,'..');
const source=readFileSync(resolve(root,'app.js'),'utf8');
function load(c,names){for(const name of names){const start=source.search(new RegExp(`(?:async )?function ${name}\\(`));assert.ok(start>=0,name);const end=source.indexOf('\n}',start)+2;runInNewContext(source.slice(start,end),c);}}
const milk={id:'generator_dairy_01',type:'auto_generator',level:1,generatorType:'dairy',generator:{outputCount:6,cooldownSeconds:3600,chargeMax:1}};
const dough={id:'dough',name:'麦面剂',line:'hubing',level:1,mergeTo:'bread'};
const bread={id:'bread',name:'炉饼',line:'hubing',level:2,mergeTo:'sesame'};
let now=1000000,rendered=0,saved=0,merged=0,collected=0;
const c={state:{board:[milk.id,null,null],bag:[],generatorStates:{},selectedIndex:0,unlockedGeneratorCategories:['dairy'],generatorWarehouse:{selectedCategoryId:'dairy',progressByCategory:{dairy:0},storedStatesByCategory:{dairy:[]},readyItems:[]}},byId:new Map([[milk.id,milk],['dough',dough],['bread',bread],['sesame',{id:'sesame',name:'胡麻饼'}],['coin',{id:'coin',type:'bonus_coin'}]]),
 Date:{now:()=>now},performance:{now:()=>now},isGeneratorPiece:item=>item?.type==='auto_generator',
 validGeneratorCategoryIds:()=>['dairy'],generatorItemId:()=>milk.id,generatorWarehouseAcceptedLevel:()=>1,generatorWarehouseOutputLevel:()=>4,generatorWarehouseTarget:()=>8,
 generatorWarehouseUnlocked:()=>true,selectedGeneratorWarehouseCategory:()=> 'dairy',generatorCategoryForItem:()=> 'dairy',
 firstEmptyIndex:()=>c.state.board.indexOf(null),isBoardCellLocked:()=>false,
 playSfx(){},keeper(){},toast(){},render(){rendered++;},renderStorage(){},saveState(){saved++;},clearPulseSoon(){},
 els:{generatorWarehousePanel:{classList:{add(){},remove(){}}}},clearTimeout(){},setTimeout(){return 1;},generatorWarehouseAnimationTimer:null,activeStorageTab:null,
 recordFoodMerge(){merged++;},maybeCreateMergeBubble(){},unlockCodex(){},queueMicrotask(){},revealLockedNeighbors:()=>[],
 activeDailyPouchOutputIndices:new Set(),activeDailyPouchStates:new Set(),queueBoardClickSound(){},
 renderBoardSelection(){},lastBonusCoinTapIndex:-1,lastBonusCoinTapAt:0,collectBonusCoin(index){collected++;c.state.board[index]=null;},
 renderOrders(){},renderBoard(){},renderSelected(){},renderGeneratorCountdowns(){},neighborEmptyIndices:()=>[],animateGeneratorOutput(){},
};
load(c,['boardGeneratorStateKey','bagGeneratorStateKey','clearGeneratorState','transferGeneratorState','transferBoardItemState','getGeneratorState','freshWarehouseGeneratorState','deliverGeneratorPieceReward','normalizeWarehouseStoredStates','generatorWarehouseEntry','depositGeneratorAtBoardIndex','withdrawStoredGenerator','mergeCells','handleCellClick','tickGenerators']);
let batch=c.getGeneratorState(milk.id,'board:0');batch.remainingOutputs=0;batch.cooldownEnd=now+3600000;
const deadline=batch.cooldownEnd;
c.depositGeneratorAtBoardIndex(0);assert.equal(c.state.generatorWarehouse.storedStatesByCategory.dairy[0].cooldownEnd,deadline);
now+=41000;c.withdrawStoredGenerator();assert.equal(c.state.generatorStates['board:0'].cooldownEnd,deadline);assert.equal(c.getGeneratorState(milk.id,'board:0').remainingOutputs,0);
c.depositGeneratorAtBoardIndex(0);const roundtrip=JSON.parse(JSON.stringify(c.state.generatorWarehouse));
c.state.generatorWarehouse.storedStatesByCategory=c.normalizeWarehouseStoredStates(roundtrip.storedStatesByCategory,roundtrip.progressByCategory);c.withdrawStoredGenerator();assert.equal(c.state.generatorStates['board:0'].cooldownEnd,deadline,'Reloaded store cannot renew the batch');
c.state.board[1]=milk.id;c.state.board[0]=null;c.transferGeneratorState(milk.id,'board:0','board:1');assert.equal(c.state.generatorStates['board:1'].cooldownEnd,deadline,'Moving keeps cooldown');
rendered=0;c.state.currentPage='inn';for(let i=0;i<5;i++){now+=1000;c.tickGenerators();}assert.equal(rendered,0,'Cooling down must not repaint the inn');
now=deadline+1;assert.equal(c.getGeneratorState(milk.id,'board:1').remainingOutputs,6,'One real completed cooldown restores one batch');
const legacy=c.normalizeWarehouseStoredStates(null,{dairy:1});assert.equal(legacy.dairy[0].remainingOutputs,0);assert.ok(legacy.dairy[0].cooldownEnd>now,'Count-only legacy stores migrate conservatively once');
batch.remainingOutputs=3;
c.state.board=['dough','dough','bread'];c.state.generatorStates={};c.state.tutorialStep=6;c.mergeCells(0,1,'dough');assert.equal(c.state.board.join(','),',bread,bread','Prepared neighboring food must survive exact two-to-one merge');assert.equal(merged,1);
c.state.board=['coin'];c.state.giftBoxStates={};c.state.selectedIndex=null;
await c.handleCellClick(0,null,100);now+=2000;await c.handleCellClick(0,0,200);assert.equal(collected,1,'Queued real events retain their original double-tap interval');
assert.ok(!source.includes('chainMergeAt('));
c.state.board=[milk.id,milk.id,milk.id];c.randomUnlockedEmptyIndex=()=>-1;
c.state.generatorWarehouse={progressByCategory:{dairy:0},readyItems:[]};
assert.equal(c.deliverGeneratorPieceReward('dairy'), 'warehouse');
assert.equal(c.state.generatorWarehouse.storedStatesByCategory.dairy[0].remainingOutputs,6,'New rewards stored on a full board retain their first batch');
for(let i=0;i<7;i++)c.deliverGeneratorPieceReward('dairy');
assert.equal(c.state.generatorWarehouse.progressByCategory.dairy,0);assert.equal(c.state.generatorWarehouse.storedStatesByCategory.dairy.length,0);assert.equal(c.state.generatorWarehouse.readyItems.length,1,'Eight inputs consumed exactly once');
const pulseStart=source.indexOf('function clearPulseSoon('),pulseEnd=source.indexOf('\n}',pulseStart)+2;
assert.ok(!source.slice(pulseStart,pulseEnd).includes('renderBoard('),'Animation cleanup must preserve live input nodes');
console.log('Board recovery: precise merges, input timestamps, no cooldown repaint, stored/moved/reloaded milk instances and legacy migration passed.');

// A revealed far corner must remain solvable after all dairy parts were merged.
// The locked item is authored separately from the saved board: old saves need
// no inventory rewrite, and already-open cells must retain their existing item.
{
  const data = name => JSON.parse(readFileSync(resolve(root, `data/${name}.json`), 'utf8'));
  const items = data('items').items;
  let foodMerges = 0;
  const ctx = {
    BOARD_COLUMNS: 7, BOARD_ROWS: 9, BOARD_SIZE: 63,
    ACTIVE_BOARD_START_ROW: 3, ACTIVE_BOARD_START_COL: 2,
    ACTIVE_BOARD_ROWS: 3, ACTIVE_BOARD_COLUMNS: 3,
    BOARD_REVEAL_SCHEMA_VERSION: 1,
    ISOLATED_QA_MODE: false,
    state: { board: Array(63).fill(null), unlockedCells: [], revealedCells: [], tutorialStep: 6,
      generatorConfig: data('generators'), generatorMaterialConfig: data('generator-materials') },
    byId: new Map(items.map(item => [item.id, item])),
    generatorItemId: (category, level) => `gen_${category}_${String(level).padStart(2, '0')}`,
    clearGeneratorState() {}, recordFoodMerge() { foodMerges++; },
    playSfx() {}, maybeCreateMergeBubble() {}, keeper() {}, toast() {},
    navigator: {}, clearPulseSoon() {}, unlockCodex() {},
  };
  const start = source.indexOf('const LOCKED_CELL_ITEM_ROWS =');
  runInNewContext(source.slice(start, source.indexOf('\n];', start) + 3), ctx);
  const openingStart = source.indexOf('const OPENING_LOCKED_CELL_ITEMS =');
  runInNewContext(source.slice(openingStart, source.indexOf('\n});', openingStart) + 4), ctx);
  const millStart = source.indexOf('const MILL_START_CELLS =');
  runInNewContext(source.slice(millStart, source.indexOf('const state =', millStart)), ctx);
  for (const name of ['BOARD_LAYOUT_VERSION', 'SELL_CHAIN_LEVELS', 'BONUS_COIN_PREFIX', 'BONUS_COIN_MAX_LEVEL', 'BONUS_COIN_VALUES',
    'BONUS_STAMINA_PREFIX', 'BONUS_STAMINA_MAX_LEVEL', 'BONUS_STAMINA_VALUES', 'BONUS_STAMINA_ICON_KEYS']) {
    const start = source.indexOf('const ' + name + ' =');
    runInNewContext(source.slice(start, source.indexOf(';', start)+1), ctx);
  }
  load(ctx, ['boardIndex', 'isInitialActiveCell', 'isBoardCellLocked', 'isBoardCellRevealed',
    'lockedCellItemId', 'migrateLegacyGeneratorId', 'orthogonalNeighborIndices',
    'revealLockedNeighbors', 'boardGeneratorStateKey', 'isGeneratorPiece', 'mergeCells', 'unlockLockedCellByMerge',
    'initialRevealedCells', 'normalizeRevealedCells', 'buildConfiguredGeneratorItems',
    'generatorMaterialItemId', 'buildConfiguredGeneratorMaterialItems', 'startingBoard', 'starterGeneratorIndex',
    'bonusCoinId', 'bonusStaminaId', 'registerBonusCoinItems', 'registerBonusStaminaItems',
    'isGeneratorMaterialPiece', 'generatorProgressRewardId', 'getPieceRemovalAction',
    'recordMaterialMerge', 'openingMillPair', 'ensureStarterGenerator', 'ownsGeneratorCategory', 'generatorCategoryForItem']);
  ctx.registerBonusCoinItems();
  ctx.registerBonusStaminaItems();
  for (const item of ctx.buildConfiguredGeneratorItems(ctx.state.generatorConfig)) ctx.byId.set(item.id, item);
  for (const item of ctx.buildConfiguredGeneratorMaterialItems(ctx.state.generatorMaterialConfig)) {
    ctx.byId.set(item.id, item);
  }
  const buriedCells = () => Array.from({length: 63}, (_, index) => ctx.lockedCellItemId(index))
    .map((id, index) => ({index, item: id && ctx.byId.get(id)}))
    .filter(({index}) => !ctx.isInitialActiveCell(index));
  const originalInventory = buriedCells().map(({item}) => item?.id).sort();
  assert.equal(ctx.lockedCellItemId(36), 'dairy_01_milk', 'Existing saves keep their revealed food');
  ctx.state.boardLayoutVersion = 2;
  const buried = buriedCells();
  assert.equal(buried.length, 54);
  for (const {index, item} of buried) {
    assert.ok(item?.mergeTo, `Buried cell ${index} must contain a valid mergeable item`);
  }
  assert.deepEqual(buried.map(({item}) => item.id).sort(), originalInventory,
    'Rearranging the opening must not change the buried inventory');
  assert.equal(ctx.lockedCellItemId(29), 'hubing_01_dough', 'Keep the first guided merge available');
  const firstReveal = ctx.orthogonalNeighborIndices(29).filter(i => !ctx.isInitialActiveCell(i));
  assert.ok(firstReveal.every(i => ctx.byId.get(ctx.lockedCellItemId(i))?.line === 'hubing'),
    'A first-time player can make a match for every item revealed by the tutorial merge');
  function reachableFoods(lines) {
    const opened = new Set(Array.from({length: 63}, (_, i) => i).filter(i => !ctx.isBoardCellLocked(i)));
    const frontier = new Set(ctx.state.revealedCells.length ? ctx.state.revealedCells : ctx.initialRevealedCells());
    let advanced;
    do {
      advanced = false;
      for (const index of [...frontier]) {
        const item = ctx.byId.get(ctx.lockedCellItemId(index));
        if (!lines.has(item?.line)) continue;
        frontier.delete(index);
        opened.add(index);
        for (const next of ctx.orthogonalNeighborIndices(index)) if (!opened.has(next)) frontier.add(next);
        advanced = true;
      }
    } while (advanced);
    return {opened, frontier};
  }
  const early = reachableFoods(new Set(['hubing']));
  assert.ok(early.opened.size >= 20, 'Opening orders need room before the dairy unlock');
  assert.ok([...early.frontier].some(i => ctx.byId.get(ctx.lockedCellItemId(i))?.line === 'dairy'),
    'The opening route should preview the next food line');
  const allFoods = reachableFoods(new Set(['hubing', 'dairy', 'fruit', 'spice', 'meat', 'drink']));
  for (const {index, item} of buried.filter(({item}) => !item?.generatorMaterialCategory)) {
    assert.ok(allFoods.opened.has(index), `Food cell ${index} must not be trapped behind finite materials`);
  }
  console.log(`Buried layout: 54 valid mergeable cells; ${early.opened.size} mill-reachable spaces; food routes remain independent of finite materials.`);
  const target = ctx.lockedCellItemId(62), food = ctx.byId.get(target);
  assert.equal(food?.line, 'dairy');
  assert.ok(food && !food.generatorMaterialCategory && !food.boxMaterial,
    'The far corner cannot require finite generator parts');
  assert.ok(food.mergeTo, 'Unlocking still performs an ordinary two-to-one merge');
  for (const gen of ctx.buildConfiguredGeneratorItems(ctx.state.generatorConfig).filter(x => x.generatorType === 'dairy')) {
    assert.ok(gen.generator.pool.some(output => {
      if (output.weight <= 0) return false;
      let item = ctx.byId.get(output.itemId);
      while (item && item.level <= food.level) {
        if (item.id === target) return true;
        item = ctx.byId.get(item.mergeTo);
      }
      return false;
    }), `Dairy Lv${gen.level} must still produce a chain reaching the required food`);
  }
  const opening = Array.from(ctx.initialRevealedCells());
  assert.deepEqual(opening, [17, 29, 33, 45]);
  ctx.state.revealedCells = opening;
  ctx.state.board[31] = ctx.state.board[23] = 'hubing_01_dough';
  ctx.mergeCells(31, 23, 'hubing_01_dough');
  assert.deepEqual(Array.from(ctx.state.revealedCells), [17, 29, 33, 45, 16, 22],
    'A normal merge reveals only the covered neighbors of its destination');
  assert.equal(ctx.state.board[23], 'hubing_02_lubing');
  assert.equal(ctx.state.board[31], null);
  assert.equal(ctx.isBoardCellLocked(22), true, 'Revealing the contents does not unlock the cell');
  const saved = JSON.parse(JSON.stringify(ctx.state));
  assert.deepEqual(Array.from(ctx.normalizeRevealedCells(saved.revealedCells, saved.unlockedCells, 1)),
    [17, 29, 33, 45, 16, 22], 'Reveals on the edge of the open area survive reload');
  ctx.state.board.fill(null);
  foodMerges = 0;
  ctx.state.revealedCells = opening;
  ctx.state.board[61] = target;
  assert.equal(ctx.unlockLockedCellByMerge(61, 62, target), false, 'Cannot skip unrevealed cells');
  assert.equal(ctx.state.board[61], target);
  ctx.state.unlockedCells = Array.from({length: 62}, (_, i) => i);
  ctx.state.revealedCells = [62];
  ctx.state.board[0] = 'dairy_01_milk';
  assert.equal(ctx.unlockLockedCellByMerge(0, 62, 'dairy_01_milk'), false, 'Wrong level cannot unlock');
  const before = [...ctx.state.board];
  assert.equal(ctx.unlockLockedCellByMerge(61, 62, target), true);
  assert.equal(ctx.state.board[61], null);
  assert.equal(ctx.state.board[62], food.mergeTo);
  assert.deepEqual(ctx.state.board.slice(0,61), before.slice(0,61), 'Other inventory is untouched');
  assert.equal(foodMerges, 1);
  assert.equal(ctx.lockedCellItemId(62), null, 'An already-open cell keeps its actual saved contents');
  ctx.state = JSON.parse(JSON.stringify(ctx.state));
  ctx.state.revealedCells = ctx.normalizeRevealedCells(ctx.state.revealedCells, ctx.state.unlockedCells, 1);
  assert.equal(ctx.isBoardCellLocked(62), false);
  assert.equal(ctx.state.board[62], food.mergeTo);
  assert.equal(ctx.state.revealedCells.length, 0);
  assert.equal(ctx.unlockLockedCellByMerge(0, 62, target), false, 'Cannot claim the locked merge twice');
  console.log('Far-corner recovery: all dairy levels can make its food; hidden/wrong-item guards, exact consumption and old/open-save compatibility passed.');

  const mill = 'gen_mill_01', dough = 'hubing_01_dough', bread = 'hubing_02_lubing';
  const parts = [1, 2, 3].map(level => ctx.generatorMaterialItemId('mill', level));
  assert.equal(ctx.startingBoard(1)[38], mill);
  assert.equal(ctx.startingBoard(2)[38], mill);
  assert.deepEqual(Array.from(ctx.normalizeRevealedCells([31, 17, 29, 33, 45], [], 1, 2)), [17, 29, 33, 45]);
  const mergedStages = [];
  Object.assign(ctx, {
    syncGeneratorCategoryUnlocks: () => false,
    deliverGeneratorReward: () => assert.fail('Never auto-award a mill during assembly'),
    CustomEvent: class { constructor(type, {detail}) { this.type = type; this.detail = detail; } },
    window: { dispatchEvent: event => mergedStages.push(event.detail.madeGenerator) },
  });
  // Some food lines have no historical codex IDs. Use the generators' food
  // lines, as the merge counter does, to include all six chains.
  const foodLines = ['hubing', 'dairy', 'spice', 'fruit', 'drink', 'meat'];
  function checkCaravanRoutes(hidden) {
    const food = hidden.filter(({item}) => foodLines.includes(item.line));
    const parts = hidden.filter(({item}) => item.generatorMaterialCategory);
    assert.equal(food.filter(({item}) => item.line === 'hubing').length, 14);
    assert.equal(new Set(hidden.map(({item}) => item.id)).size, 46);
    assert.equal(new Set(parts.map(({item}) => item.generatorMaterialCategory)).size, 5);
    assert.equal(Math.max(...food.map(({item}) => item.level)), 7);
    assert.ok([0, 6, 56, 62].every(index => food.some(cell => cell.index === index && cell.item.level >= 6)),
      'The four corners must be repeatably craftable food, never a finite part');
    for (const index of [1, 5, 55]) {
      const {item} = parts.find(cell => cell.index === index);
      assert.equal(item.level, 3);
      assert.ok(ctx.orthogonalNeighborIndices(index).every(next => ctx.byId.get(ctx.lockedCellItemId(next))?.line === item.foodLineId),
        'The second half of a repair must still be required before finding ' + item.id);
    }
    // V5 reserves two breads for the dairy area. No route should ever
    // depend on an optional reward or a limited generator part.
    const dairyBreads = ctx.state.boardLayoutVersion === 5 ? [18, 59] : [];
    const lines = new Set();
    for (const line of foodLines) {
      lines.add(line);
      const route = reachableFoods(lines);
      for (const {index,item} of food.filter(cell => lines.has(cell.item.line))) {
        if (line === 'hubing' && dairyBreads.includes(index)) continue;
        assert.ok(route.opened.has(index), 'Missing path to ' + item.id + ' at ' + index);
      }
      if (line === 'hubing') {
        assert.equal(route.opened.size, 18 - dairyBreads.length);
        for (const index of dairyBreads) {
          assert.equal(ctx.lockedCellItemId(index), 'hubing_05_congchihubing');
          assert.ok(!route.opened.has(index), 'Lv5 bread should wait for another producer');
        }
        if (dairyBreads.length) {
          // Two Lv7s each need an Lv6 input even if both can use a buried
          // Lv6. Count all remaining lower bread as free dough equivalents.
          const remaining = food.filter(({index}) => index !== 29 && route.opened.has(index));
          assert.ok(remaining.every(({item}) => item.level <= 6), 'No buried Lv7 bypass before dairy');
          const subsidy = remaining.filter(({item}) => item.level < 6)
            .reduce((total,{item}) => total + 2 ** (item.level - 1), 0);
          assert.ok(64 - subsidy >= 31, 'A mill-only rush to Lv8 should still cost at least 31 more dough');
        }
        assert.ok([14,21,28,36].every(i => route.frontier.has(i)), 'Bells, a coin, a mill part and milk are visible early');
      }
    }
  }
  // Remove the delivered bread, add one mill output, and try every possible
  // sequence of manual drops on visible matches (including newly exposed ones).
  function afterFirstDelivery() {
    const original = ctx.state;
    const routes = [];
    function explore(state, from, path) {
      ctx.state = state;
      const id = state.board[from];
      const targets = state.revealedCells.filter(i => ctx.lockedCellItemId(i) === id);
      if (!targets.length) routes.push({path, level: ctx.byId.get(id).level});
      for (const target of targets) {
        const branch = structuredClone(state);
        ctx.state = branch;
        assert.ok(ctx.unlockLockedCellByMerge(from, target, id));
        explore(branch, target, [...path, target]);
      }
    }
    const served = structuredClone(original);
    served.board[29] = null;
    served.board[38] = dough;
    explore(served, 38, []);
    ctx.state = original;
    return routes;
  }
  assert.equal(runInNewContext('BOARD_LAYOUT_VERSION', ctx), 5);
  for (const [version, destination] of [[3,38], [3,39], [4,38], [4,39], [5,38], [5,39]]) {
    mergedStages.length = 0;
    Object.assign(ctx.state, {
      boardLayoutVersion: version, board: ctx.startingBoard(version), bag: [], storyFlags: {},
      completedOrders: 0, coinsEarned: 0, tutorialStep: 0, claimedGeneratorProgressRewards: [],
      unlockedCells: [], revealedCells: ctx.initialRevealedCells(version),
    });
    const s = ctx.state;
    assert.deepEqual(Array.from(s.board.filter(Boolean)), [parts[0], parts[0]]);
    assert.deepEqual(Array.from(s.revealedCells), [31]);
    const hidden = buriedCells();
    assert.equal(hidden.length, 61);
    assert.deepEqual(hidden.filter(({item}) => item?.id.startsWith('bonus_')).map(({item}) => item.id).sort(),
      ['bonus_coin_01', 'bonus_ruby_01', 'bonus_stamina_02'], 'Each buried reward appears once');
    for (const {index, item} of hidden) {
      assert.ok(item?.mergeTo && ctx.byId.has(item.mergeTo), 'Valid buried match at ' + index);
    }
    const checkStep = (stage, target) => {
      s.revealedCells = ctx.normalizeRevealedCells(JSON.parse(JSON.stringify(s.revealedCells)), s.unlockedCells, 1, version);
      assert.equal(ctx.ensureStarterGenerator(), false);
      const pair = ctx.openingMillPair();
      assert.equal(pair.stage, stage);
      assert.equal(pair.to, target);
      assert.equal(s.board[pair.from], parts[stage-1]);
      assert.equal(s.board.includes(mill), false);
      return pair.from;
    };
    checkStep(1, 38);
    assert.equal(ctx.unlockLockedCellByMerge(38, 31, parts[0]), false, 'No skipping a stage');
    ctx.mergeCells(destination === 38 ? 39 : 38, destination, parts[0]);
    assert.equal(checkStep(2, 31), destination);
    assert.equal(ctx.isBoardCellRevealed(30), false);
    assert.ok(ctx.unlockLockedCellByMerge(destination, 31, parts[1]));
    assert.equal(checkStep(3, 30), 31);
    assert.ok(ctx.unlockLockedCellByMerge(31, 30, parts[2]));
    assert.equal(ctx.openingMillPair(), null);
    assert.equal(ctx.ensureStarterGenerator(), false);
    assert.deepEqual(mergedStages, [false, false, true]);
    assert.equal(s.storyFlags.materialGeneratorMade, true);
    assert.equal(s.board[30], mill);
    assert.deepEqual(Array.from(s.board.filter(Boolean)), [mill]);
    assert.equal(ctx.getPieceRemovalAction(ctx.byId.get(mill)).mode, 'unavailable', 'Keep the sole starter mill');
    s.board[39] = mill;
    assert.notEqual(ctx.getPieceRemovalAction(ctx.byId.get(mill)).mode, 'unavailable', 'Allow normal cleanup of duplicates');
    s.board[39] = null;
    assert.equal(s.board.filter((id,i) => !id && !ctx.isBoardCellLocked(i)).length, 3);
    assert.ok(ctx.isBoardCellRevealed(29));
    s.board[38] = dough;
    assert.ok(ctx.unlockLockedCellByMerge(38, 29, dough));
    assert.equal(s.board[29], bread);
    assert.equal(s.tutorialStep, 2);
    assert.equal(ctx.lockedCellItemId(22), dough);
    const early = reachableFoods(new Set(['hubing']));
    if (version === 3) {
      assert.equal(early.opened.size, 24);
      assert.equal(ctx.lockedCellItemId(36), bread, 'Existing V3 players keep their revealed bread');
    } else {
      assert.equal(ctx.lockedCellItemId(36), 'dairy_01_milk');
      assert.equal(ctx.lockedCellItemId(28), 'material_mill_01');
      checkCaravanRoutes(hidden);
      const routes = afterFirstDelivery();
      if (version === 4) {
        assert.ok(routes.some(({path, level}) => path.join() === '22,15,37,16' && level === 5),
          'Saved V4 boards keep their original four-drop route');
      } else {
        const levels = hidden.filter(({item}) => item.line === 'hubing').map(({item}) => item.level);
        assert.equal(levels.filter(level => level <= 3).length, 5);
        assert.equal(levels.filter(level => level >= 6).length, 4);
        assert.deepEqual(routes.map(({path}) => path.join()).sort(), ['22,23', '22,37']);
        assert.ok(routes.every(({level}) => level === 3), 'Both routes stop at a usable Lv3 food');
      }
    }
    assert.ok([...early.frontier].some(i => ctx.lockedCellItemId(i) === 'dairy_01_milk'));
    const all = reachableFoods(new Set(foodLines));
    for (const {index,item} of hidden) {
      if (foodLines.includes(item.line)) assert.ok(all.opened.has(index), 'No food behind finite parts or currency at ' + index);
      assert.ok(all.opened.has(index) || all.frontier.has(index), 'Every lock can be revealed at ' + index);
    }
    console.log(`V${version} opening to ${destination}: three merges, one mill, first bread, ${early.opened.size} mill-accessible cells, ${all.opened.size} accessible without optional items.`);
  }
}

// Idle hints must use the same board order as delivery, even for partial orders.
{
  const items = JSON.parse(readFileSync(resolve(root, 'data/items.json'), 'utf8')).items;
  const dough = 'hubing_01_dough', bread = 'hubing_02_lubing', sesame = 'hubing_03_humabing';
  const mill = 'gen_mill_01', scissors = 'tool_splitter_scissors';
  const orders = {
    two: { demand: [{ itemId: bread, quantity: 2 }] },
    mixed: { demand: [{ itemId: bread, quantity: 1 }, { itemId: sesame, quantity: 1 }] },
    one: { demand: [{ itemId: sesame, quantity: 1 }] },
  };
  const state = { board: [], visibleOrders: [], revealedCells: [] };
  const hints = {
    state, byId: new Map(items.map(item => [item.id, item])), getOrder: id => orders[id],
    isBoardCellLocked: index => index === 6,
    isBoardCellRevealed: index => index === 6 && state.revealedCells.includes(index),
    lockedCellItemId(index) {
      assert.ok(hints.isBoardCellRevealed(index), 'Never inspect covered tiles');
      return bread;
    },
  };
  load(hints, ['mergeDemandReservations', 'idleMergePair', 'removeItems']);
  function expectPair(board, visibleOrders, expected, revealedCells = []) {
    Object.assign(state, { board, visibleOrders, revealedCells });
    const before = JSON.stringify(state);
    const pair = hints.idleMergePair();
    assert.deepEqual(pair && Array.from(pair), expected);
    assert.equal(JSON.stringify(state), before, 'Hint must not mutate play or save data');
  }
  expectPair([bread, bread, bread, bread], ['two', 'mixed'], null);
  expectPair([bread, bread, bread, bread, bread], ['two', 'mixed'], [3, 4]);
  hints.removeItems(bread, 3);
  assert.deepEqual(state.board, [null, null, null, bread, bread]);
  expectPair([bread, bread, bread, bread], ['two', 'one'], [2, 3], [6]);
  expectPair([bread, bread], ['two', 'one'], null, [6]);
  expectPair([bread, bread, bread], ['two', 'one'], [2, 6], [6]);
  expectPair([bread, bread, bread], ['two', 'one'], null);
  expectPair([bread, null, null, null, null, null, bread], ['one'], null);
  expectPair([mill, mill, dough, dough, bread, bread], ['one'], [4, 5]);
  expectPair([mill, mill, dough, dough], ['one'], [2, 3]);
  expectPair([mill, mill], [], [0, 1]);
  const max = items.find(item => item.line === 'hubing' && !item.mergeTo).id;
  expectPair([max, max, scissors, scissors, null, null], [], null);
  const fresh = 'dairy_01_milk';
  orders.later = {id:'order_ch1_guide_dairy_milk_single',demand:[{itemId:fresh,quantity:1}]};
  orders.now = {id:'order_ch1_guide_dairy_rumi',demand:[{itemId:'dairy_02_rumi',quantity:1}]};
  orders[orders.later.id] = orders.later;
  Object.assign(state, {ordersConfig:{orders:[orders.later,orders.now]}, generatorLineOrderCounts:{dairy:1}, completedOrderIds:[]});
  expectPair([fresh, fresh], ['now'], null);
  expectPair([fresh, fresh, fresh, fresh], ['now'], [1,2]);
  expectPair([fresh, fresh, fresh], [orders.later.id], [1,2]);
  state.completedOrderIds.push(orders.later.id);
  expectPair([fresh, fresh], ['now'], [0,1]);
  console.log('Idle merge hints: order reservations, priorities, visible sand, max levels and non-mutating selection passed.');
}
