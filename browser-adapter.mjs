// All interaction uses ordinary rendered site controls. No private API/token access.
export function readFavoritesDOM() {
  const normalize = s=>String(s||'').replace(/\s+/g,' ').trim();
  const url = new URL(location.href);
  if (url.origin!=='https://www.zhipin.com' || url.pathname!=='/web/geek/recommend' || url.searchParams.get('tab')!=='4' || url.searchParams.get('sub')!=='1') return {error:'请先打开个人主页 → 感兴趣 → 职位收藏'};
  const visible = e=>!!(e.getClientRects().length && getComputedStyle(e).visibility!=='hidden');
  // The favorite card can render the name and role as adjacent DOM text nodes.
  // Read the separate name first instead of guessing the role's wording.
  const recruiterName=h=>{
    const chunks=[];
    const collect=n=>{if(n.nodeType===3){const v=normalize(n.textContent);if(v)chunks.push(v);return;}if(n.nodeType===1&&n!==h&&!visible(n))return;for(const c of n.childNodes||[])collect(c);};
    collect(h);
    const raw=normalize(h.innerText);
    const selected=chunks.length>1&&chunks[0].length>=2?chunks[0]:raw;
    // When markup collapses the name and role, Chinese honorific names end at the honorific.
    const named=selected.match(/^([\p{Script=Han}]{1,3}?(?:先生|女士|小姐|老师))(?:.*)$/u);
    return named?named[1]:selected;
  };
  const jobs=[];
  for(const a of document.querySelectorAll('a[href*="/job_detail/"]')){
    if(!visible(a)) continue;
    let link;try{link=new URL(a.href)}catch{continue}
    if(!/^personal_interest_job_/.test(link.searchParams.get('ka')||''))continue;
    let card=a.parentElement,company='',recruiter='';
    for(let i=0;card&&i<9;i++,card=card.parentElement){
      const companies=[...card.querySelectorAll('a[href*="/gongsi/"]')].filter(visible);
      if(companies.length>1)break;
      if(companies.length===1){
       const found=normalize(companies[0].innerText);
       if(company&&company!==found)break;
       company=found;
       const h=card.querySelector('h3');
       if(h&&visible(h)){recruiter=recruiterName(h);if(recruiter)break;}
      }
    }
    const title=normalize(a.innerText).split(/\s*\[/)[0].trim();
    if(title&&company)jobs.push({url:link.href,title,company,recruiter});
  }
  const body=document.body?.innerText||'';
  const counts=new Set([...body.matchAll(/(?:^|\n)\s*感兴趣\s*(\d+)(?=\s*(?:\n|$))/g)].map(m=>Number(m[1])));
  for(const e of document.querySelectorAll('span,div,li,a,button')){
   const m=String(e.innerText||'').trim().match(/^感兴趣\s*(\d+)$/);
   if(m&&visible(e))counts.add(Number(m[1]));
  }
  const reportedCount=counts.size===1?[...counts][0]:null;
  const emptyConfirmed=jobs.length===0&&/职位收藏/.test(body)&&(/暂无收藏职位|暂无感兴趣职位|暂无职位收藏|还没有收藏职位|暂无数据|暂无职位|你还没有收藏/.test(body)||(reportedCount===0&&document.readyState==='complete'));
  return {jobs,sourceUrl:url.href,reportedCount,emptyConfirmed};
}

// Serialized by chrome.scripting; keep all page context inside the function.
export async function pageAction(command, payload) {
  const text=e=>String(e?.innerText||e?.textContent||'').replace(/\s+/g,' ').trim();
  const compact=s=>String(s||'').replace(/\s+/g,'').trim();
  const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
  const exact=(root,labels,selector='button,a,[role=button]')=>[...root.querySelectorAll(selector)].filter(e=>visible(e)&&labels.includes(text(e))&&!e.disabled&&e.getAttribute('aria-disabled')!=='true');
  const mainJobControl=(heading, labels)=>{
    if(!heading)return [];
    for(let p=heading.parentElement;p&&p!==document.body;p=p.parentElement){
      const matches=exact(p,labels);
      if(matches.length===1)return matches;
      if(matches.length>1){
        const hy=heading.getBoundingClientRect().top;
        const ranked=matches.map(e=>({e,d:Math.abs(e.getBoundingClientRect().top-hy)})).sort((a,b)=>a.d-b.d);
        if(ranked[0].d<ranked[1].d)return [ranked[0].e];
        return [];
      }
    }
    return [];
  };
  const current=new URL(location.href);
  if(current.origin!=='https://www.zhipin.com')return {error:'不在BOSS官方站点'};
  const restriction=()=>{const t=document.body.innerText||'';if(/操作过于频繁|今日沟通.*上限|请完成安全验证|请进行安全验证|请登录后|账号异常|访问受限|封禁/.test(t))return '平台限制或需要验证，已停止。';if(/该职位已下线|职位已关闭/.test(t))return '岗位已下线或关闭';return '';};
  const blocked=()=>!!restriction();
  if(blocked())return {error:restriction()};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  if(command==='removeFavorite'||command==='openChat'){
    if(current.pathname!==new URL(payload.url).pathname)return {error:'岗位地址不匹配'};
    const titleKey=v=>String(v||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase().replace(/\(实习\)$/,'');
    const title=titleKey(payload.title), company=compact(payload.company);
    const findHeading=()=>[...document.querySelectorAll('h1,h2,h3')].find(e=>visible(e)&&titleKey(text(e))===title);
    const findVerifiedHeading=()=>title&&company&&compact(document.body.innerText).includes(company)?findHeading():null;
    const labels=command==='removeFavorite'?['已收藏','取消收藏','取消感兴趣']:['立即沟通','继续沟通','正在沟通'];
    let heading, buttons=[];
    for(let n=0;n<40;n++){
      if(blocked())return {error:restriction()};
      heading=findVerifiedHeading();
      if(heading){
        buttons=mainJobControl(heading,labels);
        if(buttons.length===1)break;
        if(command==='removeFavorite'&&mainJobControl(heading,['收藏','感兴趣']).length===1)return {alreadyRemoved:true};
      }
      if(payload.waitMs===0)break;
      await wait(250);
    }
    if(!heading||buttons.length!==1)return {error:'未找到已核实岗位的唯一操作按钮'};
    buttons[0].click();
    if(command==='openChat')return {opened:true};
    for(let n=0;n<5;n++){
      await wait(250);
      if(blocked())return {clicked:true,error:restriction()};
      const h=findVerifiedHeading();
      if(h&&mainJobControl(h,['收藏','感兴趣']).length===1&&mainJobControl(h,labels).length===0)return {clicked:true,removed:true};
    }
    return {clicked:true,error:'已点击取消感兴趣，正在等待收藏列表核实'};
  }
  if(current.pathname!=='/web/geek/chat')return {error:'未进入真实聊天页'};
  if(command==='selectConversation'){
    const company=compact(payload.company), recruiter=compact(payload.recruiter);
    if(!company||!recruiter)return {error:'缺少已收藏岗位的招聘者信息'};
    const find=()=>{
      // The real messages page renders each contact's name, company and role together in its left list.
      // Never match a right-hand message, arbitrary body text or a different recruiter.
      const rows=new Set();
      for(const e of document.querySelectorAll('body *')){
        if(e.childElementCount!==0||!visible(e)||!compact(text(e)).includes(company))continue;
        let p=e;
        for(let i=0;i<5&&p&&p!==document.body;i++,p=p.parentElement){
          const r=p.getBoundingClientRect(), value=compact(text(p));
          if(r.left<0||r.left>=innerWidth*0.55||r.width>innerWidth*0.55||r.height>150||!visible(p))break;
          if(!value.includes(company))continue;
          const left=value.slice(0,value.indexOf(company)).replace(/^(?:\d{1,2}:\d{2}|昨天|前天|\d{1,2}月\d{1,2}日)/,'').trim();
          if(left.length>=2&&left.length<=20&&recruiter.startsWith(left)){
            rows.add(p);break;
          }
        }
      }
      const unique=[...rows].filter(e=>![...rows].some(other=>other!==e&&e.contains(other)));
      return unique.length===1?unique[0]:null;
    };
    const start=Date.now();
    let candidate=find();
    while(!candidate&&payload.waitMs!==0&&Date.now()-start<12000){await wait(250);if(blocked())return {error:restriction()};candidate=find();}
    if(!candidate)return {error:'消息列表未找到唯一匹配的招聘者和公司'};
    candidate.click();return {selected:true};
  }
  const findEditor=()=>{
    const selector='[contenteditable="true"],textarea';
    const primary=document.querySelector('#chat-input');
    if(primary&&visible(primary)){
      if(primary.matches(selector))return primary;
      const children=[...primary.querySelectorAll(selector)].filter(visible);
      if(children.length===1)return children[0];
    }
    const container=document.querySelector('.chat-input');
    if(container&&visible(container)){
      if(container.matches(selector))return container;
      const children=[...container.querySelectorAll(selector)].filter(visible);
      if(children.length===1)return children[0];
    }
    const candidates=[...(document.querySelectorAll?document.querySelectorAll(selector):[])].filter(visible);
    return candidates.length===1?candidates[0]:null;
  };
  let editor=findEditor();
  const waitLimit=payload.waitMs===0?0:20000, started=Date.now();
  while(!editor && Date.now()-started<waitLimit){
    await wait(350);
    if(blocked() || new URL(location.href).pathname!=='/web/geek/chat')return {error:'聊天加载期间页面变化或平台限制'};
    editor=findEditor();
  }
  if (!visible(editor)) return {error:'聊天输入框在等待20秒后仍不可用，未发送新内容'};
  const area=editor.getBoundingClientRect();
  // Verify the right-hand conversation, not the left contact list.
  const rightText=()=>[...document.querySelectorAll('body *')].filter(e=>e.childElementCount===0&&visible(e)&&e.getBoundingClientRect().left>=area.left-35&&e.getBoundingClientRect().top<Math.min(area.top,280)).map(text).join(' ');
  const identity=()=>{const s=compact(rightText());return compact(payload.title).length>1&&compact(payload.company).length>1&&s.includes(compact(payload.title))&&s.includes(compact(payload.company));};
  for(let n=0;!identity()&&n<24&&payload.waitMs!==0;n++){await wait(250);if(blocked()||!visible(editor))return {error:'聊天页面发生变化，已停止'};}
  if(!identity())return {error:'当前对话的职位和公司未同时匹配，需人工核对'};
  if(command==='inspectChat')return {recipientVerified:true};
  let controls=editor;for(let i=0;i<7 && controls;i++,controls=controls.parentElement){if(exact(controls,['发送'],'button,[role=button],a').length===1)break;}
  if(!controls)return {error:'发送按钮不可用'};
  const send=()=>exact(controls,['发送'],'button,[role=button],a');
  const outgoingText=()=>[...document.querySelectorAll('body *')].filter(e=>e.childElementCount===0&&visible(e)&&e.getBoundingClientRect().left>=area.left-25&&e.getBoundingClientRect().top<area.top&&compact(text(e))===compact(payload.greeting)&&e.closest('#chat-input')===null).map(e=>{let p=e;for(let i=0;i<6&&p;i++,p=p.parentElement){if(/送达|已读/.test(text(p))&&p.getBoundingClientRect().width<area.width+30)return p;}return null}).filter(Boolean);
  if(command==='sendText'){
    // Existing matching message is not resent. Only a delivered message counts.
    if(outgoingText().length)return {textDelivered:true,already:true};
    if(String(editor.value??text(editor)).trim())return {error:'输入框已有草稿，未覆盖'};
    if(!identity())return {error:'会话已变化'};
    if(editor instanceof HTMLTextAreaElement){Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(editor,payload.greeting);}
    else{editor.focus();editor.textContent=payload.greeting;}
    editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:payload.greeting}));
    await wait(250);
    if(!identity()||blocked()||send().length!==1)return {error:'发送前状态发生变化'};
    if(compact(editor.value??editor.innerText)!==compact(payload.greeting))return {error:'招呼语没有正确进入输入框'};
    send()[0].click();
    for(let i=0;i<20;i++){await wait(350);if(blocked()||!identity())return {error:'发送后无法确认会话或平台限制'};if(outgoingText().length)return {textDelivered:true};}
    return {error:'未观察到招呼语已送达或已读，不会重复发送'};
  }
  if(command==='sendImage'){
    const hasOldText=outgoingText().length>0;
    const hasOldImage=[...document.querySelectorAll('img')].some(img=>{
      if(!visible(img))return false;
      const r=img.getBoundingClientRect();
      if(r.width<60||r.height<50||r.left<area.left-25||r.top>=area.top)return false;
      let p=img;
      for(let i=0;i<5&&p;i++,p=p.parentElement){
        if(p.getBoundingClientRect().width>=area.width)return false;
        if(/送达|已读/.test(text(p)))return true;
      }
      return false;
    });
    if(hasOldText||hasOldImage)return {already:true,error:hasOldText&&hasOldImage?'聊天中已有送达的文字和图片，请核对后标记已投递，未重复发送':'聊天中已有发送记录，请先核对，未重复发送'};
    const files=[...document.querySelectorAll('input[type=file]')].filter(e=>{
      let p=e;for(let i=0;i<4&&p;i++,p=p.parentElement){if((p.getAttribute('title')||p.getAttribute('aria-label')||'').includes('发送图片'))return true;}return /image|png|jpg|jpeg|webp/i.test(e.accept||'');
    });
    if(files.length!==1 || files[0].disabled)return {error:'未找到唯一可用图片输入'};
    const before=new Set([...document.querySelectorAll('img')].map(x=>x.currentSrc||x.src));
    const bytes=Uint8Array.from(atob(payload.imageBase64),ch=>ch.charCodeAt(0));
    const file=new File([bytes],payload.imageName,{type:payload.imageType});
    const dt=new DataTransfer();dt.items.add(file);
    if(!identity()||blocked())return {error:'发送图片前会话已改变'};
    files[0].files=dt.files;files[0].dispatchEvent(new Event('change',{bubbles:true}));
    // Leave any extra image preview approval to the user. Only count a new image message with delivery evidence.
    for(let i=0;i<24;i++){
      await wait(400);if(blocked()||!identity())return {error:'图片发送受到限制或会话已改变'};
      const pictures=[...document.querySelectorAll('img')].filter(e=>visible(e)&&!before.has(e.currentSrc||e.src)&&e.getBoundingClientRect().width>50&&e.getBoundingClientRect().left>=area.left-25&&e.getBoundingClientRect().top<area.top);
      for(const img of pictures){let p=img;for(let k=0;k<5&&p;k++,p=p.parentElement){if(/送达|已读/.test(text(p))&&p.getBoundingClientRect().width<area.width+20)return {imageDelivered:true};}}
    }
    return {error:'图片已选择，但未确认送达；请查看是否需要点击预览确认，不会再次发送'};
  }
  return {error:'未知操作'};
}

