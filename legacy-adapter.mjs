// All interaction uses ordinary rendered site controls. No private API/token access.
export function readFavoritesDOM() {
  const normalize = s=>String(s||'').replace(/\s+/g,' ').trim();
  const url = new URL(location.href);
  if (url.origin!=='https://www.zhipin.com' || url.pathname!=='/web/geek/recommend' || url.searchParams.get('tab')!=='4' || url.searchParams.get('sub')!=='1') return {error:'请先打开个人主页 → 感兴趣 → 职位收藏'};
  const visible = e=>!!(e.getClientRects().length && getComputedStyle(e).visibility!=='hidden');
  const jobs=[];
  for(const a of document.querySelectorAll('a[href*="/job_detail/"]')){
    if(!visible(a)) continue;
    let link;try{link=new URL(a.href)}catch{continue}
    if(!/^personal_interest_job_/.test(link.searchParams.get('ka')||''))continue;
    let card=a.parentElement,company='',recruiter='';
    for(let i=0;card&&i<6;i++,card=card.parentElement){
      const companies=[...card.querySelectorAll('a[href*="/gongsi/"]')].filter(visible);
      if(companies.length===1){company=normalize(companies[0].innerText);const h=card.querySelector('h3');recruiter=normalize(h?.innerText);break;}
    }
    const title=normalize(a.innerText).split(/\s*\[/)[0].trim();
    if(title&&company)jobs.push({url:link.href,title,company,recruiter});
  }
  return {jobs,sourceUrl:url.href};
}

// Serialized by chrome.scripting; keep all page context inside the function.
export async function pageAction(command, payload) {
  const text=e=>String(e?.innerText||e?.textContent||'').replace(/\s+/g,' ').trim();
  const compact=s=>String(s||'').replace(/\s+/g,'').trim();
  const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
  const exact=(root,labels,selector='button,a,[role=button]')=>[...root.querySelectorAll(selector)].filter(e=>visible(e)&&labels.includes(text(e))&&!e.disabled&&e.getAttribute('aria-disabled')!=='true');
  const current=new URL(location.href);
  if(current.origin!=='https://www.zhipin.com')return {error:'不在BOSS官方站点'};
  const restriction=()=>{const t=document.body.innerText||'';if(/操作过于频繁|今日沟通.*上限|请完成安全验证|请进行安全验证|请登录后|账号异常|访问受限|封禁/.test(t))return '平台限制或需要验证，已停止。';if(/该职位已下线|职位已关闭/.test(t))return '岗位已下线或关闭';return '';};
  const blocked=()=>!!restriction();
  if(blocked())return {error:restriction()};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  if(command==='removeFavorite'){
    if(current.pathname!==new URL(payload.url).pathname)return {error:'岗位地址不匹配'};
    const title=compact(payload.title), company=compact(payload.company);
    const heading=[...document.querySelectorAll('h1,h2,h3')].find(e=>visible(e)&&compact(text(e)).includes(title));
    if(!title||!company||!heading||!compact(document.body.innerText).includes(company))return {error:'无法核实岗位及公司'};
    const saved=exact(document,['已收藏','取消收藏']);
    if(saved.length!==1)return {error:'未找到唯一「已收藏/取消收藏」按钮，需人工核对'};
    saved[0].click();
    for(let n=0;n<14;n++){
      await wait(250);
      if(blocked())return {error:'平台限制，已停止清理'};
      if(exact(document,['收藏']).length===1&&exact(document,['已收藏','取消收藏']).length===0)return {removed:true};
    }
    return {error:'未核实取消收藏成功，可能需要页面确认；已停止'};
  }
  if(command==='openChat'){
    if(current.pathname!==new URL(payload.url).pathname)return {error:'岗位地址未匹配'};
    const title=compact(payload.title), company=compact(payload.company);
    if(!title||!company)return {error:'岗位信息不完整'};
    const heading=[...document.querySelectorAll('h1,h2,h3')].find(e=>visible(e)&&compact(text(e)).includes(title));
    if(!heading || !compact(document.body.innerText).includes(company))return {error:'岗位标题或公司未核实'};
    const btns=exact(document,['立即沟通','继续沟通','正在沟通']);
    if(btns.length!==1)return {error:'无法唯一确定沟通按钮'};
    btns[0].click();return {opened:true};
  }
  if(current.pathname!=='/web/geek/chat')return {error:'未进入真实聊天页'};
  const findEditor=()=>{
    const root=document.querySelector('#chat-input');
    const selector='[contenteditable]:not([contenteditable="false"]),textarea';
    if(!root||!visible(root))return null;
    if(root.matches(selector))return root;
    const matches=[...root.querySelectorAll(selector)].filter(visible);
    return matches.length===1?matches[0]:null;
  };
  let editor=findEditor();
  if(!editor&&command==='probeReady')return {ready:false,reason:'聊天输入框仍在加载'};
  const until=Date.now()+5000;
  while(!editor&&Date.now()<until){
    await wait(200);
    if(blocked()||new URL(location.href).pathname!=='/web/geek/chat')return {error:restriction()||'聊天页变化，需核对'};
    editor=findEditor();
  }
  if(!editor)return {error:'聊天输入框尚未加载'};
  const area=editor.getBoundingClientRect();
  // Verify the right-hand conversation, not the left contact list.
  const headerLeaves=()=>[...document.querySelectorAll('body *')].filter(e=>e.childElementCount===0&&visible(e)&&e.getBoundingClientRect().left>=area.left-35&&e.getBoundingClientRect().top<Math.min(area.top,280));
  // Favorite cards may append a recruiter role. Strip only recognizable role suffixes, not arbitrary name prefixes.
  const nameKey=v=>{const raw=String(v||'').normalize('NFKC').trim();const first=raw.split(/[\s·|｜]/)[0]||'';return compact(first).replace(/(?:HR(?:BP|人事主管|招聘)?|招聘HR|人事主管|人事经理|人事专员|人事|招聘经理|招聘专员|招聘者|招聘顾问|总经理|行政人事经理|产品总监|技术专家|公司负责人|负责人|经理|CEO|创始人|老板)$/i,'');};
  const identity=()=>{const leaves=headerLeaves(),s=compact(leaves.map(text).join(' '));const rawName=String(payload.recruiter||'').normalize('NFKC').trim();const honorific=rawName.match(/^([\p{Script=Han}]{1,3}?(?:先生|女士|小姐|老师))/u);const name=honorific?honorific[1]:nameKey(rawName);if(name.length<2||compact(payload.title).length<2||compact(payload.company).length<2||!s.includes(compact(payload.title))||!s.includes(compact(payload.company)))return false;
    // Require the visible recruiter name as its own header leaf, or an exact name+known-role pair.
    return leaves.some(e=>nameKey(text(e))===name&&e.getBoundingClientRect().top<Math.min(area.top,180));
  };
  if(!identity()){
    if(command==='probeReady')return {ready:false,reason:'正在等待招聘者、职位与公司三项信息'};
    return {error:'当前对话的招聘者、职位和公司未同时匹配，需人工核对'};
  }
  // Find the image input within the verified conversation composer rather than
  // depending on accept="image/*" or a particular tooltip attribute.
  // BOSS can use an invisible file input, including empty or wildcard accept.
  const describeFile=e=>{
    const attrs=['title','aria-label','data-title','data-tooltip','data-original-title','class','id'];
    let p=e,labels='';
    for(let i=0;i<4&&p&&p!==document.body;i++,p=p.parentElement){
      labels+=' '+attrs.map(k=>p.getAttribute?.(k)||'').join(' ');
    }
    const accept=String(e.getAttribute?.('accept')||e.accept||'').toLowerCase();
    const imageAccept=/image|\.png|\.jpe?g|\.webp|\.gif|\.bmp/.test(accept);
    const anyAccept=!accept||accept==='*'||accept==='*/*';
    const imageLabel=/发送图片|图片|相册|照片|send[-_ ]?image|image[-_ ]?upload|upload[-_ ]?image|picture/i.test(labels);
    const attachment=/附件简历|发简历|求简历|attachment|\.pdf|\.docx?/.test(labels+' '+accept)&&!imageAccept;
    return {e,explicit:imageAccept||imageLabel,compatible:imageAccept||anyAccept,attachment};
  };
  const findPhotoInput=()=>{
    // The toolbar is a sibling of #chat-input on the real page. Walk only
    // its local composer containers; all permitted fallbacks still require uniqueness.
    for(let p=editor,i=0;p&&p!==document.body&&i<8;i++,p=p.parentElement){
      const r=p.getBoundingClientRect();
      if(r.height>500)break;
      const candidates=[...p.querySelectorAll('input[type=file]')].filter(e=>!e.disabled&&e.getAttribute('aria-disabled')!=='true').map(describeFile);
      if(!candidates.length)continue;
      const usable=candidates.filter(x=>x.compatible&&!x.attachment);
      const explicit=usable.filter(x=>x.explicit);
      if(explicit.length===1)return {input:explicit[0].e,method:'图片类型或按钮标识',count:candidates.length};
      if(explicit.length>1)return {count:candidates.length,error:'图片输入控件不唯一'};
      if(usable.length===1&&candidates.length===1)return {input:usable[0].e,method:'当前聊天编辑区的唯一文件控件',count:1};
      return {count:candidates.length,error:'文件输入控件存在歧义'};
    }
    return {count:0,error:'聊天工具栏尚未出现图片输入控件'};
  };
  let controls=editor;for(let i=0;i<7 && controls;i++,controls=controls.parentElement){if(exact(controls,['发送'],'button,[role=button],a').length===1)break;}
  if(!controls)return {error:'发送按钮不可用'};
  const send=()=>exact(controls,['发送'],'button,[role=button],a');
  if(command==='probeReady'){
    const image=findPhotoInput();
    if(!image.input)return {ready:false,reason:image.error,editor:true,companyMatches:true,photoInputs:image.count};
    if(send().length!==1)return {ready:false,reason:'发送按钮尚未就绪',editor:true,companyMatches:true,photoInputs:image.count};
    return {ready:true,editor:true,companyMatches:true,photoInputs:image.count,photoMethod:image.method};
  }
  const inMessages=e=>visible(e)&&e.getBoundingClientRect().left>=area.left-25&&e.getBoundingClientRect().top<area.top&&e.closest('#chat-input')===null;
  const statusKey=v=>compact(v).replace(/^[\[【（(]|[\]】）)]$/g,'');
  const positive=v=>/^(送达|已送达|已读)$/.test(statusKey(v));
  const negative=v=>/^(发送中|未送达|发送失败|未发送|发送异常|发送错误|重试|发送失败请重试)$/.test(statusKey(v));
  const timeLabel=v=>/^(?:\d{1,2}:\d{2}(?::\d{2})?|今天|昨天|前天)$/.test(statusKey(v));
  const leafText=p=>[...p.querySelectorAll('*')].filter(e=>e.childElementCount===0&&visible(e)&&text(e));
  const messageImages=p=>[...p.querySelectorAll('img')].filter(e=>visible(e)&&e.getBoundingClientRect().width>50);
  // Accept a receipt only within the smallest unambiguous single-message container.
  // Old sibling messages or status-only ancestors cannot certify a new bubble.
  const receiptFor=(target,isImage)=>{
    for(let p=target.parentElement,k=0;k<5&&p&&p!==document.body;k++,p=p.parentElement){
      const box=p.getBoundingClientRect();if(box.width>area.width+30||box.top>=area.top)break;
      const leaves=leafText(p);const other=leaves.filter(e=>e!==target&&!target.contains(e));
      if(other.some(e=>negative(text(e))))return false;
      const content=other.filter(e=>!positive(text(e))&&!timeLabel(text(e)));
      const pics=messageImages(p);
      if(content.length||pics.some(i=>i!==target))return false;
      if(isImage&&pics.length!==1)return false;
      const acks=other.filter(e=>positive(text(e)));
      if(acks.length===1){const r=acks[0].getBoundingClientRect(),t=target.getBoundingClientRect();if(r.top>t.bottom+30||r.bottom<t.top-30)return false;return true;}
      if(acks.length>1)return false; if(p.tagName==="LI"||p.getAttribute?.("role")==="listitem")return false;
    }
    return false;
  };
  const matchingText=()=>[...document.querySelectorAll('body *')].filter(e=>e.childElementCount===0&&inMessages(e)&&compact(text(e))===compact(payload.greeting));
  const outgoingText=()=>matchingText().filter(e=>receiptFor(e,false));
  if(command==='sendText'){
    // Existing matching message is not resent. Only a delivered message counts.
    if(outgoingText().length)return {textDelivered:true,already:true};
    if(matchingText().length)return {error:'已有相同招呼语但回执未核实，不重复发送'};
    if(String(editor.value??text(editor)).trim())return {error:'输入框已有草稿，未覆盖'};
    if(!identity())return {error:'会话已变化'};
    if(editor instanceof HTMLTextAreaElement){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(editor,payload.greeting);}
    else{editor.focus();editor.textContent=payload.greeting;}
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:payload.greeting}));
    await wait(250);
    if(!identity()||blocked()||send().length!==1)return {error:restriction()||'发送前会话状态发生变化'};
    if(compact(editor.value??editor.innerText)!==compact(payload.greeting))return {error:'招呼语没有正确进入输入框'};
    send()[0].click();
    for(let i=0;i<20;i++){await wait(350);if(blocked()||!identity())return {error:restriction()||'发送后无法确认会话'};if(outgoingText().length)return {textDelivered:true};}
    return {error:'未观察到招呼语已送达或已读，不会重复发送'};
  }
  if(command==='sendImage'){
    if(matchingText().length)return {error:'已有相同招呼语，暂停核对是否发过图片，避免重复投递'};
    const photo=findPhotoInput();
    if(!photo.input)return {error:photo.error||'未找到可用图片输入'};
    const files=[photo.input];
    const before=new Set([...document.querySelectorAll('img')].map(x=>x.currentSrc||x.src));
    const bytes=Uint8Array.from(atob(payload.imageBase64),ch=>ch.charCodeAt(0));
    const file=new File([bytes],payload.imageName,{type:payload.imageType});
    const dt=new DataTransfer();dt.items.add(file);
    if(!identity()||blocked())return {error:restriction()||'发送图片前会话已改变'};
    files[0].files=dt.files;files[0].dispatchEvent(new Event('change',{bubbles:true}));
    // Leave any extra image preview approval to the user. Only count a new image message with delivery evidence.
    for(let i=0;i<24;i++){
      await wait(400);if(blocked()||!identity())return {error:restriction()||'图片发送会话已改变'};
      const pictures=[...document.querySelectorAll('img')].filter(e=>visible(e)&&!before.has(e.currentSrc||e.src)&&e.getBoundingClientRect().width>50&&e.getBoundingClientRect().left>=area.left-25&&e.getBoundingClientRect().top<area.top);
      if(pictures.some(img=>receiptFor(img,true)))return {imageDelivered:true};
    }
    return {error:'图片已选择，但未确认送达；请查看是否需要点击预览确认，不会再次发送'};
  }
  return {error:'未知操作'};
}
