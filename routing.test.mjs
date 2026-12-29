import {test} from 'node:test';import assert from 'node:assert/strict';import {routeJob} from './job-routing.mjs';
function fixture({title='ai应用开发工程师',company='模拟科技公司',label='立即沟通',path='abc',blocked=false}={}){
 const node=(text,top)=>({innerText:text,getClientRects:()=>[{}],getBoundingClientRect:()=>({top,left:400,width:100,height:30}),getAttribute:()=>null});
 let clicks=0;const body={innerText:blocked?'操作过于频繁':'真实岗位'},b=node(label,100);b.click=()=>clicks++;
 const h=node(title,100),c=node(company,100),link={...node('消息',0),href:'https://www.zhipin.com/web/geek/chat'};
 h.parentElement={parentElement:body,querySelectorAll:()=>[b]};
 globalThis.location={href:'https://www.zhipin.com/job_detail/'+path+'.html'};globalThis.document={body,querySelectorAll:s=>s==='h1,h2,h3'?[h]:s==='a[href*="/gongsi/"]'?[c]:s==='a[href]'?[link]:[]};globalThis.getComputedStyle=()=>({visibility:'visible',display:'block'});
 return {get clicks(){return clicks},job:{url:'https://www.zhipin.com/job_detail/abc.html',title:'ai应用开发工程师(实习)',company:'模拟科技公司',waitMs:0}};
}
test('详情缺少收藏实习标签时验证标题与实际公司，不发送',async()=>{const f=fixture();const r=await routeJob('inspect',f.job);assert.equal(r.verified,true);assert.equal(r.actualTitle,'ai应用开发工程师');assert.equal(f.clicks,0)});
test('真实立即沟通仅点击一次，保留官方消息路径',async()=>{const f=fixture();const r=await routeJob('open',f.job);assert.equal(r.opened,true);assert.equal(r.chatUrl,'https://www.zhipin.com/web/geek/chat');assert.equal(f.clicks,1)});
test('已经沟通的联系人直接使用官方消息入口，不重复点击',async()=>{const f=fixture({label:'继续沟通'});const r=await routeJob('open',f.job);assert.equal(r.existing,true);assert.equal(f.clicks,0)});
test('不匹配地址、公司、其他职位及平台限制全部拒绝',async()=>{for(const x of [{path:'xyz'},{company:'其他公司'},{title:'其他职位'},{blocked:true}]){const f=fixture(x);assert.ok((await routeJob('open',f.job)).error);assert.equal(f.clicks,0)}});
test('职位下线与账号频率限制独立分类',async()=>{const f=fixture();document.body.innerText='该职位已下线';assert.equal((await routeJob('inspect',f.job)).error,'岗位已下线或关闭');assert.equal(f.clicks,0);document.body.innerText='该职位已下线 操作过于频繁';assert.match((await routeJob('inspect',f.job)).error,/平台限制/);assert.equal(f.clicks,0)});
