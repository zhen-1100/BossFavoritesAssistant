import {canonicalJobUrl,normalizeJobs} from './core.mjs';
export function snapshotKey(r){
 if(!r||r.error||!Array.isArray(r.jobs))return null;
 const j=normalizeJobs(r.jobs);
 if(j.length!==r.jobs.length)return null;
 if(Number.isInteger(r.reportedCount)&&r.reportedCount>=0){
  if(r.reportedCount!==j.length)return null;
  if(!j.length&&!r.emptyConfirmed)return null;
 }else if(!j.length&&!r.emptyConfirmed)return null;
 return JSON.stringify(j.map(x=>x.id).sort());
}
export function reconcileCleanup(targets,snapshot){
 const key=snapshotKey(snapshot);
 if(key===null)throw new Error('收藏列表未完整加载，无法核实');
 const remaining=normalizeJobs(snapshot.jobs);
 const ids=new Set(remaining.map(j=>j.id));
 return {remaining,removed:targets.filter(j=>!ids.has(j.id)),still:targets.filter(j=>ids.has(j.id))};
}
export function closableWorkerTabs(jobTab,jobUrl,tabs,protectedIds=[]){
 const key=canonicalJobUrl(jobUrl),out=[],keep=new Set(protectedIds);
 const chat=t=>{try{const u=new URL(t.url);return u.origin==='https://www.zhipin.com'&&u.pathname==='/web/geek/chat'}catch{return false}};
 for(const t of tabs||[]){
  if(!Number.isInteger(t.id)||keep.has(t.id))continue;
  if(t.id===jobTab&&(chat(t)||key&&canonicalJobUrl(t.url)===key)){out.push(t.id);continue;}
  if(t.openerTabId===jobTab&&chat(t))out.push(t.id);
 }
 // Child before parent, so its ownership relationship is not lost.
 return out.sort((a,b)=>(a===jobTab?1:0)-(b===jobTab?1:0));
}

// A complete-looking transient zero or partial snapshot may appear during hydration.
export function assertCleanupSnapshot(snapshot,protectedJobs=[]){
 if(snapshot?.error)throw new Error(snapshot.error);
 if(snapshotKey(snapshot)===null)throw new Error('收藏列表尚未完整核实');
 const ids=new Set(normalizeJobs(snapshot.jobs).map(j=>j.id));
 const missing=[...new Set(protectedJobs.map(j=>canonicalJobUrl(j.url||j.id)).filter(Boolean))].filter(id=>!ids.has(id));
 if(missing.length)throw new Error('仍有 '+missing.length+' 个未清理岗位尚未在刷新结果中出现');
 return snapshot;
}
