'use strict';
const $ = s => document.querySelector(s);
const prompts = [{title:'PRIORITY 01 · CRITICAL', items:['Confirm site access, safety requirements, and the scope of the visit.','Identify existing HVAC equipment and record its location and condition.','Check available space, access, and clearances for equipment and maintenance.','Locate existing services and potential clashes with proposed work.']},{title:'PRIORITY 02 · IMPORTANT',items:['Record pipe and duct sizes, routes, and visible connection points.','Take photos of equipment nameplates, controls, and relevant details.','Note measurements, ceiling heights, and restrictions.','Ask about operating issues, modifications, and available drawings.']}];
const key='snapsite-checks-v1';
let currentVisitId=null, checks={};
function scopedKey(base){return `${base}:visit:${currentVisitId}`;}
function loadVisitChecklist(){try{checks=JSON.parse(localStorage.getItem(scopedKey(key))||'{}');const data=JSON.parse(localStorage.getItem(scopedKey(customKey))||'[]');customChecks=Array.isArray(data)?data.filter(item=>item&&typeof item.id==='string'&&typeof item.text==='string'&&[0,1,2].includes(item.priority)):[];}catch(_){checks={};customChecks=[]}renderChecklist();}
function toast(message){const t=$('#toast');t.textContent=message;t.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.style.display='none',4000)}
const customKey='snapsite-custom-checks-v1';
let customChecks=[];
function renderChecklist(){
  const root=$('#checklist-items'), customRoot=$('#custom-checklist-items');root.replaceChildren();customRoot.replaceChildren();let total=0,done=0;
  const priorityLabels=['Critical','Important','Normal'];
  function addRows(target,entries){
    entries.forEach(({text,id,custom,priority})=>{
      total++;if(checks[id])done++;
      const row=document.createElement('div');row.className='check-row';
      const label=document.createElement('label');label.className='check-label';
      const input=document.createElement('input');input.type='checkbox';input.checked=!!checks[id];
      input.addEventListener('change',()=>{if(!currentVisitId){input.checked=!!checks[id];toast('Visits are still loading.');return}const previous=checks[id];checks[id]=input.checked;try{localStorage.setItem(scopedKey(key),JSON.stringify(checks));renderChecklist()}catch(e){checks[id]=previous;input.checked=!!previous;toast('Could not save checklist on this device.')}});
      const span=document.createElement('span');span.textContent=text;label.append(input,span);row.append(label);
      if(custom){
        const select=document.createElement('select');select.className='custom-priority';select.setAttribute('aria-label',`Priority for ${text}`);
        priorityLabels.forEach((name,i)=>select.add(new Option(name,String(i))));select.value=String(priority);
        select.addEventListener('change',()=>{const next=customChecks.map(item=>item.id===id?{...item,priority:Number(select.value)}:item);try{localStorage.setItem(scopedKey(customKey),JSON.stringify(next));customChecks=next;renderChecklist()}catch(e){select.value=String(priority);toast('Could not save priority on this device.')}});
        const button=document.createElement('button');button.type='button';button.className='delete custom-check-delete';button.textContent='Delete';button.setAttribute('aria-label',`Delete ${text}`);button.addEventListener('click',()=>{
          if(!confirm('Delete this custom check?'))return;
          const next=customChecks.filter(item=>item.id!==id);
          try{localStorage.setItem(scopedKey(customKey),JSON.stringify(next));customChecks=next;delete checks[id];try{localStorage.setItem(scopedKey(key),JSON.stringify(checks))}catch(_){}renderChecklist()}catch(e){toast('Could not delete the custom check.')}
        });row.append(select,button);
      }
      target.append(row);
    });
  }
  if(!customChecks.length){const empty=document.createElement('p');empty.className='custom-empty';empty.textContent='Your checkboxes will appear here, sorted by priority.';customRoot.append(empty)}
  priorityLabels.forEach((name,priority)=>{
    const entries=customChecks.filter(item=>item.priority===priority).map(item=>({...item,custom:true}));if(!entries.length)return;
    const title=document.createElement('div');title.className='group-title'+(priority?' secondary':'');title.innerHTML='<i></i>';title.append(document.createTextNode(name.toUpperCase()));customRoot.append(title);addRows(customRoot,entries);
  });
  prompts.forEach((group,gi)=>{
    const title=document.createElement('div');title.className='group-title'+(gi?' secondary':'');title.innerHTML='<i></i>';title.append(document.createTextNode(group.title));root.append(title);
    addRows(root,group.items.map((text,ii)=>({text,id:`${gi}-${ii}`,custom:false})));
  });
  $('#progress-text').textContent=`${done} / ${total} checked`;$('#progress-bar').style.width=`${done/total*100}%`;
}
$('#checklist-form').addEventListener('submit',event=>{
  event.preventDefault();if(!currentVisitId){toast('Visits are still loading.');return}const input=$('#custom-check-text');const text=input.value.trim();if(!text)return;
  const item={id:`custom-${makeId()}`,text,priority:Number($('#custom-check-priority').value)};
  const next=[...customChecks,item];try{localStorage.setItem(scopedKey(customKey),JSON.stringify(next));customChecks=next;input.value='';renderChecklist();toast('Custom check added on this device.')}catch(error){toast('Could not save the custom check on this device.')}
});
document.querySelectorAll('.tab').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b===button));document.querySelectorAll('.panel').forEach(p=>p.hidden=p.id!==button.dataset.tab)}));
$('#today').textContent=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(new Date());function updateConnection(){$('#connection').textContent=navigator.onLine?'● ONLINE':'● OFFLINE';}window.addEventListener('online',updateConnection);window.addEventListener('offline',updateConnection);updateConnection();renderChecklist();
const makeId=()=>globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
let db;
const legacyVisitId='legacy-visit';
function visitStoreWrite(item){return new Promise((resolve,reject)=>{try{const tx=db.transaction('visits','readwrite');tx.objectStore('visits').put(item);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error)}catch(error){reject(error)}})}
function allVisits(){return new Promise((resolve,reject)=>{const request=db.transaction('visits','readonly').objectStore('visits').getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}
let visits=[], currentVisit=null, voiceBusy=false;
function canChangeVisit(){if(voiceBusy){toast('Stop and save your voice note before switching visits.');return false}if(window.photoVisitLocked&&window.photoVisitLocked()){toast('Finish sorting your photo or close the annotation editor first.');return false}if($('#note-text').value.trim()&&!confirm('Discard the unsaved note before switching visits?'))return false;return true}
function selectVisit(id){
  const visit=visits.find(item=>item.id===id);if(!visit)return;
  currentVisit=visit;currentVisitId=id;$('#visit-select').value=id;$('#site-name').value=visit.site||'';$('#note-text').value='';
  try{localStorage.setItem('snapsite-active-visit',id)}catch(_){}
  loadVisitChecklist();renderNotes();window.dispatchEvent(new Event('snapsite-visit-changed'));
}
function drawVisits(){const select=$('#visit-select');select.replaceChildren();visits.slice().sort((a,b)=>b.created-a.created).forEach(visit=>select.add(new Option(`${visit.name} · ${visit.site||'Unnamed site'}`,visit.id)));select.disabled=false;select.value=currentVisitId||legacyVisitId}
async function initVisits(){
  visits=await allVisits();
  if(!visits.length){const fallback={id:legacyVisitId,name:'Previous work',site:'',created:Date.now()};await visitStoreWrite(fallback);visits=[fallback]}
  try{for(const base of [key,customKey]){const target=`${base}:visit:${legacyVisitId}`;if(localStorage.getItem(target)===null){const old=localStorage.getItem(base);if(old!==null)localStorage.setItem(target,old)}}}catch(_){toast('Could not migrate checklist data on this device.')}
  let chosen;try{chosen=localStorage.getItem('snapsite-active-visit')}catch(_){}drawVisits();selectVisit(visits.some(v=>v.id===chosen)?chosen:legacyVisitId);
}
try{
  const request=indexedDB.open('snapsite-field-kit',2);
  request.onupgradeneeded=event=>{
    const d=request.result,tx=request.transaction;
    if(event.oldVersion<1){d.createObjectStore('photos',{keyPath:'id'});d.createObjectStore('notes',{keyPath:'id'})}
    if(event.oldVersion<2){
      const store=d.createObjectStore('visits',{keyPath:'id'});let site='';try{site=localStorage.getItem('snapsite-site-name')||''}catch(_){}
      store.put({id:legacyVisitId,name:event.oldVersion===0?'First visit':'Previous work',site,created:Date.now()});
      for(const name of ['photos','notes']){const cursor=tx.objectStore(name).openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){const item=c.value;if(!item.visitId){item.visitId=legacyVisitId;c.update(item)}c.continue()}}}
    }
  };
  request.onsuccess=async()=>{db=request.result;try{await initVisits();window.dispatchEvent(new Event('snapsite-db-ready'))}catch(error){console.error(error);toast('Could not load site visits.')}};
  request.onerror=()=>toast('Device storage is unavailable. Photos and notes cannot be saved.');
  request.onblocked=()=>toast('Close other Snapsite tabs to finish updating storage.');
}catch(error){console.error('Storage unavailable',error);window.addEventListener('load',()=>toast('Device storage is unavailable. Photos and notes cannot be saved.'))}
$('#visit-select').addEventListener('change',event=>{const id=event.target.value;if(!canChangeVisit()){event.target.value=currentVisitId;return}selectVisit(id)});
$('#new-visit-toggle').addEventListener('click',()=>{$('#visit-form').hidden=!$('#visit-form').hidden});
$('#cancel-visit').addEventListener('click',()=>{$('#visit-form').hidden=true});
$('#visit-form').addEventListener('submit',async event=>{event.preventDefault();if(!db||!canChangeVisit())return;const name=$('#visit-title').value.trim(),site=$('#visit-site-new').value.trim();if(!name||!site)return;const button=event.submitter;button.disabled=true;try{const visit={id:makeId(),name,site,created:Date.now()};await visitStoreWrite(visit);visits.push(visit);drawVisits();selectVisit(visit.id);event.target.reset();event.target.hidden=true;toast('New visit created on this device.')}catch(_){toast('Could not create the visit.')}finally{button.disabled=false}});
$('#site-name').addEventListener('change',async event=>{if(!currentVisit)return;const site=event.target.value.trim();const updated={...currentVisit,site};try{await visitStoreWrite(updated);visits=visits.map(v=>v.id===updated.id?updated:v);if(currentVisitId===updated.id)currentVisit=updated;drawVisits()}catch(_){if(currentVisitId===updated.id)event.target.value=currentVisit.site;toast('Could not save the site name.')}});

