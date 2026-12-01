import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
const root = resolve(import.meta.dirname, '..');
const app = readFileSync(resolve(root, 'app.js'), 'utf8');
const guide = readFileSync(resolve(root, 'new-player-guide.js'), 'utf8');
const read = name => JSON.parse(readFileSync(resolve(root, `data/${name}.json`), 'utf8'));
const state = { generatorConfig:read('generators'),generatorMaterialConfig:read('generator-materials'),
  board:Array(9).fill(null),rewardItems:[],storyFlags:{} };
const c = createContext({state,byId:new Map(),itemAssetSrc:item=>item.iconKey,
  locked:new Set(),isBoardCellLocked:index=>c.locked.has(index)});
function load(source,name,indent='') {
  const start=source.indexOf(`${indent}function ${name}(`);assert.ok(start>=0,name);
  const end=source.indexOf(`\n${indent}}`,start);runInContext(source.slice(start,end+indent.length+2),c);
}
for(const name of ['generatorItemId','buildConfiguredGeneratorItems','generatorMaterialItemId','materialGuideContext'])load(app,name);
c.byId=new Map(c.buildConfiguredGeneratorItems(state.generatorConfig).map(item=>[item.id,item]));
load(guide,'materialBagRecipe','  ');
load(guide,'materialGuideAllowed','  ');
const json=value=>JSON.parse(JSON.stringify(value));
assert.equal(c.materialGuideContext(),null);
state.rewardItems=[{itemId:'material_mill_01',quantity:2}];
let before=json(state),context=c.materialGuideContext();
assert.equal(context.categoryId,'mill');assert.equal(context.generator.id,'gen_mill_01');
assert.equal(context.stages[0].bagQuantity,2);assert.equal(context.emptyCount,9);
assert.deepEqual(json(state),before,'Context never mutates the save or inventory');
assert.equal(c.materialBagRecipe(context).id,'material_mill_01');
context.emptyCount=1;assert.equal(c.materialBagRecipe(context),undefined,'Do not ask for two pieces with one free cell');
context.emptyCount=0;assert.equal(c.materialBagRecipe(context),undefined,'Full board has no take-out hint');
context.stages[0].indices=[1];context.stages[0].bagQuantity=1;context.emptyCount=1;
assert.equal(c.materialBagRecipe(context).id,'material_mill_01','One held piece only needs one empty cell');
context.stages[0].bagQuantity=0;assert.equal(c.materialBagRecipe(context),undefined,'A single piece has no actionable pair');
context.stages[0].indices=[1,2];assert.equal(c.materialBagRecipe(context),null,'Board pair should be merged, not fetched again');
state.storyFlags['materialGuideCategory:mill']=true;state.rewardItems=[{itemId:'material_fruit_01',quantity:8}];
state.board[0]='material_fruit_01';state.board[1]='material_mill_01';c.locked.add(1);
context=c.materialGuideContext();assert.equal(context.categoryId,'mill','Another line never steals the first lesson');
assert.equal(context.stages[0].indices.length,0,'Locked cells never count as usable material');
assert.equal(context.stages[0].bagQuantity,0,'Different categories never form a pair');
for(const flag of ['materialGuideDismissed','materialGeneratorMade']){
  context.flags={[flag]:true};assert.equal(c.materialGuideAllowed(context,{}, {tutorialStep:6}),false,flag);
}
context.flags={};assert.equal(c.materialGuideAllowed(context,{}, {tutorialStep:0}),undefined,'Initial food lesson has priority');
assert.ok(c.materialGuideAllowed(context,{}, {tutorialStep:3}));
assert.equal(c.materialGuideAllowed(context,{materialGuideDismissed:true}, {tutorialStep:6}),false);
context.flags.materialMergeLearned=true;assert.equal(c.materialBagRecipe(context),null,'Basic merge is taught only once');
console.log('Material guide: read-only context, locked cells, same-line/stage counts, first-line retention, 0/1/2 free-cell rules, no spare fetching, core priority, learned and dismissal gates passed.');
