const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process'),{pathToFileURL}=require('url');
(async()=>{const {pageAction}=await import('./legacy-adapter.mjs');const {routeJob}=await import('./job-routing.mjs');const {stopFor}=await import('./queue-policy.mjs');
const root=process.env.BOSS_TEST_ROOT;if(!root)throw Error("请通过 npm test 启动测试");const html=path.join(root,'audit.html');
const data={imageName:'mock.png',imageType:'image/png',imageBase64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvL0AAAAASUVORK5CYII=',greeting:'测试招呼语',title:'AI实习生',company:'模拟公司',recruiter:'张女士'};
const body='<!doctype html><meta charset="utf-8"><style>body{font-family:sans-serif;margin:0}.chat{position:absolute;left:360px;width:700px;top:0}.head{height:100px;padding:20px}.messages{height:250px;padding:20px}.message{width:300px;min-height:30px}.editor{border:1px solid gray;min-height:60px}.picture{width:100px;height:80px}</style><div class="chat"><div class="head"><p id="person">张女士</p><p id="company">模拟公司</p><p>AI实习生</p></div><div id="messages" class="messages"></div><div class="controls"><div title="发送图片"><input type="file" accept="" id="pic"></div><div id="chat-input" class="editor" contenteditable="true"></div><button id="send">发送</button></div></div><pre id="result">RUNNING</pre>';
const script='const info='+JSON.stringify(data)+';const legacy=new Function("location","return ("+'+JSON.stringify(pageAction.toString())+'+")")({href:"https://www.zhipin.com/web/geek/chat"});const route=new Function("location","return ("+'+JSON.stringify(routeJob.toString())+'+")")({href:"https://www.zhipin.com/job_detail/test.html"});'+`
const ed=document.getElementById('chat-input'),msgs=document.getElementById('messages'),pic=document.getElementById('pic'),person=document.getElementById('person');let clicks=[],receipt='送达';
document.getElementById('send').onclick=()=>{clicks.push('text');const d=document.createElement('div');d.className='message';const t=document.createElement('span');t.textContent=ed.innerText;const s=document.createElement('span');s.textContent=receipt;d.append(t,s);msgs.append(d);ed.textContent=''};
pic.onchange=e=>{clicks.push('image');const d=document.createElement('div');d.className='message';const img=new Image;img.className='picture';img.src=URL.createObjectURL(e.target.files[0]);const s=document.createElement('span');s.textContent=receipt;d.append(img,s);msgs.append(d)};
function reset(old='',next='送达',who='张女士'){msgs.innerHTML=old;ed.textContent='';receipt=next;person.textContent=who;clicks=[];}
async function run(){
const r={};
reset();r.correctReady=await legacy('probeReady',info);r.goodImage=await legacy('sendImage',info);r.goodText=await legacy('sendText',info);r.goodClicks=[...clicks];
reset('', '送达','李先生');r.wrongRecruiterReady=await legacy('probeReady',info);r.wrongRecruiterImage=await legacy('sendImage',info);r.wrongRecruiterClicks=[...clicks];
reset();r.badCompany=await legacy('sendImage',{...info,company:'其他公司'});r.badCompanyClicks=[...clicks];r.badJob=await legacy('sendImage',{...info,title:'其他岗位'});r.badJobClicks=[...clicks];
reset('<div class="message">历史消息 已读</div>','发送中');r.pendingImage=await legacy('sendImage',info);r.pendingImageClicks=[...clicks];r.pendingImageDOM=msgs.innerText;
reset('<div class="message">历史消息 已读</div>','发送中');r.pendingText=await legacy('sendText',info);r.pendingTextClicks=[...clicks];r.pendingTextDOM=msgs.innerText;
reset('<div class="message"><span>'+info.greeting+'</span><span>未送达</span></div>');r.failedText=await legacy('sendText',info);r.failedTextClicks=[...clicks];
reset('','未送达');r.failedImage=await legacy('sendImage',info);r.failedImageClicks=[...clicks];
reset('','发送中');r.noOldPendingImage=await legacy('sendImage',info);
reset('','发送中');r.noOldPendingText=await legacy('sendText',info);
document.body.insertAdjacentHTML('beforeend','<p>该职位已下线</p>');r.closedRoute=await route('inspect',{...info,url:'https://www.zhipin.com/job_detail/test.html',waitMs:0});
document.getElementById('result').textContent='AUDIT:'+JSON.stringify(r);
}
run().catch(e=>document.getElementById('result').textContent='ERROR:'+e.stack);
`;
fs.writeFileSync(html,body+'<script>'+script+'</script>','utf8');
const out=spawnSync('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--disable-gpu','--disable-background-networking','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+path.join(root,'receipt-regression-profile'),'--window-size=1200,800','--virtual-time-budget=60000','--dump-dom',pathToFileURL(html).href],{encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:4*1024*1024});
const m=out.stdout?.match(/<pre id="result">AUDIT:([^<]+)<\/pre>/);if(!m)throw Error(out.stdout?.match(/<pre id="result">[^<]+<\/pre>/)?.[0]||out.error?.message||'no result');const r=JSON.parse(m[1]);r.closedStopsBatch=stopFor(r.closedRoute.error);r.ordinaryFailureStopsBatch=stopFor('未找到当前岗位');console.log(JSON.stringify(r,null,2));const a=require('assert/strict');a.equal(r.correctReady.ready,true);a.equal(r.goodImage.imageDelivered,true);a.equal(r.goodText.textDelivered,true);a.equal(r.wrongRecruiterReady.ready,false);a.ok(r.wrongRecruiterImage.error);a.deepEqual(r.wrongRecruiterClicks,[]);for(const k of ['pendingImage','pendingText','failedText','failedImage','noOldPendingImage','noOldPendingText'])a.ok(r[k].error,k);a.equal(r.closedStopsBatch,false);a.equal(r.ordinaryFailureStopsBatch,false);})().catch(e=>{console.error(e);process.exitCode=1});