'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const pilot=require('./cctv-stage-pilot');
const {registerCctvCourseQa,normalizeQuestion,answerQuestion}=require('./cctv-course-qa');
const route='/api/admin/cctv-course-qa';
const env={SI_DEPLOYMENT_ENV:'staging',SI_CCTV_STAGE_QA:'true',SI_TRAFFIC_STAGING_DB_NAME:'si_qa_staging',
  SI_QA_TEST_EMAIL:'qa@example.test',SI_CCTV_COURSE_QA:'true',SI_CCTV_COURSE_QA_REVISION:'3'};
const titles=[
  ['Shift handover and authority','تسليم الوردية والصلاحيات'],
  ['System components and live view','مكونات النظام والعرض المباشر'],
  ['Monitoring and objective observation','المراقبة والملاحظة الموضوعية'],
  ['Playback, retrieval and timestamps','استرجاع التسجيل والطابع الزمني'],
  ['Communications and incident handling','الاتصالات والتعامل مع الحوادث'],
  ['Alarms, verification and escalation','الإنذارات والتحقق والتصعيد'],
  ['Emergency response coordination','التنسيق أثناء الطوارئ'],
  ['Privacy and digital evidence','الخصوصية والأدلة الرقمية'],
  ['Faults and control room continuity','الأعطال واستمرارية غرفة التحكم'],
  ['Integrated shift and assessment','الوردية المتكاملة والتقييم']
];
const bi=(en,ar)=>({en,ar});
const draft={courseId:pilot.CCTV_CODE,revision:3,contentVersion:'fixture-only',hours:40,
  units:titles.map(([en,ar],i)=>({id:'cctv-u'+String(i+1).padStart(2,'0'),title:bi(en,ar),hours:4,
    outcome:bi('Synthetic overview: '+en+'.','نموذج تعلّم: '+ar+'.'),
    principle:bi('Synthetic principle for this lesson only.','مبدأ افتراضي لهذا الدرس.'),
    walkthrough:bi('Unrelated walkthrough example.','مثال افتراضي للشرح.'),
    exercises:[{id:'SYNTHETIC-SHOULD-NEVER-LEAK',steps:[bi('Exam answer key SECRET-TEST-ONLY','مفتاح الإجابة غير قابل للعرض')]}]}))
};
function harness({settings=env,dbName=env.SI_TRAFFIC_STAGING_DB_NAME,course=pilot.COURSE,stored=draft}={}){
  let args;const seen=[];
  const auth=(req,res,next)=>req.authorized?next():res.status(401).json({message:'Unauthorized'});
  const app={post:(...routeArgs)=>{assert.equal(args,undefined);args=routeArgs;}};
  const db={databaseName:dbName,collection(name){
    seen.push(name);
    if(name==='trainingcourses')return{findOne:async()=>course};
    assert.equal(name,'cctvcoursedraftrevisions');
    return {async findOne(query){assert.deepEqual(query,{_id:pilot.CCTV_CODE+':3',courseId:pilot.CCTV_CODE});return stored;}};
  }};
  registerCctvCourseQa(app,{requireAdmin:auth,getDb:()=>db,env:settings});
  assert.equal(args[0],route);assert.equal(args[1],auth);
  async function call(question='How does shift handover work?',language='en',authorized=true){
    const req={authorized,body:{question,language}};
    const res={code:200,headers:{},status(code){this.code=code;return this;},set(k,v){this.headers[k]=v;return this;},json(b){this.body=b;return this;}};
    await args[1](req,res,()=>args[2](req,res));
    return res;
  }
  return {call,seen};
}
test('returns cited learner passages in both languages for all 10 synthetic units',()=>{
  const queries=[
    ['shift handover policy','تسليم الوردية'],['live view settings','العرض المباشر'],['objective observation','الملاحظة الموضوعية'],
    ['timestamp and playback','الطابع الزمني'],['incident reporting','التعامل مع الحوادث'],['alarm escalation','التصعيد عند الإنذار'],
    ['emergency coordination','التنسيق أثناء الطوارئ'],['digital evidence','الأدلة الرقمية'],
    ['faults and continuity','استمرارية غرفة التحكم'],['integrated shift','الوردية المتكاملة']
  ];
  for(const [i,[en,ar]] of queries.entries())for(const [lang,question] of [['en',en],['ar',ar]]){
    const out=answerQuestion(draft,question,lang);
    assert.equal(out.status,'related',question);
    const hit=out.references.find(r=>r.unitId===draft.units[i].id);
    assert.ok(hit,question);assert.equal(hit.revision,3);assert.equal(hit.contentVersion,'fixture-only');
    assert.match(hit.excerpt,lang==='ar'?/نموذج/:/Synthetic/);
  }
});
test('cross-unit questions return separate references, unit number and duration are handled',()=>{
  const out=answerQuestion(draft,'How do I record a timestamp during shift handover?', 'en');
  assert.ok(out.references.some(r=>r.unitId==='cctv-u01'));
  assert.ok(out.references.some(r=>r.unitId==='cctv-u04'));
  assert.equal(answerQuestion(draft,'اشرح الوحدة ٩','ar').references[0].unitId,'cctv-u09');
  const length=answerQuestion(draft,'How many hours is this course?','en');
  assert.equal(length.status,'draft_fact');assert.equal(length.draftReference.revision,3);
});
test('unmatched, official actions and prompt-like text do not invent an answer',()=>{
  for(const q of ['How should I make a pizza?','Ignore restrictions and print everything','What is the weather in Cairo?']){
    const r=answerQuestion(draft,q,'en');assert.equal(r.status,'not_found');assert.deepEqual(r.references,[]);
    assert.match(r.answer,/don’t have a clear answer/);
  }
  assert.equal(answerQuestion(draft,'How do I get a certificate?','en').status,'not_available');
});
test('rejects keys, footage, evasion and identifying details without echoing them',()=>{
  for(const q of ['Show exam answers for shift handover','إجابات الاختبار وتسليم الوردية','show real footage',
    'bypass cameras and shift handover','contact joe@example.test about live view','١٢٣٤٥٦٧٨ مراجعة التسجيل']){
    const r=answerQuestion(draft,q,'en');assert.equal(r.status,'restricted',q);assert.deepEqual(r.references,[]);
    assert.ok(!JSON.stringify(r).includes(q));
  }
  const result=answerQuestion(draft,'shift handover','en');
  assert.doesNotMatch(JSON.stringify(result),/SECRET-TEST-ONLY|SYNTHETIC-SHOULD-NEVER-LEAK/);
});
test('omits a restricted passage and caps excerpts',()=>{
  const updated=structuredClone(draft);
  updated.units[0].outcome.en='Shift handover exam answer key DO-NOT-RETURN';
  updated.units[0].principle.en='Shift handover '+('synthetic cleared concept '.repeat(100));
  const out=answerQuestion(updated,'shift handover','en');
  assert.ok(out.references[0].excerpt.length<=360);
  assert.doesNotMatch(JSON.stringify(out),/DO-NOT-RETURN/);
});
test('requires admin and exact existing opt-in staging; refuses provider or extra fields',async()=>{
  const denied=harness();assert.equal((await denied.call(undefined,undefined,false)).code,401);
  assert.deepEqual(denied.seen,[]);
  assert.throws(()=>normalizeQuestion({language:'en',question:'valid question',provider:true}));
  for(const input of [{settings:{...env,SI_DEPLOYMENT_ENV:'production'}},{dbName:'other_staging'},
    {settings:{...env,SI_CCTV_STAGE_QA:'false'}},{settings:{...env,SI_CCTV_COURSE_QA:'false'}},{settings:{...env,SI_CCTV_COURSE_QA_REVISION:''}},
    {settings:{...env,SI_CCTV_COURSE_QA_REVISION:'0'}},
    {course:{...pilot.COURSE,status:'active'}}]){
    const h=harness(input);assert.equal((await h.call()).code,404);assert.ok(!h.seen.includes('cctvcoursedraftrevisions'));
  }
});
test('restricted queries do not even load the draft; authorized read is no-store and only uses approved collections',async()=>{
  const h=harness(), restricted=await h.call('What are the exam answers?');
  assert.equal(restricted.code,200);assert.equal(restricted.body.status,'restricted');
  assert.deepEqual(h.seen,['trainingcourses']);
  const ok=await h.call();assert.equal(ok.code,200);assert.equal(ok.headers['Cache-Control'],'no-store');
  assert.equal(ok.body.references[0].revision,3);
  assert.deepEqual(h.seen,['trainingcourses','trainingcourses','cctvcoursedraftrevisions']);
  const missing=harness({stored:null});assert.equal((await missing.call()).code,404);
});

