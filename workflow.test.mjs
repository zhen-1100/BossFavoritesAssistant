import {test} from 'node:test';import assert from 'node:assert/strict';
import {snapshotKey,reconcileCleanup,closableWorkerTabs,assertCleanupSnapshot} from './workflow.mjs';
const u='https://www.zhipin.com/job_detail/a.html',v='https://www.zhipin.com/job_detail/b.html',chat='https://www.zhipin.com/web/geek/chat';
const a={id:u,url:u,title:'甲',company:'甲公司'},b={id:v,url:v,title:'乙',company:'乙公司'};
test('只接受稳定的完整收藏列表，拒绝未加载和不完整数量',()=>{assert.equal(snapshotKey({jobs:[],reportedCount:2}),null);assert.equal(snapshotKey({jobs:[a],reportedCount:2}),null);assert.equal(snapshotKey({jobs:[],reportedCount:0}),null);assert.equal(snapshotKey({jobs:[],reportedCount:0,emptyConfirmed:true}),'[]');assert.ok(snapshotKey({jobs:[a],reportedCount:1}))});
test('真实已不存在的收藏视为清理成功，不要求再次点击',()=>{const r=reconcileCleanup([a,b],{jobs:[b],reportedCount:1});assert.deepEqual(r.removed,[a]);assert.deepEqual(r.still,[b]);assert.equal(reconcileCleanup([a,b],{jobs:[],reportedCount:0,emptyConfirmed:true}).removed.length,2)});
test('仅关闭本次创建的岗位和派生聊天标签，不关闭用户原有聊天',()=>{assert.deepEqual(closableWorkerTabs(10,u,[{id:10,url:u},{id:11,url:chat,openerTabId:10},{id:12,url:chat},{id:13,url:v,openerTabId:10}]),[11,10]);assert.deepEqual(closableWorkerTabs(10,u,[{id:10,url:chat},{id:11,url:chat,openerTabId:10}],[11]),[10]);assert.deepEqual(closableWorkerTabs(10,u,[{id:10,url:'https://example.com'},{id:11,url:chat,openerTabId:99}]),[])});

test('清理只保护非目标收藏：加载期空快照即使报0也不允许覆盖其余岗位',()=>{
 assert.throws(()=>assertCleanupSnapshot({jobs:[],reportedCount:0,emptyConfirmed:true},[b]),/仍有 1 个未清理/);
 assert.throws(()=>assertCleanupSnapshot({jobs:[a],reportedCount:1},[b]),/仍有 1 个未清理/);
 assert.throws(()=>assertCleanupSnapshot({jobs:[b],reportedCount:2},[b]),/尚未完整/);
 const valid={jobs:[b],reportedCount:1};assert.equal(assertCleanupSnapshot(valid,[b]),valid);
 assert.equal(reconcileCleanup([a],assertCleanupSnapshot(valid,[b])).remaining.length,1);
});
test('真正清完全部目标时允许已确认空列表，新增非目标亦被保留',()=>{
 const empty={jobs:[],reportedCount:0,emptyConfirmed:true};assert.equal(assertCleanupSnapshot(empty,[]),empty);
 const c={url:'https://www.zhipin.com/job_detail/c.html',title:'丙',company:'丙公司'};
 const snapshot={jobs:[b,c],reportedCount:2};assert.equal(reconcileCleanup([a],assertCleanupSnapshot(snapshot,[b])).remaining.length,2);
});
