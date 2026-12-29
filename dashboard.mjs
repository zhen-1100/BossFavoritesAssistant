import {batchProgressState} from './batch-progress.mjs';
import {limitsOf,usedToday,planJobs,stopFor} from './queue-policy.mjs';
import {routeJob} from './job-routing.mjs';
import {snapshotKey,reconcileCleanup,closableWorkerTabs,assertCleanupSnapshot} from './workflow.mjs';
import {pageAction as legacyPageAction} from './legacy-adapter.mjs';
import {normalizeJobs,freezeBatch,checkResult,STAGES,canonicalJobUrl,MAX_BATCH} from './core.mjs';
import {readFavoritesDOM,pageAction,favoriteStepDOM} from './browser-adapter.mjs';
import {collectFavorites,firstFavoriteUrl} from './favorite-pagination.mjs';
import {eligibleRetry,recordStageOnError,makeExcel,canAutoCleanup} from './enhancements.mjs';
import {pruneHistory} from './history-retention.mjs';
const $=id=>document.getElementById(id), sourceTab=Number(new URLSearchParams(location.search).get('source'))||null;
let jobs=[],records=[],image=null,batch=null,working=false,stopRequested=false,previewUrl=null,selectedAll=false,attempts=[],limits=limitsOf(),skipRequested=false;
const testMode=!globalThis.chrome?.scripting;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const el=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e};
const completedIds=()=>records.filter(r=>r.stage===STAGES.COMPLETE).map(r=>r.id);
const reviewIds=()=>records.filter(r=>r.stage===STAGES.NEEDS_REVIEW).map(r=>r.id);
const available=j=>!completedIds().includes(j.id)&&!reviewIds().includes(j.id);
function showBatchProgress(total,completed,skipped,failed,ended=false){const p=batchProgressState(total,completed,skipped,failed,ended);const bar=document.getElementById('batchProgress');bar.max=p.max;bar.value=p.value;document.getElementById('progressText').textContent=p.text;} function status(message,error=false){$('status').textContent=message;$('status').style.color=error?'#a52f2a':'';}
function pruneLocalHistory(){const next=pruneHistory(records,attempts);if(next.removed){records=next.records;attempts=next.attempts;}return next.removed;}
async function persist(){if(!testMode){const expired=pruneLocalHistory();await chrome.storage.local.set({jobs:jobs.map(j=>({...j,url:j.id})),records,attempts,limits,greeting:$('greeting').value});if(expired)render();}}
let logRecords=null,logWorking=null;
function render(){
 const byId=new Map(records.map(r=>[r.id,r]));
 const done=new Set(records.filter(r=>r.stage===STAGES.COMPLETE).map(r=>r.id));
 const review=new Set(records.filter(r=>r.stage===STAGES.NEEDS_REVIEW).map(r=>r.id));
 const canSelect=j=>!done.has(j.id)&&!review.has(j.id);
 $('dailyUsage').textContent='今天已尝试 '+usedToday(attempts,records).length+' / '+limits.daily+'（本机记录）';
 $('dailyLimit').disabled=working;$('companyLimit').disabled=working;
 $('total').textContent=jobs.length;$('selected').textContent=jobs.filter(j=>j.selected&&canSelect(j)).length;
 $('completed').textContent=done.size;$('uncertain').textContent=review.size;
 $('autoCleanup').disabled=working;$('notifyBatch').disabled=working;$('retryFailed').disabled=working||!jobs.some(j=>eligibleRetry(byId.get(j.id)));$('prepare').disabled=working||!jobs.some(j=>j.selected&&canSelect(j));$('toggle').disabled=working||!jobs.length; $('cleanup').disabled=working||!jobs.some(j=>done.has(j.id));
 $('list').replaceChildren();
 if(!jobs.length)$('list').append(el('div','先打开 BOSS 的职位收藏，再点击「读取收藏」。','empty'));
 for(const job of jobs){const row=el('label',undefined,'row job-row'),check=el('input');check.type='checkbox';check.checked=job.selected&&canSelect(job);check.disabled=working||!canSelect(job);row.classList.toggle('selectable',!check.disabled);row.classList.toggle('selected',check.checked);check.setAttribute('aria-label','选择 '+job.title);check.onchange=()=>{job.selected=check.checked;render();persist()};const desc=el('div');desc.append(el('strong',job.title),el('small',job.company||'公司待核对'));const latest=byId.get(job.id);if(latest&&[STAGES.FAILED,STAGES.NEEDS_REVIEW,STAGES.SKIPPED].includes(latest.stage))desc.append(el('small',latest.reason||latest.stage,'reason'));const tag=el('span',latest?.stage===STAGES.COMPLETE?'已完成':latest&&[STAGES.FAILED,STAGES.NEEDS_REVIEW,STAGES.SKIPPED].includes(latest.stage)?latest.stage:'收藏','tag '+(latest?.stage===STAGES.COMPLETE?'ok':latest&&[STAGES.FAILED,STAGES.NEEDS_REVIEW].includes(latest.stage)?'warn':''));row.append(check,desc,tag);$('list').append(row)}
 if(logRecords===records&&logWorking===working)return;
 logRecords=records;logWorking=working;
 $('log').replaceChildren();if(!records.length)$('log').append(el('div','尚无记录','empty'));
 for(const r of [...records].reverse()){
  const row=el('div',undefined,'row'),desc=el('div');
  desc.append(el('strong',r.title),el('small',(r.company||'')+' · '+(r.reason||'')+' · '+new Date(r.time).toLocaleTimeString('zh-CN')));
  row.append(desc,el('span',r.stage,'tag '+(r.stage===STAGES.COMPLETE?'ok':'warn')));
  if(r.stage===STAGES.NEEDS_REVIEW&&!working){
   const mark=el('button','确认已投递','secondary');
   mark.onclick=async()=>{if(confirm('请确认 '+r.company+' · '+r.title+' 的真实BOSS聊天中，你的简历截图和招呼语均显示送达或已读。此操作只更新本地记录，不发送任何消息。')){await record(r,STAGES.COMPLETE,'本人已核对真实聊天图文均送达');jobs=jobs.map(j=>j.id===r.id?{...j,selected:false}:j);render();await persist();status('已更新记录，不会重复发送。');}};
   row.append(mark);
   const fail=el('button','确认投递失败','secondary');
   fail.onclick=async()=>{
     if(confirm('确认 '+r.company+' · '+r.title+' 本次未成功投递？只标记失败，不会发送消息、取消收藏或删除聊天。若已收到图文中的一项，请勿重复发送。')){
       await record(r,STAGES.FAILED,'本人核对后标记投递失败');
       jobs=jobs.map(j=>j.id===r.id?{...j,selected:false}:j);render();await persist();
       status('已标记投递失败，收藏保留。');
     }
   };
   row.append(fail);
  }
  $('log').append(row);
 }
}
async function execute(tabId,func,args=[]){const res=await chrome.scripting.executeScript({target:{tabId},func,args});return res[0]?.result||{error:'页面没有反馈'};}
async function favoriteTab(){
 const all=await chrome.tabs.query({url:'https://www.zhipin.com/web/geek/recommend*'});
 return all.find(t=>t.id===sourceTab&&new URL(t.url).searchParams.get('tab')==='4'&&new URL(t.url).searchParams.get('sub')==='1')||all.find(t=>new URL(t.url).searchParams.get('tab')==='4'&&new URL(t.url).searchParams.get('sub')==='1')||null;
}
$('scan').onclick=async()=>{
 if(working)return;
 if(testMode){status('本页为离线预览，只有安装扩展后才能读取真实收藏。',true);return}
 working=true;$('scan').disabled=true;render();
 try{let tab=await favoriteTab();if(!tab){await chrome.tabs.create({url:'https://www.zhipin.com/web/geek/recommend?tab=4&sub=1&page=1&tag=4'});status('已打开收藏页面，待加载后再次点击「读取收藏」。');return}
 await chrome.tabs.reload(tab.id).catch(()=>{}); const result=await readStableFavorites(tab.id,tab.url);
 if(result.error)throw new Error(result.error);
 const previous=new Map(jobs.map(j=>[j.id,j.selected]));
 jobs=normalizeJobs(result.jobs).map(j=>({...j,selected:!completedIds().includes(j.id)&&(previous.get(j.id)??false)}));
 render();await persist();status(jobs.length?'读取 '+jobs.length+' 个收藏岗位，请勾选要投递的岗位。':'已核实当前没有收藏岗位。');
 }catch(e){status('读取失败：'+e.message,true)}finally{working=false;$('scan').disabled=false;render();}
}
$('toggle').onclick=()=>{selectedAll=!jobs.filter(available).every(j=>j.selected);jobs.forEach(j=>{if(available(j))j.selected=selectedAll});render();persist();}
$('cleanup').onclick=()=>cleanupConfirmed(jobs.filter(j=>completedIds().includes(j.id)));
async function cleanupConfirmed(targets,preapproved=false){
 if(working||testMode)return;
 targets=targets.filter(j=>completedIds().includes(j.id));
 if(!targets.length)return;
 if(!preapproved&&!confirm('仅取消收藏以下确认完成的岗位，不删除聊天和投递记录：\n'+targets.map(j=>j.company+' · '+j.title).join('\n')+'\n确定清理？'))return;
 working=true;stopRequested=false;$('stop').hidden=false;$('scan').disabled=true;render();
 let worker=null,original=null,summary=null,halt='',refreshWarning='',attempted=new Set();
 const targetIds=new Set(targets.map(j=>j.id));
 let protectedJobs=jobs.filter(j=>!targetIds.has(j.id));
 const fallback='https://www.zhipin.com/web/geek/recommend?tab=4&sub=1&page=1&tag=4';
 let listUrl=fallback;
 try{
  original=await favoriteTab();listUrl=original?.url||fallback;
  worker=await openWorkTab(null,listUrl);
  const fresh=await readCleanupSnapshot(worker,listUrl,protectedJobs);
  const current=normalizeJobs(fresh.jobs);
  protectedJobs=normalizeJobs([...protectedJobs,...current.filter(j=>!targetIds.has(j.id))]);
  for(const target of targets){
   if(stopRequested)break;
   const job=current.find(x=>x.id===target.id);
   if(!job)continue; // Already absent from freshly verified list.
   status('正在取消收藏：'+job.title);
   try{
    worker=await openWorkTab(worker,job.url);
    if(stopRequested)break;
    const result=await execute(worker,pageAction,['removeFavorite',job]);
    if(result.clicked||result.alreadyRemoved||result.removed)attempted.add(job.id);
    if(stopFor(result.error)){halt=result.error;break;}
    // A click is never repeated based on a delayed detail-page label. Continue
    // other confirmed jobs, then verify the real list once at the end.
   }catch(e){if(stopFor(e.message)){halt=e.message;break;}}
  }
  status('正在刷新并核对真实收藏列表…');
  worker=await openWorkTab(worker,listUrl,true);
  let verified=await readCleanupSnapshot(worker,listUrl,protectedJobs);
  summary=reconcileCleanup(targets,verified);
  if(summary.still.some(j=>attempted.has(j.id))&&!halt){
   // Delayed server-side update: re-read, but never click Cancel again.
   await chrome.tabs.reload(worker).catch(()=>{});
   try{const again=await readCleanupSnapshot(worker,listUrl,protectedJobs);verified=again;summary=reconcileCleanup(targets,verified);}catch(e){refreshWarning=e.message;}
  }
  // Keep the current dashboard list visible until verification finishes.
  // Refresh the real Favorites tab even when all targets had already been removed.
  const live=original&&await chrome.tabs.get(original.id).catch(()=>null);
  if(live&&sameRoute(live.url,listUrl)){
   await chrome.tabs.reload(live.id).catch(()=>{});
   try{const refreshed=await readCleanupSnapshot(live.id,listUrl,protectedJobs);const liveSummary=reconcileCleanup(targets,refreshed);const liveIds=new Set(liveSummary.remaining.map(j=>j.id));if(summary.removed.some(j=>liveIds.has(j.id)))refreshWarning='官网仍显示已核实清掉的岗位';else{summary=liveSummary;refreshWarning='';}}catch(e){refreshWarning=e.message;}
  }
  applyImported(summary.remaining);await persist();
 }catch(e){halt=halt||e.message;}
 finally{
  if(worker)await chrome.tabs.remove(worker).catch(()=>{});
  working=false;$('scan').disabled=false;$('stop').hidden=true;render();
  if(summary){
   if(!summary.still.length)status('已核实 '+summary.removed.length+' 个已投递岗位不再收藏，剩余 '+summary.remaining.length+' 个。聊天及投递记录保留。'+(refreshWarning?' 官网刷新尚未核实，已保留核实过的列表。':''));
   else status('已核实取消收藏 '+summary.removed.length+' 个，仍保留 '+summary.still.length+' 个。'+(halt?' '+halt:'不重复点击，请稍后刷新核对。'),true);
  }else status('暂未核实清理结果：'+(halt||'收藏列表未加载')+'。原收藏列表已保留，不重复点击。',true);
 }
}

