import {test} from 'node:test';import assert from 'node:assert/strict';
import {eligibleRetry,recordStageOnError,makeExcel,canAutoCleanup} from './enhancements.mjs';
import {collectFavorites,firstFavoriteUrl} from './favorite-pagination.mjs';
import {STAGES} from './core.mjs';
const job=n=>({url:'https://www.zhipin.com/job_detail/j'+n+'.html?ka=personal_interest_job_'+n,title:'职位'+n,company:'公司'+n});
const page=(ids,count)=>({jobs:ids.map(job),reportedCount:count,emptyConfirmed:!ids.length&&count===0});
test('明确在图片发送前失败才允许一键重试；待核对和旧失败不自动重试',()=>{
 assert.equal(recordStageOnError(false),STAGES.FAILED);assert.equal(recordStageOnError(true),STAGES.NEEDS_REVIEW);
 assert.equal(eligibleRetry({stage:STAGES.FAILED,definitelyUnsent:true}),true);
 for(const x of [{stage:STAGES.FAILED},{stage:STAGES.COMPLETE,definitelyUnsent:true},{stage:STAGES.NEEDS_REVIEW,definitelyUnsent:true},null])assert.equal(eligibleRetry(x),false);
});
test('仅用户明确勾选且本批有成功岗位、未停止或受限才自动清理',()=>{
 assert.equal(canAutoCleanup(true,[job(1)],'',false),true);
 for(const [enabled,success,halt,stop] of [[false,[job(1)],'',false],[true,[],'',false],[true,[job(1)],'平台限制',false],[true,[job(1)],'',true]])assert.equal(canAutoCleanup(enabled,success,halt,stop),false);
});
test('Excel是真正xlsx且内容是字符串防止公式，无损中文与XML特殊字符',()=>{
 const bytes=makeExcel([{title:'=1+1',company:'甲&乙',stage:'已完成',reason:'<好>',time:0}]);
 const view=new DataView(bytes.buffer);assert.equal(view.getUint32(0,true),0x04034b50);
 let p=0,entries={};while(view.getUint32(p,true)===0x04034b50){const n=view.getUint16(p+26,true),extra=view.getUint16(p+28,true),size=view.getUint32(p+18,true),start=p+30;entries[new TextDecoder().decode(bytes.subarray(start,start+n))]=new TextDecoder().decode(bytes.subarray(start+n+extra,start+n+extra+size));p=start+n+extra+size;}
 assert.equal(Object.keys(entries).length,5);assert.match(entries['xl/worksheets/sheet1.xml'],/t="inlineStr"><is><t xml:space="preserve">=1\+1/);assert.match(entries['xl/worksheets/sheet1.xml'],/甲&amp;乙/);assert.match(entries['xl/worksheets/sheet1.xml'],/&lt;好&gt;/);
});
function fixture(views,count,options={}){
 let i=0,scrollCalls=0,nextCalls=0;return {read:async()=>page(views[i],count),inspect:async()=>({scrollable:options.scroll&&i<views.length-1,hasNext:!options.scroll&&i<views.length-1}),scroll:async()=>{scrollCalls++;if(options.scroll&&i<views.length-1){i++;return {moved:true}}return {moved:false}},next:async()=>{nextCalls++;if(!options.repeat)i++;return {advanced:true}},wait:async()=>{},stats:()=>({scrollCalls,nextCalls})};
}
test('现有单页完整收藏直接返回不翻页不滚动',async()=>{let a=fixture([[1,2,3]],3);let r=await collectFavorites(a);assert.equal(r.jobs.length,3);assert.deepEqual(a.stats(),{scrollCalls:0,nextCalls:0})});
test('分页三页有重叠时按岗位ID去重，核实总数后返回',async()=>{let a=fixture([[1,2],[2,3],[4,5]],5);let r=await collectFavorites(a);assert.equal(r.jobs.length,5);assert.equal(a.stats().nextCalls,2)});
test('滚动懒加载/虚拟列表跨视图去重',async()=>{let a=fixture([[1,2],[2,3],[3,4]],4,{scroll:true});assert.equal((await collectFavorites(a)).jobs.length,4);assert.equal(a.stats().nextCalls,0)});
test('不完整清单、重复页面、数量改变均不返回部分数据',async()=>{await assert.rejects(collectFavorites(fixture([[1,2]],4)),/仅核实/);await assert.rejects(collectFavorites(fixture([[1],[2]],2,{repeat:true})),/未变化/);let n=0;await assert.rejects(collectFavorites({read:async()=>page([1],++n===1?2:3),inspect:async()=>({}),scroll:async()=>({moved:false}),wait:async()=>{}}),/总数/);});
test('未知总数且官方无下一页时只返回稳定页，已确认空状态允许',async()=>{assert.equal((await collectFavorites(fixture([[1,2]],null))).jobs.length,2);assert.equal((await collectFavorites(fixture([[]],0))).emptyConfirmed,true)});
test('收藏页标准化保留类别并从第一页开始，拒绝其他路径',()=>{assert.equal(firstFavoriteUrl('https://www.zhipin.com/web/geek/recommend?tag=4&page=5&sub=1&tab=4'),'https://www.zhipin.com/web/geek/recommend?tab=4&sub=1&page=1&tag=4');assert.throws(()=>firstFavoriteUrl('https://www.zhipin.com/web/geek/chat'))});
