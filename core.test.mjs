import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalJobUrl,normalizeJobs,freezeBatch,checkResult,STAGES,MAX_BATCH} from './core.mjs';
const a={url:'https://www.zhipin.com/job_detail/abc.html?foo=1',title:'示例岗位',company:'示例公司',selected:true};
test('识别官方岗位并拒绝外域及伪造链接',()=>{
 assert.equal(canonicalJobUrl(a.url),'https://www.zhipin.com/job_detail/abc.html');
 for(const u of ['https://evil.com/job_detail/abc.html','https://www.zhipin.com.evil.com/job_detail/abc.html','javascript:alert(1)','https://www.zhipin.com/web/geek/chat']) assert.equal(canonicalJobUrl(u),null);
});
test('去重且保留原始岗位参数',()=>{const j=normalizeJobs([a,{...a,url:'https://www.zhipin.com/job_detail/abc.html?foo=2'}]);assert.equal(j.length,1);assert.equal(j[0].url,a.url)});
test('只有标记选中的岗位进入确认批次',()=>{assert.equal(freezeBatch([a,{...a,url:'https://www.zhipin.com/job_detail/bcd.html',selected:false}],'您好','简历.png').jobs.length,1)});
test('无文字或简历截图不得开始',()=>{assert.throws(()=>freezeBatch([a],'','简历.png'));assert.throws(()=>freezeBatch([a],'您好',''))});
test('不重复投递已完成岗位',()=>{assert.throws(()=>freezeBatch([a],'您好','简历.png',[canonicalJobUrl(a.url)]))});
test('空沟通不计成功、只发文字不计成功、双发送凭证才成功',()=>{assert.equal(checkResult({recipientVerified:true}).stage,STAGES.NEEDS_REVIEW);assert.equal(checkResult({recipientVerified:true,textDelivered:true}).stage,STAGES.NEEDS_REVIEW);assert.equal(checkResult({recipientVerified:true,textDelivered:true,imageDelivered:true}).stage,STAGES.COMPLETE);assert.equal(checkResult({recipientVerified:false,textDelivered:true,imageDelivered:true}).stage,STAGES.NEEDS_REVIEW)});

test('允许50个独立选中岗位，拒绝51个',()=>{
 const make=n=>Array.from({length:n},(_,i)=>({...a,url:'https://www.zhipin.com/job_detail/test'+i+'.html'}));
 assert.equal(MAX_BATCH,50);
 assert.equal(freezeBatch(make(50),'您好','简历.png').jobs.length,50);
 assert.throws(()=>freezeBatch(make(51),'您好','简历.png'),/50/);
});