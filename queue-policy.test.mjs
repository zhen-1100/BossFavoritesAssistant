import test from 'node:test';import assert from 'node:assert/strict';import {planJobs,usedToday,stopFor,limitsOf} from './queue-policy.mjs';
const now=Date.parse('2026-12-29T08:50:00Z'),a={id:'a',company:'公司甲',selected:true},b={id:'b',company:'公司甲',selected:true},c={id:'c',company:'公司乙',selected:true};
test('同公司限制和每天限制',()=>{const p=planJobs([a,b,c],[],[],{daily:2,company:1},now);assert.deepEqual(p.allowed.map(x=>x.id),['a','c']);assert.match(p.skipped[0].reason,/同公司/);assert.equal(planJobs([c],[{...a,time:now}],[],{daily:1,company:1},now).allowed.length,0);});
test('成功不重投、待核对阻止重试、本人确认失败才可选择',()=>{const r=[{...a,time:now,stage:'已完成'},{...b,time:now,stage:'需要人工核对'}];assert.deepEqual(planJobs([a,b,c],[],r,{daily:5,company:2},now).allowed.map(x=>x.id),['c']);assert.equal(planJobs([b],[{...b,time:now}],[{...b,time:now,stage:'失败'}],{daily:1,company:1},now).allowed.length,1);});
test('同一岗位不重复计数，北京时间零点重置',()=>{assert.equal(usedToday([{...a,time:now},{...a,time:now},{...b,time:now-86400000}],[],now).length,1);});
test('平台限制整批停止，普通技术错跳过',()=>{for(const x of ['平台限制','请完成安全验证','今日沟通人数已达上限','操作过于频繁','请登录后重试'])assert.equal(stopFor(x),true);for(const x of ['图片未确认送达','聊天输入框加载失败','未找到唯一按钮'])assert.equal(stopFor(x),false);assert.deepEqual(limitsOf({daily:-5,company:999}),{daily:100,company:1});});
test('default daily 100, persisted lower value accepted, limit 100 enforced',()=>{
 assert.deepEqual(limitsOf(),{daily:100,company:1});
 assert.equal(limitsOf({daily:23}).daily,23);
 assert.equal(limitsOf({daily:100}).daily,100);
 const used=Array.from({length:99},(_,i)=>({id:'used'+i,company:'company'+i,time:now}));
 const p=planJobs([a,c],used,[],{},now);
 assert.equal(p.allowed.length,1);assert.match(p.skipped[0].reason,/每日数量/);
 assert.equal(planJobs([c],[...used,{...a,time:now}],[],{},now).allowed.length,0);
});