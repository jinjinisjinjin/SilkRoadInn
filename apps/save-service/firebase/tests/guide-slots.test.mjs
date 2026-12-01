import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{runInContext,createContext}from'node:vm';
const source=readFileSync(new URL('../../../../game/playable-v0.1/new-player-guide.js',import.meta.url),'utf8');
const base='silkroad_tavern_proto_v02',guideBase='silkroad_new_player_guide_v1',a=base+'_account_'+ 'a'.repeat(64),b=base+'_account_'+'b'.repeat(64);
const disk=new Map([[base,JSON.stringify({tutorialStep:0})],[a,JSON.stringify({tutorialStep:3,completedOrders:1})],[b,JSON.stringify({tutorialStep:6,completedOrders:15})],[guideBase,JSON.stringify({dismissed:true})]]);
let active=a;const c=createContext({GAME_SAVE_KEY:base,GUIDE_SAVE_KEY:guideBase,window:{SilkRoadCloudAccount:{currentSaveKey:()=>active}},localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v)}});
for(const name of ['readJson','gameState','guideSaveKey','guideState','updateGuideState']){const start=source.indexOf(`  function ${name}(`);assert(start>=0);const end=source.indexOf('\n  }',start);runInContext(source.slice(start,end+4),c);}
assert.equal(c.gameState().tutorialStep,3,'Downloaded progress must drive the hint instead of the old guest');assert.equal(c.guideState().dismissed,undefined);
c.updateGuideState({dismissed:true});assert.equal(c.guideState().dismissed,true);assert.equal(disk.get(guideBase),JSON.stringify({dismissed:true}));
active=b;assert.equal(c.gameState().completedOrders,15);assert.equal(c.guideState().dismissed,undefined,'Another account has its own hint choices');
active=null;assert.equal(c.gameState().tutorialStep,0);assert.equal(c.guideState().dismissed,true,'Original guest hints survive account switching');
console.log('Guide save slots: restored account progress, account-local dismissal, second-account isolation and original guest preservation passed.');
