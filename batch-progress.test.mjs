import test from 'node:test';
import assert from 'node:assert/strict';
import {batchProgressState as p} from './batch-progress.mjs';
test('idle and start',()=>{assert.deepEqual(p(0),{max:1,value:0,text:'等待投递'});assert.deepEqual(p(4),{max:4,value:0,text:'0 / 4 · 0%'});});
test('processed progress counts complete, skipped, review exactly once',()=>{assert.equal(p(4,1).text,'1 / 4 · 25%');assert.equal(p(4,1,1).text,'2 / 4 · 50%');assert.equal(p(4,1,1,1).text,'3 / 4 · 75%');assert.equal(p(4,2,1,1,true).text,'4 / 4 · 100%');});
test('early stop does not pretend to complete',()=>{assert.equal(p(4,1,0,1,true).text,'2 / 4 · 50% · 已停止');assert.equal(p(4,0,0,0,true).value,0);});
test('display is bounded',()=>assert.equal(p(2,3,0,0).value,2));