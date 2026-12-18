'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const pilot=require('./cctv-stage-pilot');
const {normalizeBank,createAttempt,grade,registerCctvStageBank}=require('./cctv-stage-bank');
const {TRACK,POLICY,readLearnerProgress}=require('./cctv-learner-gates');
const latest='bank-fixture-1';
const path='/api/admin/cctv-qa-bank-attempts';
const env={SI_DEPLOYMENT_ENV:'staging',SI_CCTV_STAGE_QA:'true',SI_CCTV_LEARNER_QA:'true',
  SI_TRAFFIC_STAGING_DB_NAME:'si_private_bank_staging',SI_QA_TEST_EMAIL:'fixture@example.test',
  SI_CCTV_BANK_QA:'true',SI_CCTV_BANK_QA_VERSION:latest};
const clone=value=>JSON.parse(JSON.stringify(value));
const bi=value=>({en:value,ar:'عربي '+value});
function packet(){
  return {courseId:pilot.CCTV_CODE,version:latest,visibility:'instructor-server-only-do-not-publish',
    status:'draft-review-required',scopeNote:'Synthetic test only',
    rules:{lesson:{questions:5,minCorrect:4},final:{questions:30,minCorrect:21},
      practical:{minimumPercent:80,maximumCriticalFailures:0},shuffleChoicesOnServer:true},
    items:Array.from({length:10},(_,u)=>['lesson','final'].flatMap(kind=>
      Array.from({length:kind==='lesson'?5:3},(_,i)=>({
        id:'FROZEN-ITEM-'+kind+'-'+(u+1)+'-'+(i+1),unit:u+1,kind,prompt:bi('Fixture question '+(u+1)+' '+i),
        choices:['A','B','C'].map((id,index)=>({id,text:bi('Fixture choice '+(index+1))})),
        answer:'A',rationale:bi('PRIVATE-RATIONALE-DO-NOT-RETURN')
      })))).flat()};
}
function harness({settings=env,dbName=env.SI_TRAFFIC_STAGING_DB_NAME,course=pilot.COURSE,data=packet(),
  approved=()=>true,clock=()=>0,qa=null}={}){
  const routes={},seen=[];
  let ids=0;
  const makeId=()=>('00000000-0000-4000-8000-'+(++ids).toString(16).padStart(12,'0'));
  const auth=(req,res,next)=>req.allowed?next():res.status(401).json({message:'admin only'});
  const app={post:(url,...f)=>routes['POST '+url]=f,get:(url,...f)=>routes['GET '+url]=f};
  const db={databaseName:dbName,collection(name){
    if(name==='trainingcourses'){seen.push(name);return{findOne:async()=>course};}
    if(qa&&name==='enrollments')return{findOne:async q=>Object.entries(q).every(([k,v])=>qa.enrollment[k]===v)?qa.enrollment:null};
    if(qa&&name==='trainees')return{findOne:async q=>qa.enrollment.traineeId===q.traineeId?qa.trainee:null};
    if(qa&&name==='cctvlearnercheckresults')return{
      find:q=>({limit:n=>({toArray:async()=>qa.rows.filter(r=>Object.entries(q).every(([k,v])=>r[k]===v)).slice(0,n)})}),
      async insertOne(row){
        if(qa.rows.some(r=>r._id===row._id))throw Object.assign(Error('duplicate'),{code:11000});
        qa.rows.push(row);return{acknowledged:true};
      }
    };
    assert.equal(name,'cctvprivatebanks');
    return{async findOne(query,{projection}){
      assert.deepEqual(query,{courseId:pilot.CCTV_CODE,version:latest,qaApproved:true});
      seen.push(projection.packet?'bank-with-packet':'bank-approval-only');
      if(!approved())return null;
      return{courseId:pilot.CCTV_CODE,version:latest,qaApproved:true,...(projection.packet?{packet:data}:{})};
    }};
  }};
  registerCctvStageBank(app,{requireAdmin:auth,getDb:()=>db,env:settings,now:clock,makeId,random:()=>0});
  async function call(method,url,{allowed=true,token='fixture-session-1',body,attemptId,enrollmentId}={}){
    const res={code:200,headers:{},status(c){this.code=c;return this;},set(k,v){this.headers[k]=v;return this;},json(b){this.body=b;return this;}};
    const [middleware,handler]=routes[method+' '+url];
    const req={allowed,headers:{authorization:'Bearer '+token},body,params:{attemptId,enrollmentId}};
    assert.equal(middleware,auth);
    await middleware(req,res,()=>handler(req,res));return res;
  }
  return{call,seen,db};
}
const selection={kind:'lesson',unit:1,language:'en'};
const wrong=b=>({answers:b.questions.map(q=>({questionId:q.id,choiceId:q.choices.find(c=>c.text.endsWith('2')).id}))});
const right=b=>({answers:b.questions.map(q=>({questionId:q.id,choiceId:q.choices.find(c=>c.text.endsWith('1')).id}))});
test('validates strict private packet structure, exact rule bands, 10×5 checks and 3×10 finals',()=>{
  const n=normalizeBank(packet(),latest);assert.equal(n.items.length,80);assert.equal(n.items[0].rationale,undefined);
  for(const mutate of [
    p=>p.items.pop(),p=>p.rules.final.minCorrect=20,p=>p.items[0].id=p.items[1].id,
    p=>p.items[0].unit=11,p=>p.items[0].kind='final',p=>p.items[0].choices[1].id='A',
    p=>p.items[0].choices[1].text={...p.items[0].choices[0].text},
    p=>p.items[0].answer='D',p=>p.items[0].prompt.en='https://example.test/video',
    p=>p.items[0].prompt.ar=' ',p=>p.items[0].scoringHints='private',p=>p.visibility='public'
  ]){const p=packet();mutate(p);assert.throws(()=>normalizeBank(p,latest));}
  assert.throws(()=>normalizeBank(packet(),'other-version'));
});
test('projection returns only opaque IDs and text; exact scoring returns only the aggregate',()=>{
  let count=0;const bank=normalizeBank(packet(),latest);
  const opts={id:()=>String(++count),random:()=>0};
  const l=createAttempt(bank,selection,opts);
  assert.equal(l.publicView.questions.length,5);
  for(const item of l.publicView.questions){
    assert.deepEqual(Object.keys(item),['id','prompt','choices']);
    for(const c of item.choices)assert.deepEqual(Object.keys(c),['id','text']);
  }
  assert.doesNotMatch(JSON.stringify(l.publicView),/FROZEN-ITEM|rationale|PRIVATE-RATIONALE|answer/);
  assert.equal(l.publicView.questions[0].choices[0].text.endsWith('1'),false); // choice order did change
  const mixed=right(l.publicView);mixed.answers[0]=wrong(l.publicView).answers[0];
  assert.deepEqual(grade(l.privateKeys,mixed),{correct:4,total:5,passed:true});
  mixed.answers[1]=wrong(l.publicView).answers[1];
  assert.equal(grade(l.privateKeys,mixed).passed,false);
  const f=createAttempt(bank,{kind:'final',language:'ar'},opts);
  assert.equal(f.publicView.questions.length,30);
  const partial=right(f.publicView);for(let i=0;i<9;i++)partial.answers[i]=wrong(f.publicView).answers[i];
  assert.deepEqual(grade(f.privateKeys,partial),{correct:21,total:30,passed:true});
  partial.answers[9]=wrong(f.publicView).answers[9];assert.equal(grade(f.privateKeys,partial).passed,false);
});
test('rejects unknown, cross-attempt, missing and duplicate choices; client score is rejected',()=>{
  let count=0;const bank=normalizeBank(packet(),latest),opts={id:()=>String(++count),random:()=>0};
  const a=createAttempt(bank,selection,opts),b=createAttempt(bank,selection,opts);
  for(const change of[
    out=>out.answers.pop(),out=>out.answers[1]=out.answers[0],
    out=>out.answers[0].choiceId=b.publicView.questions[0].choices[0].id,
    out=>out.answers[0].questionId='raw-bank-id',out=>out.score=5
  ]){const given=right(a.publicView);change(given);assert.throws(()=>grade(a.privateKeys,given));}
});
test('readiness and creation require admin, exact staging, flags and separately approved revision',async()=>{
  for(const [input,code] of [
    [{settings:{...env,SI_DEPLOYMENT_ENV:'production'}},404],
    [{settings:{...env,SI_CCTV_BANK_QA:'false'}},404],
    [{settings:{...env,SI_CCTV_LEARNER_QA:'false'}},404],
    [{settings:{...env,SI_CCTV_BANK_QA_VERSION:''}},404],
    [{dbName:'wrong_staging'},404],[{course:{...pilot.COURSE,status:'active'}},404],[{approved:()=>false},404],
    [{data:{...packet(),items:[]}},503]
  ]){
    const h=harness(input);
    assert.equal((await h.call('GET',path+'/readiness')).code,code);
    assert.equal((await h.call('POST',path,{body:selection})).code,code);
  }
  const h=harness();assert.equal((await h.call('GET',path+'/readiness',{allowed:false})).code,401);
  assert.deepEqual(h.seen,[]);
  const r=await h.call('GET',path+'/readiness');assert.deepEqual(r.body,{ready:true,version:latest,units:10,lessonItems:50,finalItems:30,public:false});
  assert.equal(r.headers['Cache-Control'],'no-store');
});
test('attempt is session-bound and single use, including invalid submissions',async()=>{
  const h=harness();const a=(await h.call('POST',path,{body:selection})).body;
  const gradePath=path+'/:attemptId/grade';
  assert.equal((await h.call('POST',gradePath,{token:'different-admin',attemptId:a.attemptId,body:right(a)})).code,404);
  const res=await h.call('POST',gradePath,{attemptId:a.attemptId,body:right(a)});
  assert.deepEqual(res.body,{correct:5,total:5,passed:true});
  assert.equal((await h.call('POST',gradePath,{attemptId:a.attemptId,body:right(a)})).code,404);
  const b=(await h.call('POST',path,{body:selection})).body;
  assert.equal((await h.call('POST',gradePath,{attemptId:b.attemptId,body:{answers:[]}})).code,400);
  assert.equal((await h.call('POST',gradePath,{attemptId:b.attemptId,body:right(b)})).code,404);
  assert.equal(h.seen.filter(x=>x==='bank-approval-only').length,2);
});
test('revocation and expiry prevent grading; starts have a process cap',async()=>{
  let now=0,approved=true;
  const h=harness({clock:()=>now,approved:()=>approved});
  const r=(await h.call('POST',path,{body:selection})).body;
  approved=false;
  const gradePath=path+'/:attemptId/grade';
  assert.equal((await h.call('POST',gradePath,{attemptId:r.attemptId,body:right(r)})).code,404);
  approved=true;
  const expired=(await h.call('POST',path,{body:selection})).body;
  now=300000;
  assert.equal((await h.call('POST',gradePath,{attemptId:expired.attemptId,body:right(expired)})).code,404);
  for(let i=0;i<8;i++)assert.equal((await h.call('POST',path,{body:selection})).code,201);
  assert.equal((await h.call('POST',path,{body:selection})).code,429);
});

