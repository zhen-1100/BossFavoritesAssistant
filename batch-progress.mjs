export function batchProgressState(total, completed=0, skipped=0, failed=0, ended=false) {
  const count = Math.max(0, Math.trunc(Number(total)||0));
  const processed = Math.min(count, Math.max(0, completed+skipped+failed));
  const percent = count ? Math.floor(processed/count*100) : 0;
  const suffix = ended && processed < count ? ' · 已停止' : '';
  return {max:count||1,value:processed,text:count ? processed+' / '+count+' · '+percent+'%'+suffix : '等待投递'};
}