function getAll(store,callback){if(!db)return;const r=db.transaction(store,'readonly').objectStore(store).getAll();r.onsuccess=()=>callback(r.result.sort((a,b)=>b.created-a.created));r.onerror=()=>toast('Could not load saved items.')}
function save(store,item,callback){if(!db){toast('Storage is not ready. Please try again.');return}const tx=db.transaction(store,'readwrite');tx.objectStore(store).put(item);tx.oncomplete=callback;tx.onerror=()=>toast('Could not save. Check available device storage.')}
function remove(store,id,callback){if(!confirm('Delete this item? This cannot be undone.'))return;const tx=db.transaction(store,'readwrite');tx.objectStore(store).delete(id);tx.oncomplete=callback;tx.onerror=()=>toast('Could not delete this item.')}
function makeDelete(fn){const button=document.createElement('button');button.className='delete';button.textContent='Delete';button.addEventListener('click',fn);return button}
function noteDate(timestamp){const d=new Date(timestamp);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
let voiceUrls=[];
function renderNotes(){
  getAll('notes',items=>{
    items=items.filter(item=>item.visitId===currentVisitId);
    const root=$('#note-list');root.replaceChildren();voiceUrls.forEach(url=>URL.revokeObjectURL(url));voiceUrls=[];
    if(!items.length){root.innerHTML='<div class="empty">No notes yet. Capture a thought before it gets away.</div>';return}
    const sites=new Map();
    items.forEach(item=>{
      const site=(item.site||'').trim()||'Unnamed site', day=noteDate(item.created);
      if(!sites.has(site))sites.set(site,new Map());
      const dates=sites.get(site);if(!dates.has(day))dates.set(day,[]);dates.get(day).push(item);
    });
    [...sites.entries()].sort((a,b)=>a[0].localeCompare(b[0])).forEach(([site,dates])=>{
      const siteGroup=document.createElement('section');siteGroup.className='note-site-group';
      const heading=document.createElement('h4');heading.textContent=site;siteGroup.append(heading);
      [...dates.entries()].sort((a,b)=>b[0].localeCompare(a[0])).forEach(([day,notes])=>{
        const dateHeading=document.createElement('h5');dateHeading.textContent=day;siteGroup.append(dateHeading);
        notes.forEach(item=>{
          const card=document.createElement('article');card.className='note-card';
          const content=document.createElement('div'),meta=document.createElement('small');
          meta.textContent=`${item.category} · ${new Date(item.created).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`;
          content.append(meta);if(item.kind==='voice'&&item.audio instanceof Blob){const audio=document.createElement('audio');audio.controls=true;audio.src=URL.createObjectURL(item.audio);voiceUrls.push(audio.src);content.append(audio)}else{const p=document.createElement('p');p.textContent=item.text||'';content.append(p)}
          card.append(content,makeDelete(()=>remove('notes',item.id,renderNotes)));siteGroup.append(card);
        });
      });root.append(siteGroup);
    });
  });
}
$('#note-form').addEventListener('submit',e=>{e.preventDefault();const text=$('#note-text').value.trim();if(!text)return;save('notes',{id:makeId(),created:Date.now(),category:$('#note-category').value,site:$('#site-name').value.trim(),visitId:currentVisitId,text},()=>{$('#note-text').value='';renderNotes();toast('Note saved on this device.')})});
let recorder=null, microphone=null, voiceChunks=[], unsavedVoice=null, voiceMeta=null, recordingFailed=false;
const voiceStatus=$('#voice-status');
function voiceButtons(recording){$('#record-voice').hidden=recording;$('#stop-voice').hidden=!recording;$('#voice-category').disabled=recording}
function stopMicrophone(){if(microphone)microphone.getTracks().forEach(track=>track.stop());microphone=null}
async function saveVoice(){
  if(!unsavedVoice)return;
  const button=$('#retry-voice');button.disabled=true;voiceStatus.textContent='Saving recording on this device…';
  try{
    await new Promise((resolve,reject)=>{const tx=db.transaction('notes','readwrite');tx.objectStore('notes').put(unsavedVoice);tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error('Could not save'));});
    unsavedVoice=null;voiceBusy=false;button.hidden=true;$('#record-voice').disabled=false;voiceStatus.textContent='Voice note saved on this device.';renderNotes();
  }catch(error){console.error(error);voiceBusy=true;button.hidden=false;$('#record-voice').disabled=true;voiceStatus.textContent='Recording not saved. Check device storage and tap Retry. Keep this page open.'}
  finally{button.disabled=false}
}
$('#record-voice').addEventListener('click',async()=>{
  if(voiceBusy||!db||!currentVisitId)return;
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia||typeof MediaRecorder==='undefined'){voiceStatus.textContent='Voice recording is not supported here. Try Android Chrome over HTTPS.';return}
  voiceBusy=true;$('#record-voice').disabled=true;voiceStatus.textContent='Requesting microphone permission…';
  try{
    voiceMeta={id:makeId(),created:Date.now(),kind:'voice',visitId:currentVisitId,site:$('#site-name').value.trim(),category:$('#voice-category').value};
    microphone=await navigator.mediaDevices.getUserMedia({audio:true});
    voiceChunks=[];recordingFailed=false;recorder=new MediaRecorder(microphone);
    recorder.ondataavailable=event=>{if(event.data&&event.data.size)voiceChunks.push(event.data)};
    recorder.onerror=()=>{recordingFailed=true;voiceStatus.textContent='Recording failed. Please try again.';voiceChunks=[];stopMicrophone();voiceBusy=false;voiceButtons(false);$('#record-voice').disabled=false};
    recorder.onstop=()=>{stopMicrophone();voiceButtons(false);if(recordingFailed){voiceBusy=false;$('#record-voice').disabled=false;return}if(!voiceChunks.length){voiceBusy=false;$('#record-voice').disabled=false;voiceStatus.textContent='No audio was captured. Please try again.';return}unsavedVoice={...voiceMeta,audio:new Blob(voiceChunks,{type:recorder.mimeType||voiceChunks[0].type||'audio/webm'})};voiceChunks=[];saveVoice()};
    recorder.start();voiceButtons(true);voiceStatus.textContent='Recording… tap Stop & save when finished.';
  }catch(error){stopMicrophone();voiceBusy=false;voiceButtons(false);$('#record-voice').disabled=false;voiceStatus.textContent='Microphone unavailable or permission denied. Allow microphone access and try again.';console.error(error)}
});
$('#stop-voice').addEventListener('click',()=>{if(recorder&&recorder.state!=='inactive'){voiceStatus.textContent='Stopping recording…';$('#stop-voice').disabled=true;recorder.stop();$('#stop-voice').disabled=false}});
$('#retry-voice').addEventListener('click',saveVoice);
window.addEventListener('beforeunload',event=>{if(voiceBusy){event.preventDefault();event.returnValue=''}});
// Android packages its own offline assets. Avoid a service-worker cache serving an older APK's files.
if('serviceWorker' in navigator && !(window.Capacitor && window.Capacitor.isNativePlatform())){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>console.warn('Offline app setup failed')))}
