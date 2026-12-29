chrome.action.onClicked.addListener(async tab => {
  const base=chrome.runtime.getURL('dashboard.html');
  const all=await chrome.tabs.query({});
  const old=all.find(t=>t.url?.startsWith(base));
  if(old){await chrome.tabs.update(old.id,{active:true});return;}
  const url=base+(tab.id?'?source='+tab.id:'');
  await chrome.tabs.create({url});
});