const boundPath=path+'/enrollments/:enrollmentId';
const gradePath=path+'/:attemptId/grade';
const enrollmentId='ENR-000001';
const boundSettings={...env,SI_CCTV_QA_GRADE_EVIDENCE:'true'};
const fixtures=()=>({enrollment:{courseId:pilot.CCTV_CODE,cctvTrack:TRACK,traineeId:'synthetic-id',enrollmentId,status:'active'},
  trainee:{email:'fixture@example.test',idNumber:'QA-CCTV-0123456789abcdef01'},rows:[]});
test('enrollment-bound QA refuses production, disabled writes and non-synthetic, inactive or other enrollments',async()=>{
  for(const change of [o=>o.enrollment.status='pending',o=>o.enrollment.cctvTrack='other',
    o=>o.trainee.idNumber='1234',o=>o.trainee.email='other@example.test']){
    const qa=fixtures();change(qa);
    const h=harness({settings:boundSettings,qa});
    assert.equal((await h.call('POST',boundPath,{enrollmentId,body:selection})).code,404);
    assert.deepEqual(qa.rows,[]);
  }
  for(const settings of [env,{...boundSettings,SI_DEPLOYMENT_ENV:'production'}]){
    const qa=fixtures();assert.equal((await harness({settings,qa}).call('POST',boundPath,{enrollmentId,body:selection})).code,404);
    assert.deepEqual(qa.rows,[]);
  }
});
test('one active synthetic learner progresses in order; exact persisted aggregates drive the next gate',async()=>{
  let clock=1700000000000;const qa=fixtures(),h=harness({settings:boundSettings,qa,clock:()=>++clock});
  const start=(body=selection)=>h.call('POST',boundPath,{enrollmentId,body});
  const save=(a,answers=right(a),token)=>h.call('POST',gradePath,{attemptId:a.attemptId,body:answers,token});
  assert.equal((await start({...selection,unit:2})).code,409);
  assert.equal((await start({kind:'final',language:'ar'})).code,409);
  const first=(await start()).body;
  assert.equal((await save(first,right(first),'another-session')).code,404);
  assert.deepEqual((await save(first,wrong(first))).body,{correct:0,total:5,passed:false,recorded:true});
  assert.equal((await readLearnerProgress(h.db,qa.enrollment)).nextStep.unitId,'cctv-u01');
  for(let unit=1;unit<=10;unit++){
    const started=await start({...selection,unit});assert.equal(started.code,201);
    assert.equal((await save(started.body)).body.recorded,true);
  }
  assert.equal((await readLearnerProgress(h.db,qa.enrollment)).nextStep.component,'final');
  const final=(await start({kind:'final',language:'ar'})).body;
  assert.equal((await save(final)).body.total,30);
  const progress=await readLearnerProgress(h.db,qa.enrollment);
  assert.equal(progress.eligible,false);assert.equal(progress.nextStep.component,'practical');
  assert.equal(qa.rows.length,12);assert.equal(qa.rows[1].attempt,2);assert.equal(qa.rows[1].policy,POLICY);
  assert.doesNotMatch(JSON.stringify(qa.rows),/rationale|answers|choiceId|fixture@example/);
});
test('bank approval, active enrollment and same attempt ordinal are rechecked at submit',async()=>{
  let clock=1700000000000,approved=true;
  const qa=fixtures(),h=harness({settings:boundSettings,qa,clock:()=>++clock,approved:()=>approved});
  const start=async()=>(await h.call('POST',boundPath,{enrollmentId,body:selection})).body;
  const save=b=>h.call('POST',gradePath,{attemptId:b.attemptId,body:right(b)});
  const a=await start(),b=await start();
  const results=await Promise.all([save(a),save(b)]);
  assert.deepEqual(results.map(r=>r.code).sort(),[200,409]);assert.equal(qa.rows.length,1);
  const next=async()=>(await h.call('POST',boundPath,{enrollmentId,body:{...selection,unit:2}})).body;
  const c=await next();approved=false;assert.equal((await save(c)).code,404);approved=true;
  const d=await next();qa.enrollment.status='cancelled';assert.equal((await save(d)).code,404);
  assert.equal(qa.rows.length,1);
});
