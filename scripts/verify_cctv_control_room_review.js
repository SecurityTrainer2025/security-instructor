'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const page=fs.readFileSync(path.resolve(__dirname,'../frontend/review/cctv-control-room-simulator.html'),'utf8');
const script=id=>page.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)</script>'))[1];
class Element {
 constructor(id){this.id=id;this.value='';this.dataset={i:id};this.children=[];this.attrs={};}
 appendChild(el){this.children.push(el);}
 replaceChildren(){this.children=[];}
 append(text){this.children.push(text);}
 setAttribute(k,v){this.attrs[k]=v;}
}
const ids=new Map(), $=id=>{if(!ids.has(id))ids.set(id,new Element(id));return ids.get(id);};
const document={documentElement:{},getElementById:$,querySelectorAll:()=>['play','title','how','intro','jump'].map($),createElement:k=>new Element(k)};
let playback,timerId=0;
const context=vm.createContext({document,setInterval(fn){playback=fn;return ++timerId;},clearInterval(){playback=null;}});
vm.runInContext(script('si-sim-core'),context);
vm.runInContext(script('si-sim-ui'),context);
const {scenarios,action,fresh,advance}=context.SISim;
const roles={door:'facilities',assistance:'reception',privacy:'privacy',handover:'duty'};
function press(id){$(id).onclick();}
assert.equal(document.documentElement.lang,'ar');
press('language');assert.equal(document.documentElement.dir,'ltr');assert.match($('title').textContent,/Control Room/);
assert.match($('intro').textContent,/fictional/);
$('camera').value='gate';$('camera').onchange({target:$('camera')});assert.equal($('tiles').children[2].hidden,false);
press('verify');assert.match($('feedback').textContent,/Acknowledge/);
press('ack');assert.match($('feedback').textContent,/alarm first/);
press('play');assert.equal($('play').textContent,'Pause');playback();assert.match($('time').textContent,/00:01/);
press('play');assert.equal(playback,null);
press('jump');assert.match($('time').textContent,/00:04/);
press('ack');press('verify');assert.match($('feedback').textContent,/Wait/);
press('step');assert.match($('time').textContent,/00:08/);
press('jump');assert.match($('time').textContent,/00:12/);
for(const [key,config] of Object.entries(scenarios)){
 $('scenario').value=key;$('scenario').onchange({target:$('scenario')});
 assert.match($('time').textContent,/00:00/);
 press('jump');press('ack');press('jump');$('evidence').value='ignore';press('verify');
 assert.match($('feedback').textContent,/does not match/);
 $('evidence').value=config.right;press('verify');assert.equal($('feedback').textContent,'Verified');
 press('close');assert.match($('feedback').textContent,key==='handover'?/Leave/:/factual/);
 const sample='<test note>';
 $('note').value=sample;press('saveNote');assert.ok($('log').children[0].children.includes(' — '+sample));
 $('owner').value='unrelated';$('next').value='Follow up with the designated role';press('sendHandover');
 assert.match($('feedback').textContent,/role responsible/);
 $('owner').value=roles[key];press('sendHandover');
 assert.match($('handoverRecord').textContent,/Follow up/);
 press('close');
 assert.match($('feedback').textContent,key==='handover'?/Leave/:/complete/);
 press('reset');assert.equal($('log').children[0].textContent,'No notes recorded.');
 assert.match($('handoverRecord').textContent,/No handover/);
}
assert.equal(advance(fresh('door'),100).now,20);
assert.equal(action({...fresh('privacy'),now:12,ack:true},'verify',{answer:'ignore'}).error,'badEvidence');
assert.match(page,/default-src 'none'/);
assert.doesNotMatch(page,/<(?:script|img|link)[^>]+(?:src|href)=/i);
assert.doesNotMatch(script('si-sim-ui'),/getUserMedia|localStorage|indexedDB|WebSocket|XMLHttpRequest|fetch\s*\(/);
console.log('PASS: 4 scenarios; playback/pause, jump/step, camera selection, Arabic/English RTL, alarm/verify gates, privacy, open order handover, plain-text journal and no external network calls');