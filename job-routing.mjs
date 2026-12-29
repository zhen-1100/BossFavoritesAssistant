// Serialized; only ordinary public site controls.
export async function routeJob(command,payload){
 const txt=e=>String(e?.innerText||e?.textContent||'').trim();
 const norm=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 const key=s=>norm(s).replace(/\(实习\)$/,'');
 const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).display!=='none';
 const allowed=['立即沟通','继续沟通','正在沟通'],at=new URL(location.href);let expected;
 try{expected=new URL(payload.url)}catch{return {error:'岗位地址错误'}}
 if(at.origin!=='https://www.zhipin.com'||at.origin!==expected.origin||at.pathname!==expected.pathname||!/^\/job_detail\/[\w-]+\.html$/.test(at.pathname))return {error:'岗位地址不匹配'};
 const restriction=()=>{const t=document.body.innerText||'';if(/操作过于频繁|今日沟通.*上限|请完成安全验证|请进行安全验证|请登录后|账号异常|访问受限|封禁/.test(t))return '平台限制或需要验证，已停止。';if(/该职位已下线|职位已关闭/.test(t))return '岗位已下线或关闭';return '';};
  const blocked=()=>!!restriction();
 const websiteChat='https://www.zhipin.com/web/geek/chat',start=Date.now();
 let reason='岗位标题、公司或沟通按钮未核实';
 while(true){
  if(blocked())return {error:restriction()};
  const t=key(payload.title),c=norm(payload.company);
  const heads=[...document.querySelectorAll('h1,h2,h3')].filter(e=>visible(e)&&t&&key(txt(e))===t);
  const companies=[...document.querySelectorAll('a[href*="/gongsi/"]')].filter(e=>visible(e)&&c&&norm(txt(e))===c);
  if(heads.length===1&&companies.length>=1){
   const h=heads[0];let buttons=[];
   for(let p=h.parentElement;p&&p!==document.body;p=p.parentElement){
    const matches=[...p.querySelectorAll('button,a,[role=button]')].filter(e=>visible(e)&&allowed.includes(txt(e))&&!e.disabled&&e.getAttribute('aria-disabled')!=='true');
    if(matches.length===1){buttons=matches;break;}
    if(matches.length>1){const hy=h.getBoundingClientRect().top;const ranks=matches.map(e=>({e,d:Math.abs(e.getBoundingClientRect().top-hy)})).sort((a,b)=>a.d-b.d);if(ranks[0].d<ranks[1].d)buttons=[ranks[0].e];break;}
   }
   if(buttons.length===1){
    const label=txt(buttons[0]),actualTitle=txt(h);
    const known=[...document.querySelectorAll('a[href]')].some(e=>{try{return new URL(e.href).href===websiteChat&&visible(e)}catch{return false}});
    if(command==='inspect')return {verified:true,actualTitle,label,chatUrl:known?websiteChat:null};
    if(command!=='open')return {error:'未知操作'};
    if(label!=='立即沟通'&&known)return {opened:true,existing:true,actualTitle,chatUrl:websiteChat};
    buttons[0].click();return {opened:true,existing:false,actualTitle,chatUrl:known?websiteChat:null};
   }
   reason='未找到与真实职位标题对应的唯一沟通按钮';
  }
  if(payload.waitMs===0||Date.now()-start>=10000)return {error:reason};
  await new Promise(r=>setTimeout(r,250));
 }
}