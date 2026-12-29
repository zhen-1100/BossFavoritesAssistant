import {normalizeJobs,canonicalJobUrl} from './core.mjs';
export function firstFavoriteUrl(raw){
 const u=new URL(raw);
 if(u.origin!=='https://www.zhipin.com'||u.pathname!=='/web/geek/recommend'||u.searchParams.get('tab')!=='4'||u.searchParams.get('sub')!=='1')throw new Error('不在职位收藏页面');
 return u.origin+u.pathname+'?tab=4&sub=1&page=1&tag='+encodeURIComponent(u.searchParams.get('tag')||'4');
}
const signature=r=>JSON.stringify((r.jobs||[]).map(j=>canonicalJobUrl(j.url)).filter(Boolean));
export async function collectFavorites({read,inspect,scroll,next,wait,progress=()=>{}}){
 const jobs=new Map();let expected=null,visited=new Set(),round=0,idle=0;
 const ingest=r=>{
  if(!r||r.error||!Array.isArray(r.jobs))throw new Error(r?.error||'收藏列表未就绪');
  if(Number.isInteger(r.reportedCount)&&r.reportedCount>=0){if(expected!==null&&expected!==r.reportedCount)throw new Error('收藏总数在读取期间发生变化，请刷新再读');expected=r.reportedCount;}
  for(const j of normalizeJobs(r.jobs))if(!jobs.has(j.id))jobs.set(j.id,j);
  if(expected!==null&&jobs.size>expected)throw new Error('收藏数量不一致，未导入部分数据');
  progress(jobs.size,expected);
 };
 const finish=()=>({jobs:[...jobs.values()],reportedCount:expected,emptyConfirmed:expected===0});
 let current=await read();
 if(current.emptyConfirmed&&current.jobs.length===0&&(!Number.isInteger(current.reportedCount)||current.reportedCount===0)){ingest(current);return {jobs:[],reportedCount:0,emptyConfirmed:true}}
 ingest(current);
 while(round++<150){
  if(expected!==null&&jobs.size===expected)return finish();
  const state=await inspect();
  if(state?.error)throw new Error(state.error);
  if(!state)throw new Error('收藏分页控件未核实');
  const before=jobs.size;
  if(state.scrollable||idle<2){
   const moved=await scroll();
   if(moved?.error)throw new Error(moved.error);
   await wait(500);
   current=await read();ingest(current);
   if(expected!==null&&jobs.size===expected)return finish();
   if(jobs.size!==before||moved?.moved){idle=0;continue;}
   idle++;
   if(idle<2)continue;
  }
  if(state.ambiguous)throw new Error('收藏分页按钮不唯一；未导入部分清单');
  if(state.hasNext){
   const key=signature(current);
   if(visited.has(key))throw new Error('收藏翻页没有取得新页面');
   visited.add(key);
   const result=await next();
   if(!result?.advanced)throw new Error(result?.error||'收藏下一页未能打开');
   let changed=false;
   for(let i=0;i<12;i++){await wait(450);current=await read();if(signature(current)!==key){changed=true;break;}}
   if(!changed)throw new Error('收藏翻页后内容未变化，请刷新再读');
   ingest(current);idle=0;continue;
  }
  if(expected!==null)throw new Error('仅核实 '+jobs.size+' / '+expected+' 个收藏，未导入部分清单');
  if(jobs.size===0)throw new Error('未确认空收藏');
  return finish();
 }
 throw new Error('收藏未完整核实（读取次数上限），未导入部分清单');
}
