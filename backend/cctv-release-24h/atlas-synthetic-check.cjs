'use strict';
// Deliberately generated mock questions and fabricated learner IDs only.
// This test never loads source content, user information, or the instructor bank.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {MongoClient}=require('mongodb'),{createApp}=require('./start-qa');
const {allCheckpoints,ids,critical}=require('./release');
const {COLLECTION}=require('./mongo-store');
const {BASE}=require('./routes');
const config={SI_DEPLOYMENT_ENV:'staging',SI_CCTV_24H_QA_ENABLED:'true',SI_CCTV_24H_DB_NAME:'si_cctv_qa_staging'};
const dbName=config.SI_CCTV_24H_DB_NAME;
const admin=crypto.randomBytes(32).toString('base64url');
const pair=s=>({ar:'اختبار وهمي '+s,en:'Synthetic test '+s});
const groups=new Map();
for(const [label,n] of [...allCheckpoints.map(c=>[c.checkpoint,5]),['final',30]]){
 groups.set(label,{version:'cctv-24h-v2',items:Array.from({length:n},(_,i)=>({id:'q'+i,kind:label==='final'?'final':'lesson',unit:1,prompt:pair('question '+label+' '+i),choices:['A','B','C'].map(id=>({id,text:pair('choice '+id+' '+i)})),answer:'B'}))});
}
const dq=Array.from({length:10},(_,i)=>({id:'q'+i,prompt:pair('diagnostic '+i),choices:['A','B','C'].map(c=>pair('diagnostic choice '+c+' '+i))}));
const diagnosticProvider={publicQuestions:()=>dq,grade:answers=>Object.keys(answers).length===10?Object.values(answers).filter(v=>v===1).length:null};
const release={course:{registrationOpen:false,id:'CRS-CCTV-001',nameEn:'Synthetic QA sample',nameAr:'عينة اختبار وهمية',durationHours:24,trainingTopics:Array.from({length:11},(_,i)=>['Synthetic unit '+(i+1),'وحدة اختبارية '+(i+1),String(i+1)])},privateGroups:groups,diagnosticProvider};
let mongo,server,url,db,clock=Date.now();
const connectionString=process.env.SI_CCTV_24H_MONGODB_URI;
const parsed=new URL(connectionString);assert.equal(parsed.protocol,'mongodb+srv:');
parsed.pathname='/'+dbName;
const uri=parsed.toString();
async function launch(){
 mongo=new MongoClient(uri,{serverSelectionTimeoutMS:45000,connectTimeoutMS:10000});await mongo.connect();db=mongo.db(dbName);
 assert.equal(db.databaseName,dbName);
 await db.collection(COLLECTION).createIndex({digest:1},{unique:true});
 await db.collection(COLLECTION).createIndex({expiresAt:1},{expireAfterSeconds:0});
 const app=createApp({db,release,env:config,adminToken:admin,now:()=>clock});
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));url='http://127.0.0.1:'+server.address().port+BASE;config.SI_CCTV_24H_VERIFY_ORIGIN=url.replace(BASE,'');
}
async function close(){if(server){await new Promise(r=>server.close(r));server=null;}if(mongo){await mongo.close();mongo=null;}}
async function call(route,token,body,expected=200){const r=await fetch(url+route,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.equal(r.status,expected,'Unexpected HTTP status for '+route);return r.json();}
const answers=(at,group,n,lang='en')=>at.questions.map((q,i)=>{const item=groups.get(group).items.find(it=>it.prompt[lang]===q.prompt);const correct=item.choices.find(c=>c.id===item.answer).text[lang];return {questionId:q.id,choiceId:q.choices.find(c=>i<n?c.text===correct:c.text!==correct).id};});
const maxChecks=()=>Object.fromEntries(ids.map(id=>[id,2]));
const created=[];
async function enroll(){const r=await call('/admin/enroll',admin,{});created.push(r.id);return r;}
async function run(){
 try{
  await launch();
  const marker=db.collection('si_cctv_qa_smoke_marker');
  const previous=await marker.findOne({_id:'hosted-smoke'});
  console.log(previous?'PASS marker from previous hosted boot persisted':'INFO no previous hosted boot marker yet');
  await marker.updateOne({_id:'hosted-smoke'},{$set:{lastRun:new Date(),synthetic:true}},{upsert:true});
  console.log('PASS connected to isolated MongoDB Atlas and created QA-only indexes');
  await call('/admin/enroll','not-admin',{},401);
  const a=await enroll(),b=await enroll();await call('/learner/status','not-learner',undefined,401);
  await call('/admin/'+a.id+'/practical',a.token,{checks:maxChecks()},401);
  console.log('PASS assessor/learner roles separated and unauthorized requests denied');
  const d=await call('/learner/diagnostic/open',a.token,{language:'en'});assert.equal(d.questions.length,10);assert.ok(!JSON.stringify(d).includes('"correct"'));
  await call('/learner/diagnostic',a.token,{ticket:d.ticket,answers:d.questions.map(q=>({questionId:q.id,choiceId:q.choices[0].id}))});
  const at=await call('/learner/open',a.token,{checkpoint:'foundation-01',language:'en'});assert.ok(!JSON.stringify(at).includes('"correct"'));
  await close();await launch();
  assert.deepEqual(await call('/learner/outstanding',a.token),at);
  assert.equal((await call('/learner/status',b.token)).next,'diagnostic');
  assert.equal(await call('/learner/outstanding',b.token),null);
  await call('/learner/submit',b.token,{ticket:at.ticket,answers:answers(at,'foundation-01',5)},400);
  console.log('PASS actual database persistence across API process recreation; cross-learner attempt blocked');
  let r=await call('/learner/submit',a.token,{ticket:at.ticket,answers:answers(at,'foundation-01',3)});assert.equal(r.passed,false);
  const retake=await call('/learner/open',a.token,{checkpoint:'foundation-01',language:'en'});
  r=await call('/learner/submit',a.token,{ticket:retake.ticket,answers:answers(retake,'foundation-01',4)});assert.equal(r.passed,true);
  await call('/learner/submit',a.token,{ticket:retake.ticket,answers:answers(retake,'foundation-01',4)},400);
  for(const c of allCheckpoints.slice(1)){const t=await call('/learner/open',a.token,{checkpoint:c.checkpoint,language:'en'});assert.equal((await call('/learner/submit',a.token,{ticket:t.ticket,answers:answers(t,c.checkpoint,4)})).passed,true);}
  const f=await call('/learner/open',a.token,{checkpoint:'final',language:'en'});assert.equal((await call('/learner/submit',a.token,{ticket:f.ticket,answers:answers(f,'final',20)})).passed,false);
  const f2=await call('/learner/open',a.token,{checkpoint:'final',language:'en'});assert.equal((await call('/learner/submit',a.token,{ticket:f2.ticket,answers:answers(f2,'final',21)})).passed,true);
  console.log('PASS 16 sequential checkpoints, 4/5 gate, final 21/30, and consumed tickets');
  const low=maxChecks();low[critical[0]]=1;assert.equal((await call('/admin/'+a.id+'/practical',admin,{checks:low})).passed,false);
  await call('/admin/'+a.id+'/sample',admin,{},409);assert.equal((await call('/admin/'+a.id+'/practical',admin,{checks:maxChecks()})).passed,true);
  await call('/admin/'+a.id+'/sample',admin,{},409);await call('/learner/feedback',a.token,{ratings:Array(10).fill(5)});
  await close();await launch();const cert=await call('/admin/'+a.id+'/sample',admin,{});assert.equal(cert.durationHours,24);assert.equal(cert.trainingTopics.length,11);assert.equal(cert.testingOnly,true);
  await call('/admin/'+a.id+'/sample',a.token,{},401);await call('/admin/'+b.id+'/sample',admin,{},409);
  console.log('PASS actual persisted critical rule and feedback; 24-hour/11-unit synthetic certificate object after restart');
  assert.equal((await call('/admin/'+a.id+'/sample',admin,{})).certificateId,cert.certificateId);
  const qr=await fetch(url+'/sample-qr/'+cert.certificateId);assert.equal(qr.status,200);
  const picture=require('pngjs').PNG.sync.read(Buffer.from(await qr.arrayBuffer()));
  const decoded=require('jsqr')(Uint8ClampedArray.from(picture.data),picture.width,picture.height);
  assert.equal(decoded?.data,url+'/verify-sample/'+cert.certificateId);
  const response=await fetch(decoded.data);assert.equal(response.status,200);
  const v=await response.json();assert.equal(v.validTrainingCredential,false);assert.equal(v.sampleRecognized,true);assert.equal(v.unitCount,11);assert.equal(v.durationHours,24);
  console.log('PASS actual QA verification endpoint and decoded PNG QR; not a valid credential');

  // Concurrent starts and access expiry, with a separate learner.
  const c=await enroll();const request=()=>fetch(url+'/learner/diagnostic/open',{method:'POST',headers:{authorization:'Bearer '+c.token,'content-type':'application/json'},body:JSON.stringify({language:'ar'})});
  const both=await Promise.all([request(),request()]);assert.equal(both.filter(res=>res.status===200).length,1);assert.ok(both.some(res=>[400,409].includes(res.status)));
  clock+=120*60*60*1000;await call('/learner/status',c.token,undefined,401);
  console.log('PASS actual atomic concurrent ticket gate and 120-hour access expiry');
  console.log('RESULT 7/7 Atlas-backed HTTP checks passed; fake content only; no live enrollment, public hosting or actual credentials.');
 }finally{
  if(!db&&created.length){console.error('Cleanup not verified; automatic TTL remains');}
  if(db&&created.length){const result=await db.collection(COLLECTION).deleteMany({_id:{$in:created}});console.log('Synthetic test rows removed:',result.deletedCount);assert.equal(result.deletedCount,created.length);}
  await close();
 }
}
run().catch(e=>{console.error('Atlas synthetic check incomplete:',e.name, e.code||'');process.exitCode=1;});
