const number=(x,f,max)=>Number.isInteger(Number(x))&&Number(x)>=1&&Number(x)<=max?Number(x):f;
export const limitsOf=(v={})=>({daily:number(v.daily,100,100),company:number(v.company,1,20)});
const date=n=>new Date(n+8*3600000).toISOString().slice(0,10);
const company=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
export function usedToday(attempts,records,now=Date.now()){
 const map=new Map();
 for(const r of [...attempts,...records.filter(r=>['已完成','需要人工核对','失败','已发起沟通','图片已发送'].includes(r.stage))]){
  if(r.id&&Number.isFinite(r.time)&&date(r.time)===date(now))map.set(r.id,r);
 }
 return [...map.values()];
}
export function planJobs(jobs,attempts,records,raw,now=Date.now()){
 const limits=limitsOf(raw),used=usedToday(attempts,records,now), seen=new Set(used.map(r=>r.id)),counts=new Map();
 for(const r of used){const c=company(r.company);counts.set(c,(counts.get(c)||0)+1);}
 const completed=new Set(records.filter(r=>r.stage==='已完成').map(r=>r.id));
 const review=new Set(records.filter(r=>['需要人工核对','已发起沟通','图片已发送'].includes(r.stage)).map(r=>r.id));
 const allowed=[],skipped=[],queued=new Set();
 for(const j of jobs){
   if(!j.selected||queued.has(j.id))continue;queued.add(j.id);const c=company(j.company);
   const reason=completed.has(j.id)?'已完成，不重复':review.has(j.id)?'待人工核对':!c?'公司不明确':!seen.has(j.id)&&seen.size>=limits.daily?'每日数量已达上限':!seen.has(j.id)&&(counts.get(c)||0)>=limits.company?'同公司每日数量已达上限':'';
   if(reason){skipped.push({job:j,reason});continue;}
   allowed.push(j);if(!seen.has(j.id)){seen.add(j.id);counts.set(c,(counts.get(c)||0)+1);}
 }
 return {allowed,skipped,used:used.length,limits};
}
export function stopFor(reason){return /平台限制|验证码|安全验证|安全校验|请验证|登录|沟通.{0,12}上限|今日.{0,12}上限|操作过于频繁|封禁|账号异常|访问受限|权限被拒绝/.test(String(reason||''));}