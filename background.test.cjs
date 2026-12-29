const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const base='chrome-extension://demo/dashboard.html';
const code=fs.readFileSync(path.join(__dirname,'background.js'),'utf8');
function setup({tabs=[],state='normal',gone=false}={}){
  let click, calls=[];
  const chrome={runtime:{getURL:()=>base},action:{onClicked:{addListener:f=>click=f}},
    tabs:{query:async()=>tabs,update:async(id,p)=>{calls.push(['tab',id,p]);if(gone)throw Error('closed')},
      get:async()=>{if(gone)throw Error('closed');return tabs[0]},create:async p=>calls.push(['create',p])},
    windows:{get:async id=>({id,state}),update:async(id,p)=>calls.push(['window',id,p])}};
  vm.runInNewContext(code,{chrome});
  return {click:async()=>{await click({id:12,windowId:2});return JSON.parse(JSON.stringify(calls))}};
}
test('first click opens dashboard in the invoking window',async()=>{
  assert.deepEqual(await setup().click(),[['create',{url:base+'?source=12',windowId:2}]]);
});
test('existing dashboard in same window activates without duplicate',async()=>{
  assert.deepEqual(await setup({tabs:[{id:4,windowId:2,url:base}]}).click(),[['tab',4,{active:true}],['window',2,{focused:true}]]);
});
test('new window focuses existing dashboard window',async()=>{
  assert.deepEqual(await setup({tabs:[{id:4,windowId:1,url:base+'?source=7'}]}).click(),[['tab',4,{active:true}],['window',1,{focused:true}]]);
});
test('minimized dashboard window restores then focuses',async()=>{
  assert.deepEqual(await setup({tabs:[{id:4,windowId:1,url:base}],state:'minimized'}).click(),[['tab',4,{active:true}],['window',1,{state:'normal'}],['window',1,{focused:true}]]);
});
test('closed dashboard falls back to current window',async()=>{
  assert.deepEqual(await setup({tabs:[{id:4,windowId:1,url:base}],gone:true}).click(),[['tab',4,{active:true}],['create',{url:base+'?source=12',windowId:2}]]);
});
