chrome.action.onClicked.addListener(async tab => {
  const base=chrome.runtime.getURL('dashboard.html');
  const all=await chrome.tabs.query({});
  const old=all.find(t=>t.url?.startsWith(base));
  if(old){
    try{
      await chrome.tabs.update(old.id,{active:true});
      const win=await chrome.windows.get(old.windowId);
      if(win.state==='minimized')await chrome.windows.update(old.windowId,{state:'normal'});
      await chrome.windows.update(old.windowId,{focused:true});
      return;
    }catch(error){
      // Only create a new dashboard if the existing tab closed in the meantime.
      try{await chrome.tabs.get(old.id);}catch{ 
        const url=base+(tab.id?'?source='+tab.id:'');
        await chrome.tabs.create({url,windowId:tab.windowId});
        return;
      }
      throw error;
    }
  }
  const url=base+(tab.id?'?source='+tab.id:'');
  await chrome.tabs.create({url,windowId:tab.windowId});
});
