// Retention applies only to the extension's local attempt/application history.
export const HISTORY_RETENTION_MS=30*24*60*60*1000;
export function pruneHistory(records,attempts,now=Date.now()){
 const cutoff=now-HISTORY_RETENTION_MS;
 const keep=r=>!Number.isFinite(r?.time)||r.time>=cutoff;
 const allRecords=Array.isArray(records)?records:[],allAttempts=Array.isArray(attempts)?attempts:[];
 const nextRecords=allRecords.filter(keep),nextAttempts=allAttempts.filter(keep);
 return {records:nextRecords,attempts:nextAttempts,removed:(allRecords.length-nextRecords.length)+(allAttempts.length-nextAttempts.length)};
}
