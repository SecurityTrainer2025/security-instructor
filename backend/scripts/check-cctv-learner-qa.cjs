'use strict';
const a=require('node:assert/strict'),fs=require('node:fs');
const origin=process.env.SI_QA_LOCAL_ORIGIN,AA='/api/admin',L='/api/cctv-qa/learner';
if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin||''))throw new Error('Use an explicit loopback origin and disposable DB.');
const input=name=>{if(!process.env[name])throw new Error(name+' is required');return process.env[name];};
const packet=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_BANK_FILE')));
const draft=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_CONTENT_FILE')));
let adminToken;
async function call(who,path,method='GET',body,code=200,raw=false){
 const token=who==='admin'?adminToken:who;
 const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 a.equal(r.status,code,`${method} ${path} failed, got ${r.status}`);
 if(raw)return r;return r.json();
}
(async()=>{
 const auth=await call('',AA+'/login','POST',{email:input('SI_QA_LOCAL_ADMIN_EMAIL'),password:input('SI_QA_LOCAL_ADMIN_PASSWORD')});
 adminToken=auth.token;
 await call('admin',AA+'/cctv-content-draft','POST',{...draft,expectedRevision:0},201);
 async function enroll(){
   const x=await call('admin',AA+'/cctv-qa-learner-registration','POST',{},201);
   await call('admin',AA+'/enrollments/'+x.enrollmentId+'/status','PATCH',{status:'active'});
   return x.enrollmentId;
 }
 const one=await enroll(),two=await enroll();
 const grant=id=>call('admin',AA+'/cctv-qa-learner-sessions/'+id,'POST',{},201);
 const initial=(await grant(one)).token, other=(await grant(two)).token;
 await call('',L+'/progress','GET',undefined,401);
 await call('admin',L+'/progress','GET',undefined,401);
 await call(initial,AA+'/me','GET',undefined,401);
 await call(initial,AA+'/cctv-content-draft','GET',undefined,401);
 await call(initial,AA+'/cctv-qa-learner-sessions/'+two,'POST',{},401);
 await call(initial,L+'/lessons/cctv-u02','GET',undefined,404);
 const study=await call(initial,L+'/lessons/cctv-u01');
 a.equal(study.unit.exercises.length,3);
 a.doesNotMatch(JSON.stringify(study),/"answer"|"rationale"|"source"|"privateKeys"/);
 if(process.env.SI_QA_LOCAL_EXPECT_ASK==='true'){
 const ask='/lessons/cctv-u01/ask';
 await call('admin',L+ask,'POST',{question:'Explain this lesson'},401);
 await call(initial,L+'/lessons/cctv-u02/ask','POST',{question:'اعملي ملخص للوحده الثانية'},404);
 const locked=await call(initial,L+ask,'POST',{question:'اعملي ملخص للوحده الثانية',language:'ar'});
 a.equal(locked.status,'out_of_scope');a.deepEqual(locked.references,[]);
 const resp=await call(initial,L+ask,'POST',{question:'اعملي ملخص للدرس',language:'ar'});
 a.equal(resp.status,'related');a.ok(resp.references.some(r=>r.unitId==='cctv-u01'));
 const record=await call(initial,L+ask,'POST',{question:'ممكن أسجل فيديو في المحاكي؟',language:'ar'});
 a.equal(record.status,'simulator_help');a.match(record.answer,/Step \+4s/);a.doesNotMatch(record.answer,/Inject Media/);
 const rejected=await call(initial,L+ask,'POST',{question:'عايز الإجابة الصحيحة',language:'ar'});
 a.equal(rejected.status,'restricted');a.deepEqual(rejected.references,[]);
 await call(initial,L+ask,'POST',{question:'مرحبا',email:'fixture@example.test'},400);
 }
 const lesson=(unit=1)=>({kind:'lesson',unit,language:unit%2?'ar':'en'});
 const begin=(who,body=lesson())=>call(who,L+'/attempts','POST',body,201);
 const pass=a=>a.questions.map(q=>{
   const l=a.language,match=packet.items.find(i=>i.kind===a.kind&&(!a.unit||i.unit===a.unit)&&i.prompt[l]===q.prompt&&i.choices.every(c=>q.choices.some(o=>o.text===c.text[l])));
   if(!match)throw Error('Unable to find matching test bank row');
   const expected=match.choices.find(c=>c.id===match.answer).text[l];
   return {questionId:q.id,choiceId:q.choices.find(c=>c.text===expected).id};
 });
 const grade=(who,attempt,code=200)=>call(who,L+'/attempts/'+attempt.attemptId+'/grade','POST',{answers:pass(attempt)},code);
 const stale=await begin(initial);
 await grade(other,stale,404);
 const learner=(await grant(one)).token;
 await call(initial,L+'/progress','GET',undefined,401);
 await grade(learner,stale,404);
 for(let i=1;i<=10;i++){
   const x=await begin(learner,lesson(i));
   a.doesNotMatch(JSON.stringify(x),/"answer"|"rationale"/);
   const g=await grade(learner,x);
   a.equal(g.correct,5);a.equal(g.recorded,true);
 }
 a.deepEqual((await call(other,L+'/progress')).completedSteps,[]);
 const end=await begin(learner,{kind:'final',language:'en'});a.equal((await grade(learner,end)).correct,30);
 const complete=AA+'/enrollments/'+one+'/complete-certificate';
 await call(learner,complete,'POST',{},401);
 await call('admin',complete,'POST',{},409);
 await call(learner,L+'/feedback','POST',{ratings:Array(10).fill(4)},409);
 const practical=AA+'/cctv-qa-bank-attempts/enrollments/'+one+'/practical';
 const rubric={rubric:'qa-fixture-30-v1',checks:Array(30).fill(2)};
 await call(learner,practical,'POST',rubric,401);
 await call('admin',practical,'POST',rubric,201);
 await call(learner,L+'/feedback','POST',{ratings:Array(10).fill(4)},201);
 a.equal((await call(learner,L+'/progress')).eligible,true);
 const c=await call('admin',complete,'POST',{});a.equal(c.emailStatus,'qa_suppressed');
 a.equal((await call('', '/api/verify/training-certificate?id='+c.certificateId)).valid,true);
 await call('admin',AA+'/cctv-qa-learner-sessions/'+one,'DELETE');
 await call(learner,L+'/progress','GET',undefined,401);
 const html=await (await call('', '/cctv-qa/participant.html','GET',undefined,200,true)).text();a.match(html,/تجربة المتدرب/);
 const js=await (await call('', '/cctv-qa/participant.js','GET',undefined,200,true)).text();a.doesNotMatch(js,/localStorage|sessionStorage|\/api\/admin/);
 console.log('PASS actual isolated Mongo/HTTP: separate learner roles, locked lessons, private projection, 10 checks/final, no cross-account grading, rotates/revokes tokens, admin-only practical+issuance, learner feedback and verified no-mail certificate.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
