export const MAX_BATCH = 50;
export const STAGES = Object.freeze({
  PENDING:'待投递', OPENED:'已打开岗位', CHATTING:'已发起沟通', TEXT_SENT:'文字已发送',
  IMAGE_SENT:'图片已发送', COMPLETE:'已完成', NEEDS_REVIEW:'需要人工核对',
  FAILED:'失败', SKIPPED:'已跳过'
});
export function canonicalJobUrl(url) {
  try {
    const u = new URL(url, 'https://www.zhipin.com/');
    if (u.protocol !== 'https:' || u.hostname !== 'www.zhipin.com' || !/^\/job_detail\/[\w-]+\.html$/.test(u.pathname)) return null;
    return u.origin + u.pathname;
  } catch { return null; }
}
export function normalizeJobs(items) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).flatMap(item => {
    const raw = String(item?.url || '');
    const key = canonicalJobUrl(raw), title = String(item?.title || '').trim();
    if (!key || !title || seen.has(key)) return [];
    seen.add(key); 
    return [{id:key, url:new URL(raw,'https://www.zhipin.com/').href, title, company:String(item.company||'').trim(), recruiter:String(item.recruiter||'').trim(), selected:true}];
  });
}
export function freezeBatch(items, text, imageName, completedIds = []) {
  if (!String(text||'').trim()) throw new Error('请先填写招呼语');
  if (!imageName) throw new Error('请选择简历截图');
  const completed = new Set(completedIds);
  const jobs = normalizeJobs(items.filter(j=>j.selected===true)).filter(j=>!completed.has(j.id));
  if (!jobs.length) throw new Error('没有尚未完成的已选收藏岗位');
  if (jobs.length > MAX_BATCH) throw new Error('每批最多'+MAX_BATCH+'个岗位，请分批核对');
  return {jobs:jobs.map(j=>({...j,stage:STAGES.PENDING})),text:String(text).trim(),imageName:String(imageName)};
}
export function checkResult(evidence) {
  if (!evidence?.recipientVerified) return {stage:STAGES.NEEDS_REVIEW, reason:'招聘者或岗位尚未核实'};
  if (!evidence?.textDelivered) return {stage:STAGES.NEEDS_REVIEW, reason:'未确认招呼语真实发送'};
  if (!evidence?.imageDelivered) return {stage:STAGES.NEEDS_REVIEW, reason:'未确认简历截图真实发送'};
  return {stage:STAGES.COMPLETE, reason:'文字及截图均已确认发送'};
}
