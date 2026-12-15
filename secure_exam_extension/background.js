const dnr=chrome.declarativeNetRequest, ids=[7301,7302,7303];
let queue=Promise.resolve(); const serial=f=>{const p=queue.then(f);queue=p.catch(console.error);return p;};
const examPath=/^(http:\/\/(?:localhost|127\.0\.0\.1):3000|https:\/\/proctor-contest\.vercel\.app)\/contests\/(\d+)\/quiz\/?(?:[?#].*)?$/;
const localPath=/^(http:\/\/(?:localhost|127\.0\.0\.1):3000|https:\/\/proctor-contest\.vercel\.app)\/(?:contests\/?|dashboard\/?|login\/?)(?:[?#].*)?$/;
async function lease(){return (await chrome.storage.session.get('lease')).lease;}
let cursorPort=null, cursorDisabled=false;
function releaseCursor(){try{cursorPort?.postMessage({command:'cursorStop'});}catch{} }
function closeCursor(){releaseCursor();try{cursorPort?.disconnect();}catch{}cursorPort=null;cursorDisabled=false;}
async function cursorTick(s,m,l){
 if(!l?.strict||l.tab!==s.tab?.id||l.expires<=Date.now()||s.tab.incognito||!m.fullscreen||!m.consent||cursorDisabled){releaseCursor();return;}
 const t=await chrome.tabs.get(l.tab);const w=await chrome.windows.get(t.windowId);
 if(!t.active||!w.focused||!examPath.test(t.url||'')){releaseCursor();return;}
 if(!cursorPort){
  const p=chrome.runtime.connectNative('com.secureexam.guard');cursorPort=p;
  p.onMessage.addListener(r=>{if(r.emergency){cursorDisabled=true;releaseCursor();}});
  p.onDisconnect.addListener(()=>{if(cursorPort===p){cursorPort=null;cursorDisabled=true;}});
 }
 cursorPort.postMessage({command:'cursorRenew'});
}
async function stop(){
 closeCursor();
 await dnr.updateSessionRules({removeRuleIds:ids});
 await chrome.storage.session.remove('lease');
 await chrome.storage.local.remove('guardState');
 await chrome.storage.local.set({armed:false});
 await chrome.alarms.clear('guard-expiry');
 const tabs=await chrome.tabs.query({});
 await Promise.allSettled(tabs.map(async t=>{
  if(t.url?.startsWith(chrome.runtime.getURL('denied.html')+'#')){
   const u=t.url.slice(chrome.runtime.getURL('denied.html').length+1);
   if(/^(http:\/\/(localhost|127[.]0[.]0[.]1):3000|https:\/\/proctor-contest[.]vercel[.]app)\/exam-handoff(?:[?#]|$)/.test(u)){await chrome.tabs.update(t.id,{url:new URL(u).origin+'/exam-handoff'});}else if(/^https?:\/\//.test(u))await chrome.tabs.update(t.id,{url:u});
  }else if(/^https?:\/\//.test(t.url||'')){
   await chrome.scripting.executeScript({target:{tabId:t.id},func:()=>document.getElementById('secure-exam-guard-overlay')?.remove()});
  }
 }));
}
async function rules(l){const allowed=[l.tab].filter(Number.isInteger);const add=[{id:7301,priority:1,action:{type:'redirect',redirect:{regexSubstitution:chrome.runtime.getURL('denied.html')+'#\\0'}},condition:{regexFilter:'^https?://.*',resourceTypes:['main_frame']}}];if(allowed.length)add.push({id:7302,priority:2,action:{type:'allow'},condition:{regexFilter:'^(http://(localhost|127[.]0[.]0[.]1):3000|https://proctor-contest[.]vercel[.]app)/(contests(/[0-9]+/quiz)?/?|dashboard/?|login/?)([?#].*)?$',resourceTypes:['main_frame'],tabIds:allowed}});if(l.tab===null)add.push({id:7303,priority:3,action:{type:'allow'},condition:{regexFilter:'^(http://(localhost|127[.]0[.]0[.]1):3000|https://proctor-contest[.]vercel[.]app)/(contests(/'+l.contest+'/quiz)?/?|dashboard/?|login/?)([?#].*)?$',resourceTypes:['main_frame']}});await dnr.updateSessionRules({removeRuleIds:ids,addRules:add});}
async function publish(l){await chrome.storage.session.set({lease:l});await chrome.storage.local.set({guardState:l});await chrome.alarms.create('guard-expiry',{when:l.expires});}
async function cover(l){for(const t of await chrome.tabs.query({})){if(!/^https?:\/\//.test(t.url||'')||t.id===l.tab)continue;try{await chrome.scripting.executeScript({target:{tabId:t.id},files:['content.js']});}catch(e){console.warn('Cannot cover tab',t.id,e);if(!(l.tab===null&&(localPath.test(t.url)||examPath.exec(t.url||'')?.[2]===l.contest)))await chrome.tabs.update(t.id,{url:chrome.runtime.getURL('denied.html')+'#'+t.url}).catch(()=>{});}}}
async function scanApps(l){
 const now=Date.now(); if(now-(l.lastScan||0)<2000)return null;
 l.lastScan=now;
 try {const a=await chrome.runtime.sendNativeMessage('com.secureexam.guard',{command:'scan'});
 if(!Array.isArray(a?.flagged_applications))return null;
 const found=a.flagged_applications.filter(x=>typeof x==='string'&&/^[a-z0-9.+-]+[.](exe|bin)$/i.test(x));
 if(!l.baseline){l.baseline=[];l.previous=[];l.reported=[];}
 const candidates=l.strict && typeof a.foreground_application==='string' && a.foreground_application!=='chrome.exe' ? [a.foreground_application] : found;
 const eligible=candidates.filter(x=>x===a.foreground_application&&!(l.allowedApps||[]).includes(x.toLowerCase()));
 const app=eligible.find(x=>!(l.reported||[]).includes(x));
 // Retain acknowledged apps until a sustained return to Chrome.
 if(a.foreground_application==='chrome.exe'){
  l.chromeSince=l.chromeSince||now;
  if(now-l.chromeSince>=6000)l.reported=[];
 }else{l.chromeSince=0;}
 l.previous=eligible;
 if(app)return {app,id:'app:'+app};
 return null;
 }catch(e){console.warn('Agent scan failed',e);return null;}finally{await publish(l);}
}
async function renew(s,m){if(s.tab.incognito)return {error:'Use normal Chrome'};const match=examPath.exec(s.url||'');if(!match)return {error:'Invalid exam'};let l=await lease();if(l&&l.expires<=Date.now()){await stop();l=null;}if(l&&(l.contest!==match[2]||(l.tab!==null&&l.tab!==s.tab.id)))return {error:'Another exam active'};if(!l){const a=await chrome.runtime.sendNativeMessage('com.secureexam.guard',{command:'status'});if(a?.platform!=='Windows'||a?.agent!=='Secure Exam Guard')throw Error('Agent unavailable');}const deadline=Number(m.deadline);const expires=Math.min(Date.now()+30000,deadline>0?deadline:Infinity);if(expires<=Date.now()){await stop();return {active:false};}await chrome.storage.local.set({armed:true});const changed=!l||l.tab!==s.tab.id;l={...l,tab:s.tab.id,opener:s.tab.openerTabId??l?.opener??null,contest:match[2],expires,deadline,strict:m.strict===true,allowedApps:typeof m.allowedApps==='string'?m.allowedApps.toLowerCase().split(',').map(x=>x.trim()):[]};await publish(l);if(changed){await rules(l);await cover(l);}return {active:true,expires,appEvent:await scanApps(l)};}
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='guard-expiry')void serial(async()=>{const l=await lease();if(l&&l.expires<=Date.now())await stop();});});
chrome.runtime.onStartup.addListener(()=>void serial(stop));
chrome.runtime.onInstalled.addListener(()=>void serial(async()=>{const l=await lease();if(!l||l.expires<=Date.now())await stop();else await rules(l);}));
chrome.tabs.onRemoved.addListener(id=>void serial(async()=>{const l=await lease();if(l?.tab===id){closeCursor();l.tab=null;l.expires=Math.min(l.deadline||Infinity,Date.now()+30000);await publish(l);await rules(l);for(const t of await chrome.tabs.query({})){const u=t.url?.split('#').slice(1).join('#');if(t.url?.startsWith(chrome.runtime.getURL('denied.html'))&&(localPath.test(u||'')||examPath.exec(u||'')?.[2]===l.contest))await chrome.tabs.update(t.id,{url:u}).catch(()=>{});}await cover(l);}}));
chrome.tabs.onUpdated.addListener((id,change,t)=>{if(change.status==='complete')void serial(async()=>{const l=await lease();if(l&&l.expires<=Date.now()){await stop();return;}if(l&&/^https?:\/\//.test(t.url||''))await chrome.scripting.executeScript({target:{tabId:id},files:['content.js']}).catch(()=>{});});});
chrome.runtime.onMessage.addListener((m,s,reply)=>{const popup=s.url===chrome.runtime.getURL('popup.html');const exam=s.frameId===0&&examPath.test(s.url||'');if(!popup&&!exam&&m.command!=='tabStatus')return;serial(async()=>{let l=await lease();if(l&&l.expires<=Date.now()){await stop();l=null;}if(m.command==='tabStatus'){const recovery=l&&l.tab===null&&(localPath.test(s.url||'')||examPath.exec(s.url||'')?.[2]===l.contest);return {blocked:!!l&&s.tab?.id!==l.tab&&!recovery};}if(popup){if(m.command==='arm')await chrome.storage.local.set({armed:true});if(m.command==='stop'){await chrome.storage.local.set({armed:false});await stop();}return await chrome.storage.local.get(['armed','guardState']);}if(['registerOwner','unregisterOwner','focusExisting'].includes(m.command)){
 const match=examPath.exec(s.url||''); const key=m.ownerKey;
 if(!match||s.tab.incognito||typeof key!=='string'||!/^quiz-recovery:[0-9]+:[0-9]+$/.test(key)||key.split(':')[2]!==match[2])return {focused:false};
 const storageKey='owner:'+key; const old=(await chrome.storage.session.get(storageKey))[storageKey];
 if(m.command==='registerOwner'){await chrome.storage.session.set({[storageKey]:{tab:s.tab.id,origin:new URL(s.url).origin,seen:Date.now()}});return {ok:true};}
 if(m.command==='unregisterOwner'){if(old?.tab===s.tab.id)await chrome.storage.session.remove(storageKey);return {ok:true};}
 if(!old||Date.now()-old.seen>10000||old.tab===s.tab.id||old.origin!==new URL(s.url).origin)return {focused:false};
 const target=await chrome.tabs.get(old.tab).catch(()=>null);
 if(!target||target.incognito||examPath.exec(target.url||'')?.[2]!==match[2]||new URL(target.url).origin!==old.origin)return {focused:false};
 const win=await chrome.windows.get(target.windowId);
 if(win.state==='minimized')await chrome.windows.update(target.windowId,{state:'normal'});
 await chrome.tabs.update(target.id,{active:true});await chrome.windows.update(target.windowId,{focused:true});return {focused:true};
}if(m.command==='probe'){const a=await chrome.runtime.sendNativeMessage('com.secureexam.guard',{command:m.strict?'scan':'status'});const ready=!s.tab.incognito&&a?.platform==='Windows'&&a?.agent==='Secure Exam Guard';return {ready,strictReady:ready&&m.strict===true&&a.monitor_count===1&&a.foreground_application==='chrome.exe'};}if(m.command==='cursorTick'){await cursorTick(s,m,l);return {ok:true};}if(m.command==='renew')return renew(s,m);if(m.command==='pollApps'&&l?.tab===s.tab.id&&!s.tab.incognito)return {appEvent:await scanApps(l)};if(m.command==='ackApp'&&l?.tab===s.tab.id&&typeof m.app==='string'){l.reported=[...new Set([...(l.reported||[]),m.app])];await publish(l);return {ok:true};}if(m.command==='end'){if(l&&l.tab!==s.tab.id)return {error:'Not active exam tab'};await stop();return {released:true};}return {ok:true};}).then(reply,e=>reply({error:String(e)}));return true;});