// Read-only scrolling / official next-page control; never trigger a job action.
export function favoriteStepDOM(action){
 const u=new URL(location.href);
 if(u.origin!=='https://www.zhipin.com'||u.pathname!=='/web/geek/recommend'||u.searchParams.get('tab')!=='4'||u.searchParams.get('sub')!=='1')return {error:'收藏页面已变化'};
 if(/操作过于频繁|请完成安全验证|请进行安全验证|请登录后/.test(document.body.innerText||''))return {error:'收藏读取遇到平台限制，已停止'};
 const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
 const label=e=>[e.innerText,e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).map(s=>String(s).trim());
 const disabled=e=>e.disabled||e.getAttribute('aria-disabled')==='true'||e.matches('.disabled,[disabled]')||!!e.closest('.disabled,[aria-disabled="true"]');
 const pagers=[...document.querySelectorAll('[class*="pagination"],[class*="pager"],[class*="page-turn"],[class*="page-nav"],[class*="pages"],[class*="paging"],[aria-label*="分页"]')].filter(visible);
 const nextEls=new Set();
 for(const root of pagers){
  for(const e of root.querySelectorAll('button,a,[role=button],li,[rel="next"],[class*="btn-next"],[class*="page-next"],[class*="arrow-right"]')){
   if(!visible(e)||disabled(e))continue;
   if(label(e).some(s=>/^(下一页|Next|Next page|›|»|>)$/i.test(s))||e.matches('.next,.btn-next,.pagination-next,.ui-icon-arrow-right,[rel="next"],[class*="page-next"],[class*="btn-next"]'))nextEls.add(e);
  }
 }
 const nextUnique=[...nextEls].filter(e=>![...nextEls].some(x=>x!==e&&e.contains(x)));
 const containers=new Set();
 const page=document.scrollingElement;if(page)containers.add(page);
 for(const a of document.querySelectorAll('a[href*="/job_detail/"]')){
  try{if(!/^personal_interest_job_/.test(new URL(a.href).searchParams.get('ka')||''))continue}catch{continue}
  for(let p=a.parentElement;p&&p!==document.body;p=p.parentElement){
   if(/auto|scroll/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight+4)containers.add(p);
  }
 }
 const canScroll=p=>p.scrollTop+p.clientHeight<p.scrollHeight-3;
 if(action==='inspect')return {hasNext:nextUnique.length===1,ambiguous:nextUnique.length>1,scrollable:[...containers].some(canScroll)};
 if(action==='scroll'){
  let moved=false;
  for(const p of containers){const before=p.scrollTop;if(canScroll(p))p.scrollTop=Math.min(p.scrollHeight,p.scrollTop+Math.max(250,p.clientHeight*.85));if(p.scrollTop>before+1)moved=true;}
  return {moved};
 }
 if(action==='next'){
  if(nextUnique.length!==1)return {error:'未找到唯一可用的收藏下一页'};
  nextUnique[0].click();return {advanced:true};
 }
 return {error:'未知收藏读取动作'};
}