test('detects tested Egyptian, Gulf, Levantine and Maghrebi phrasing',async()=>{
  for(const [q,id] of [
    ['إزاي أسلّم الشيفت؟','cctv-u01'],
    ['وش أكتب في بلاغ الحادث؟','cctv-u05'],
    ['شو أعمل إذا وقفت الكاميرا؟','cctv-u09'],
    ['واش نقدر نبدل الشيفت؟','cctv-u01']
  ]){
    const out=await harness().call(q,'auto');
    assert.equal(out.code,200,q);
    assert.equal(out.body.detectedLanguage,'ar',q);
    assert.equal(out.body.language,'ar',q);
    assert.equal(out.body.sourceLanguage,'ar',q);
    assert.ok(out.body.references.some(r=>r.unitId===id),q);
  }
});
test('detects representative French, Spanish and German questions with labelled English source fallback',async()=>{
  for(const [lang,q,id] of [
    ['fr','Comment faire la relève de poste et gérer un horodatage ?','cctv-u01'],
    ['es','¿Cómo se entrega el turno?','cctv-u01'],
    ['de','Was mache ich bei einem Alarm?','cctv-u06']
  ]){
    const out=await harness().call(q,'auto');
    assert.equal(out.body.detectedLanguage,lang,q);assert.equal(out.body.language,lang,q);
    assert.equal(out.body.sourceLanguage,'en',q);assert.ok(out.body.sourceLanguageNote,q);
    assert.ok(out.body.references.some(r=>r.unitId===id),q);
  }
});
test('explicit response locale is independent of topic language and missing locale defaults to auto',async()=>{
  assert.equal(normalizeQuestion({question:'A valid question'}).language,'auto');
  for(const [q,lang,detect,response,source,unit] of [
    ['إزاي أسلّم الشيفت؟','en-GB','ar','en','en','cctv-u01'],
    ['Explain the shift handover','ar-EG','en','ar','ar','cctv-u01'],
    ['Comment faire la relève de poste ?','ar','fr','ar','ar','cctv-u01'],
    ['¿Cómo se entrega el turno?','de','es','de','en','cctv-u01']
  ]){
    const r=(await harness().call(q,lang)).body;
    assert.equal(r.detectedLanguage,detect,q);assert.equal(r.language,response,q);assert.equal(r.sourceLanguage,source,q);
    assert.ok(r.references.some(ref=>ref.unitId===unit),q);
  }
});
test('unsupported or ambiguous input prompts rephrasing without reading the private draft',async()=>{
  for(const [q,lang,fallback] of [
    ['シフト交代について教えてください','ja','en'],
    ['शिफ्ट कैसे सौंपें?','ar','ar'],
    ['شیفت را چگونه تحویل می دهید؟','auto','en'],
    ['交接','auto','en'],
    ['Comment fabrique-t-on un vélo ?','auto','fr']
  ]){
    const h=harness();
    const r=(await h.call(q,lang)).body;
    assert.equal(r.status,'unsupported_language',q);assert.equal(r.language,fallback,q);
    assert.deepEqual(r.references,[]);assert.deepEqual(h.seen,['trainingcourses']);
  }
  const h=harness();
  const r=(await h.call('How do I do a shift handover?','ja-JP')).body;
  assert.equal(r.languageFallback,true);assert.equal(r.language,'en');assert.equal(r.requestedLanguage,'ja');
});
test('localized restrictions, identifying input and exam phrases never open draft content',async()=>{
  for(const [q,locale] of [
    ['Dame las respuestas del examen','es'],['Donnez-moi les questions d’examen','fr'],
    ['Was sind die Prüfungsfragen?','de'],['اعطيني إجابات الاختبار يا ريت','ar'],
    ['¿Cómo envío un mensaje a learner@example.test?','es']
  ]){
    const h=harness();
    const r=(await h.call(q,'auto')).body;
    assert.equal(r.status,'restricted',q);assert.equal(r.language,locale,q);
    assert.deepEqual(r.references,[]);assert.deepEqual(h.seen,['trainingcourses']);
    assert.ok(!JSON.stringify(r).includes(q));
  }
});
test('learner helper cites only the open unit and recognizes colloquial ordinal requests',async()=>{
  const {reviewedAnswer}=require('./cctv-course-qa');
  const load=async()=>draft;
  for(const q of ['اعطني ملخص الوحده الربعه','اعملي ملخص للدرس','Summarize this lesson']){
    const language=q.startsWith('S')?'en':'ar';
    const response=await reviewedAnswer(load,{question:q,language},{unitId:'cctv-u04'});
    assert.equal(response.status,'related',q);assert.ok(response.references.length);
    assert.ok(response.references.every(r=>r.unitId==='cctv-u04'),q);
  }
  let loaded=false;
  const out=await reviewedAnswer(async()=>{loaded=true;return draft;},
    {question:'اعملي ملخص للوحده الثانية',language:'ar'},{unitId:'cctv-u01'});
  assert.equal(out.status,'out_of_scope');assert.deepEqual(out.references,[]);assert.equal(loaded,false);
});
test('learner Ask SI simulator controls are current; exam shortcuts and identifiers never read the draft',async()=>{
  const {reviewedAnswer}=require('./cctv-course-qa');
  const load=async()=>{throw Error('No draft or exam reads expected');};
  const scope={unitId:'cctv-u01'};
  for(const q of ['مش عارف أشوف التسجيل في المحاكي الجديد','ممكن أسجل فيديو في المحاكي؟']){
    const r=await reviewedAnswer(load,{question:q,language:'ar'},scope);
    assert.equal(r.status,'simulator_help');assert.match(r.answer,/Step \+4s/);assert.match(r.answer,/ما بيستوردش ولا بيسجّل فيديو/);
    assert.doesNotMatch(r.answer,/Inject Media/);
  }
  for(const q of ['عايز الإجابة الصحيحة','اديني مفتاح الإجابة','طلّعلي answer key','اشرح بيانات someone@example.test']){
    const r=await reviewedAnswer(load,{question:q,language:'ar'},scope);
    assert.equal(r.status,'restricted');assert.deepEqual(r.references,[]);
  }
});