$('retryFailed').onclick=()=>{if(working||testMode)return;const retry=jobs.filter(j=>eligibleRetry(records.find(r=>r.id===j.id))).slice(0,MAX_BATCH);if(!retry.length){status('没有明确未发送的候选岗位。');return;}jobs.forEach(j=>{j.selected=retry.includes(j)});render();$('prepare').click();};
$('greeting').addEventListener('change',persist)
for(const key of ['dailyLimit','companyLimit'])$(key).onchange=async()=>{
 if(working)return;
 limits=limitsOf({daily:$('dailyLimit').value,company:$('companyLimit').value});$('dailyLimit').value=limits.daily;$('companyLimit').value=limits.company;render();await persist();
};
$('skip').onclick=()=>{if(working){skipRequested=true;status('已请求跳过，当前安全步骤结束后继续。');}};
function localImageDB(){
 return new Promise((resolve,reject)=>{let req=indexedDB.open('boss-favorite-local-image',1);req.onupgradeneeded=()=>req.result.createObjectStore('files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
}
async function imageStore(mode,file){
 let db=await localImageDB();
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction('files',mode==='get'?'readonly':'readwrite');const store=tx.objectStore('files');const req=mode==='get'?store.get('resume'):mode==='put'?store.put(file,'resume'):store.delete('resume');tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{db.close()}
}
let activeFile=null;
function resetPreview(){if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}image=null;activeFile=null;$('imagePreview').hidden=true;}
async function setImage(f){
 resetPreview();
 if(!f||!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>8*1024*1024)throw new Error('请选择8MB以内的 PNG/JPG/WebP 图片');
 const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(f)});
 activeFile=f;image={imageName:f.name,imageType:f.type,imageBase64:data.split(',')[1]};
 previewUrl=URL.createObjectURL(f);$('imagePreview').src=previewUrl;$('imagePreview').hidden=false;$('imageStatus').textContent=f.name+' · '+Math.round(f.size/1024)+' KB'+($('rememberImage').checked?' · 已选择记住':' · 本次使用');
}
$('resume').onchange=async()=>{const f=$('resume').files[0];if(!f)return;
 try{await setImage(f);if($('rememberImage').checked&&!testMode)await imageStore('put',f);}
 catch(e){$('imageStatus').textContent=e.message||'读取图片失败，请重新选择。';}
}
$('rememberImage').onchange=async()=>{if(testMode)return;try{if($('rememberImage').checked&&activeFile){await imageStore('put',activeFile);$('imageStatus').textContent=activeFile.name+' · 已保存在本机';}else if(!$('rememberImage').checked){await imageStore('delete');$('imageStatus').textContent=activeFile?activeFile.name+' · 本次使用':'尚未选择图片';}}catch(e){$('rememberImage').checked=false;$('imageStatus').textContent='无法保存图片，仍可仅本次选择使用。'}}
$('forgetImage').onclick=async()=>{try{if(!testMode)await imageStore('delete');resetPreview();$('resume').value='';$('rememberImage').checked=false;$('imageStatus').textContent='已清除插件保存的截图，原始文件未改动。';}catch(e){$('imageStatus').textContent='清除失败，请重试。'}}
$('prepare').onclick=()=>{
 if(working)return;
 if(!testMode&&pruneLocalHistory()){render();chrome.storage.local.set({records,attempts}).catch(e=>status('30天过期记录清理未保存：'+e.message,true));}
 if(testMode){status('离线预览不支持真实发送。',true);return}
 try{
   limits=limitsOf({daily:$('dailyLimit').value,company:$('companyLimit').value});
   const plan=planJobs(jobs,attempts,records,limits);
   if(!plan.allowed.length)throw new Error(plan.skipped.map(x=>x.job.title+'：'+x.reason).join('；')||'没有可投递岗位');
   batch=freezeBatch(plan.allowed,$('greeting').value,image?.imageName,completedIds());batch.skipped=plan.skipped;batch.autoCleanup=$('autoCleanup').checked;batch.notify=$('notifyBatch').checked;$('confirmText').textContent='将先发送图片，再发送招呼语至 '+batch.jobs.length+' 个已选岗位：'+batch.text+'；图片：'+batch.imageName+(batch.autoCleanup?'；本批结束后将自动取消收藏已确认图文均送达的岗位（不删除聊天及记录）':'');
 $('confirmJobs').replaceChildren(...batch.jobs.map(j=>el('p',j.company+' · '+j.title)),...batch.skipped.map(x=>el('small','跳过 '+x.job.company+'：'+x.reason)));
 $('confirm').showModal();
 }catch(e){status(e.message,true)}
}
$('cancel').onclick=()=>{$('confirm').close();batch=null}
$('stop').onclick=()=>{stopRequested=true;status('已请求停止，不再处理后续岗位。')}
async function record(job,stage,reason,definitelyUnsent=false){const item={id:job.id,title:job.title,company:job.company,stage,reason,time:Date.now(),...(definitelyUnsent?{definitelyUnsent:true}:{})};records=[...records.filter(r=>r.id!==job.id),item];render();await persist()}
function sameRoute(actual,target){
 try{
  const a=new URL(actual),b=new URL(target);
  if(a.origin!==b.origin||a.pathname!==b.pathname)return false;
  if(b.pathname==='/web/geek/recommend')return ['tab','sub','page','tag'].every(k=>!b.searchParams.has(k)||a.searchParams.get(k)===b.searchParams.get(k));
  return true;
 }catch{return false;}
}
async function openWorkTab(id,url,ignoreStop=false,onCreated=null){
 let t=id?await chrome.tabs.get(id).catch(()=>null):null;
 t=t?await chrome.tabs.update(t.id,{url,active:false}):await chrome.tabs.create({url,active:false});
 if(onCreated)onCreated(t.id);
 const started=Date.now();
 while(Date.now()-started<12000&&(ignoreStop||!stopRequested)){
   const current=await chrome.tabs.get(t.id);
   // The requested route is sufficient; query parameter order and redirects must not force a timeout.
   // The page adapter waits for the actual controls, not tracking assets or complete load.
   if(sameRoute(current.url,url)&&!current.pendingUrl)return t.id;
   await pause(150);
 }
 if(stopRequested&&!ignoreStop)return t.id;
 const current=await chrome.tabs.get(t.id);
 if(sameRoute(current.url,url))return t.id;
 throw new Error('目标页面未打开，请检查网络');
}
async function readLoadedFavorites(id,url){
 let temp=null;
 try{
  if(!id){temp=await openWorkTab(null,url);id=temp;}
  for(let n=0;n<25;n++){
   const r=await execute(id,readFavoritesDOM).catch(()=>null);
   if(r&&!r.error&&r.jobs&&r.jobs.length>0)return r;
   if(r?.emptyConfirmed)return r;
   await pause(200);
  }
  return {error:'未确认收藏清单已加载，请先打开并刷新「职位收藏」'};
 }finally{if(temp)await chrome.tabs.remove(temp).catch(()=>{});}
}
async function readStableFavorites(id,url,quiet=false){
 const first=firstFavoriteUrl(url);
 try{
  const tab=await chrome.tabs.get(id);
  if(!sameRoute(tab.url,first)){await openWorkTab(id,first,true);}
  const read=async()=>{
   let previous=null,stableSince=0;
   for(let n=0;n<45;n++){
    const r=await execute(id,readFavoritesDOM).catch(()=>null);
    const nav=await chrome.tabs.get(id).catch(()=>null);
    const key=r&&!r.error&&Array.isArray(r.jobs)&&nav?.status==='complete'&&firstFavoriteUrl(nav.url)===first?JSON.stringify([r.jobs.map(j=>canonicalJobUrl(j.url)),r.reportedCount,r.emptyConfirmed]):null;
    if(key!==null&&key===previous){if(r.jobs.length||(r.emptyConfirmed&&Date.now()-stableSince>=1500))return r;}
    else stableSince=Date.now();
    previous=key;await pause(250);
   }
   throw new Error('收藏页面尚未稳定加载');
  };
  return await collectFavorites({
   read,
   inspect:()=>execute(id,favoriteStepDOM,['inspect']),
   scroll:()=>execute(id,favoriteStepDOM,['scroll']),
   next:()=>execute(id,favoriteStepDOM,['next']),
   wait:pause,progress:(n,total)=>{if(!quiet)status('读取收藏：'+n+(Number.isInteger(total)?' / '+total:'')+' 个…')}
  });
 }catch(e){return {error:e.message||'未核实完整收藏列表，请稍后刷新'};}
}
async function readCleanupSnapshot(id,url,protectedJobs){
 let last='收藏列表尚未核实';
 // Re-read only; never repeat a cancellation click due to a delayed list.
 for(let n=0;n<4;n++){
  const snapshot=await readStableFavorites(id,url,true);
  try{return assertCleanupSnapshot(snapshot,protectedJobs);}
  catch(e){last=e.message;if(stopFor(last))break;}
  if(n<3)await pause(500);
 }
 throw new Error(last);
}
function applyImported(items){
 const previous=new Map(jobs.map(j=>[j.id,j.selected]));
 jobs=normalizeJobs(items).map(j=>({...j,selected:available(j)&&(previous.get(j.id)??false)}));
 render();
}
async function closeOwnedWorker(jobTab,jobUrl){
 if(!Number.isInteger(jobTab))return;
 try{
  const all=await chrome.tabs.query({});
  for(const id of closableWorkerTabs(jobTab,jobUrl,all,[sourceTab])){
   await chrome.tabs.remove(id).catch(()=>{});
  }
 }catch{}
}
async function waitForChatReady(chatId,info){
 // After a URL appears, BOSS still needs to render the conversation and the editor.
 // Probe only via read-only operations; never retry a send operation.
 const started=Date.now();let last='聊天页正在加载';
 while(Date.now()-started<20000&&!stopRequested&&!skipRequested){
   const tab=await chrome.tabs.get(chatId).catch(()=>null);
   if(!tab)throw new Error('聊天标签页已关闭，未发送任何内容');
   if(tab.url?.startsWith('https://www.zhipin.com/web/geek/chat')){
    const probe=await execute(chatId,legacyPageAction,['probeReady',{title:info.title,company:info.company,recruiter:info.recruiter}]).catch(()=>null);
    if(probe?.ready)return true;
    if(stopFor(probe?.error)||probe?.error==='岗位已下线或关闭')throw new Error(probe.error);
    if(probe?.reason)last=probe.reason;
   }
   await pause(250);
 }
 if(stopRequested||skipRequested)return false;
 throw new Error(last+'（等待20秒仍未就绪，未发送任何内容）');
}
async function getChatTab(jobTab,hasFallback){
 // Only the new tab opened by this job (or the same tab), never the user's other chats.
 for(let n=0;n<(hasFallback?6:20)&&!stopRequested&&!skipRequested;n++){
   const t=await chrome.tabs.get(jobTab).catch(()=>null);
   if(t?.url?.startsWith('https://www.zhipin.com/web/geek/chat'))return t.id;
   const children=(await chrome.tabs.query({url:'https://www.zhipin.com/web/geek/chat*'})).filter(t=>t.openerTabId===jobTab);
   if(children.length===1)return children[0].id;
   if(children.length>1)return null;
   await pause(400);
 }return null;
}
$('start').onclick=async()=>{
 $('confirm').close();if(working||!batch||!image||image.imageName!==batch.imageName)return;
 const approved=batch,approvedImage={...image};batch=null;working=true;stopRequested=false;skipRequested=false;
 $('stop').hidden=false;$('skip').hidden=false;$('scan').disabled=true;render();
 let completed=0,skipped=0,failed=0,definiteFailures=0,halt='',successful=[]; showBatchProgress(approved.jobs.length,0,0,0);
 try{
  for(const job of approved.jobs){
   if(stopRequested)break;skipRequested=false;
   const plan=planJobs([{...job,selected:true}],attempts,records,limits);
   if(!plan.allowed.length){skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);status(plan.skipped[0]?.reason||'已跳过',true);continue;}
   const info={...job,greeting:approved.text};let tabId,deliveryStarted=false;
   try{
    status('处理中：'+job.title);
    const tabIdReady=await openWorkTab(null,job.url,false,id=>{tabId=id;});tabId=tabIdReady;
    if(stopRequested)break;
    // Wait only for the real verified DOM, not unrelated network assets.
    let checked=null;
    for(let n=0;n<40&&!stopRequested&&!skipRequested;n++){
      checked=await execute(tabId,routeJob,['inspect',{...info,waitMs:0}]).catch(()=>null);
      if(checked?.verified||stopFor(checked?.error)||checked?.error==='岗位已下线或关闭')break;
      await pause(250);
    }
    if(stopRequested)break;
    if(!skipRequested&&!checked?.verified)throw new Error(checked?.error||'真实岗位未加载');
    if(skipRequested){await record(job,STAGES.SKIPPED,'本人跳过，未发送');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);continue;}
    attempts=[...attempts,{id:job.id,company:job.company,time:Date.now()}];await persist();
    const op=await execute(tabId,routeJob,['open',info]);
    if(!op.opened)throw new Error(op.error||'未确认进入沟通');
    if(stopRequested||skipRequested){await record(job,STAGES.SKIPPED,'本人停止或跳过，未发送图文');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopRequested)break;continue;}
    info.title=op.actualTitle;
    let chatId=op.existing?null:await getChatTab(tabId,!!op.chatUrl);
    if(!chatId&&!stopRequested&&!skipRequested&&op.chatUrl){
      status('按招聘者和公司定位官方消息会话：'+job.title);
      chatId=await openWorkTab(tabId,op.chatUrl);
      const selected=await execute(chatId,pageAction,['selectConversation',info]);
      if(!selected.selected)throw new Error(selected.error||'没有找到唯一招聘者会话，未发送内容');
    }
    if(!chatId){if(skipRequested){await record(job,STAGES.SKIPPED,'本人跳过，未发送图文');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);continue;}throw new Error('已点击沟通但没有唯一聊天窗口，未发送内容');}
    status('聊天页加载中：'+job.title);
    await record(job,STAGES.CHATTING,'已进入聊天，等待真实输入框');
    if(!await waitForChatReady(chatId,info)){await record(job,STAGES.SKIPPED,'本人停止或跳过，未发送图文');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopRequested)break;continue;}
    if(skipRequested||stopRequested){await record(job,STAGES.SKIPPED,'本人停止或跳过，未发送图文');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopRequested)break;continue;}
    status('正在发送简历图片：'+job.title);
    deliveryStarted=true;
    const imageRes=await execute(chatId,legacyPageAction,['sendImage',{...info,...approvedImage}]);
    if(!imageRes.imageDelivered){const reason=imageRes.error||'未确认图片送达，未发送招呼语';await record(job,STAGES.NEEDS_REVIEW,reason);failed++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopFor(reason)){halt=reason;break;}status('跳过当前岗位：'+reason,true);continue;}
    if(stopRequested||skipRequested){await record(job,STAGES.NEEDS_REVIEW,'图片已发送，用户停止或跳过，招呼语未发送');skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopRequested)break;continue;}
    status('图片已送达，正在发送招呼语：'+job.title);
    const textRes=await execute(chatId,legacyPageAction,['sendText',info]);
    const result=checkResult({recipientVerified:true,textDelivered:textRes.textDelivered===true,imageDelivered:true});
    if(result.stage===STAGES.COMPLETE)jobs=jobs.map(j=>j.id===job.id?{...j,selected:false}:j);
    await record(job,result.stage,textRes.error||result.reason);
    if(result.stage!==STAGES.COMPLETE){const reason=textRes.error||result.reason;failed++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopFor(reason)){halt=reason;break;}status('跳过当前岗位：'+reason,true);continue;}
    completed++;showBatchProgress(approved.jobs.length,completed,skipped,failed);successful.push(job);await closeOwnedWorker(tabId,job.url);await pause(600);
   }catch(err){const reason=err.message||'投递失败';if(reason==='岗位已下线或关闭'&&!deliveryStarted){await record(job,STAGES.SKIPPED,reason);skipped++;showBatchProgress(approved.jobs.length,completed,skipped,failed);status('跳过当前岗位：'+reason);continue;}await record(job,recordStageOnError(deliveryStarted),reason,!deliveryStarted);if(!deliveryStarted)definiteFailures++;failed++;showBatchProgress(approved.jobs.length,completed,skipped,failed);if(stopFor(reason)||stopRequested){halt=reason;break;}status('跳过当前岗位：'+reason,true);}
   finally{if(!deliveryStarted)await closeOwnedWorker(tabId,job.url);}
  }
 }finally{showBatchProgress(approved.jobs.length,completed,skipped,failed,true);working=false;skipRequested=false;$('skip').hidden=true;$('stop').hidden=true;$('scan').disabled=false;render();const summary='本次：完成 '+completed+'，跳过 '+skipped+'，失败 '+definiteFailures+'，待核对 '+(failed-definiteFailures)+(halt?'；整批停止：'+halt:stopRequested?'；已停止':'');status(summary,!!halt||failed>0);
 if(canAutoCleanup(approved.autoCleanup,successful,halt,stopRequested)){await cleanupConfirmed(successful,true);const clean=$('status').textContent;status(summary+'；'+clean,!!halt||failed>0||$('status').style.color!=='');}
 if(approved.notify&&chrome.notifications?.create){try{await chrome.notifications.create({type:'basic',iconUrl:chrome.runtime.getURL('notification.png'),title:'收藏投递助手',message:summary});}catch{/* 通知失败不影响投递 */}}
 }
}
$('export').onclick=()=>{const blob=new Blob([JSON.stringify(records.map(({id,...r})=>r),null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='投递记录.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
$('exportExcel').onclick=()=>{const blob=new Blob([makeExcel(records)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='投递记录.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
if(!testMode){
 const saved=await chrome.storage.local.get(['jobs','records','greeting','attempts','limits']);
 attempts=Array.isArray(saved.attempts)?saved.attempts:[];limits=limitsOf(saved.limits);
 $('dailyLimit').value=limits.daily;$('companyLimit').value=limits.company;
 // Fresh import required for sending; do not reuse stale URL parameters from storage.
 records=(Array.isArray(saved.records)?saved.records:[]).map(r=>[STAGES.PENDING,STAGES.OPENED,STAGES.CHATTING,STAGES.IMAGE_SENT].includes(r.stage)?{...r,stage:STAGES.NEEDS_REVIEW,reason:"上次未完成，先核对聊天："+r.reason}:r).map(r=>r.stage===STAGES.NEEDS_REVIEW&&['岗位标题或公司未核实','已点击沟通但没有唯一聊天窗口，未发送内容','缺少已收藏岗位的招聘者信息'].includes(r.reason)?{...r,stage:STAGES.FAILED,reason:"原记录确认未发送图文；修复后可重新预览并确认",definitelyUnsent:true}:r);$('greeting').value=saved.greeting||'';
 if(pruneLocalHistory()){try{await chrome.storage.local.set({records,attempts});}catch(e){status('30天过期记录清理未保存：'+e.message,true);}}
 try{const f=await imageStore('get');if(f){$('rememberImage').checked=true;await setImage(f);}}catch(e){$('imageStatus').textContent='无法读取已保存截图，请重新选择。';}
}
render();
