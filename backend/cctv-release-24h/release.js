'use strict';
// Isolated QA component: deliberately not registered with the production server.
// Reuses the existing source validators and server-side randomized assessment engine.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {normalizeImport}=require('../cctv-content-drafts');
const {normalizeBank,createAttempt,grade}=require('../cctv-stage-bank');
const diagnostic=require('./diagnostic');
const manifest=require('./manifest.json');
const allCheckpoints=manifest.units.flatMap(u=>u.lessonCheckpoints.map(c=>({...c,unit:u.unit})));
const ids=manifest.units.flatMap(u=>u.exerciseIds);
const critical=manifest.practicalAssessment.criticalIds;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const bilingual=(ar,en)=>({ar,en});
function parseFoundation(text){
  const groups=text.split(/^### الدرس (\d+):[^\n]*$/m).slice(1);
  assert.equal(groups.length,12);
  const items=[];
  for(let x=0;x<groups.length;x+=2){
    const n=Number(groups[x]);assert.equal(n,x/2+1);
    const chunks=groups[x+1].split(/^\*\*(\d+)\. /m).slice(1);
    assert.equal(chunks.length,10);
    for(let j=0;j<chunks.length;j+=2){
      const q=Number(chunks[j]);assert.equal(q,j/2+1);
      const block=chunks[j+1];
      const lines=block.trim().split('\n');
      const ar=lines[0].replace(/\*\*$/,'');
      const en=lines[1].replace(/^\*\*|\*\*$/g,'');
      const choices=[...block.matchAll(/^- [أبج] \/ ([ABC]): (.+?) \| (.+)$/gm)]
        .map(m=>({id:m[1],text:bilingual(m[2],m[3])}));
      const answer=block.match(/Instructor key: [أبج] \/ ([ABC])\*\*/)?.[1];
      assert.ok(ar&&en&&answer&&choices.length===3);
      assert.deepEqual(choices.map(c=>c.id),['A','B','C']);
      items.push({id:'F'+n+'-'+q,unit:n,kind:'lesson',prompt:bilingual(ar,en),choices,answer});
    }
  }
  assert.equal(items.length,30);
  return items;
}
function buildRelease({contentBytes,foundationBytes,bankBytes,foundationLearnerBytes}){
  let foundationLearner=null;
  if(foundationLearnerBytes){
    assert.equal(hash(foundationLearnerBytes),manifest.sourceHashes.foundationLearnerContent);
    foundationLearner=JSON.parse(foundationLearnerBytes);
    assert.equal(foundationLearner.unit,1);assert.equal(foundationLearner.plannedHours,3);
    assert.equal(foundationLearner.mode,'theory');
    assert.deepEqual(foundationLearner.lessons.map(l=>l.checkpoint),manifest.units[0].lessonCheckpoints.map(c=>c.checkpoint));
    assert.equal(foundationLearner.lessons.reduce((sum,l)=>sum+l.plannedMinutes,0),180);
    for(const l of foundationLearner.lessons)assert.ok(l.sections.length>=3&&l.objectives.length>=3&&l.glossary.length>=2);
  }

  assert.equal(hash(contentBytes),manifest.sourceHashes.legacyLearnerContent);
  assert.equal(hash(foundationBytes),manifest.sourceHashes.foundationInstructorReview);
  const content=JSON.parse(contentBytes);const old=normalizeImport({...content,expectedRevision:0});
  assert.equal(hash(bankBytes),manifest.sourceHashes.privateAssessmentBank);
  const rawBank=JSON.parse(bankBytes);
  const oldBank=normalizeBank(rawBank,rawBank.version);
  const foundation=parseFoundation(foundationBytes.toString('utf8'));
  const groups=new Map();
  for(const c of allCheckpoints){
    const items=c.unit===1?foundation.filter(i=>i.unit===Number(c.checkpoint.slice(-2))):
      oldBank.items.filter(i=>i.kind==='lesson'&&i.unit===c.unit-1);
    assert.equal(items.length,5);
    // This private group uses unit=1 only as the legacy assessment engine's input.
    groups.set(c.checkpoint,{version:'cctv-24h-v2',items:items.map(i=>({...i,unit:1}))});
  }
  groups.set('final',{version:'cctv-24h-v2',items:oldBank.items.filter(i=>i.kind==='final')});
  assert.equal(groups.get('final').items.length,30);
  const units=manifest.units.map(u=>{
    const oldUnit=u.unit===1?null:old.units[u.unit-2];
    if(oldUnit) {
      assert.equal(oldUnit.id,u.legacyContentUnitId);
      assert.deepEqual(oldUnit.exercises.map(e=>e.id),u.exerciseIds);
    }
    return {...u,content:oldUnit?{...oldUnit,hours:u.hours,title:u.title}:foundationLearner};
  });
  assert.equal(units.length,11);assert.equal(units.reduce((s,u)=>s+u.hours,0),24);
  assert.equal(allCheckpoints.length,16);assert.equal(ids.length,30);
  assert.equal(new Set(ids).size,30);assert.equal(critical.length,8);
  assert.ok(critical.every(id=>ids.includes(id)));
  return {
    course:{id:manifest.courseId,nameEn:manifest.title.en,nameAr:manifest.title.ar,durationHours:24,
      registrationOpen:false,trainingTopics:units.map(u=>[u.title.en,u.title.ar,String(u.unit)]),units},
    privateGroups:groups,sourceHashes:{...manifest.sourceHashes,bank:hash(bankBytes)}
  };
}
function createLocalQaLearner(release,saved=null){
  assert.equal(release.course.registrationOpen,false);
  const diagnosticProvider=release.diagnosticProvider||diagnostic;
  const completed=saved?[...saved.completed]:[];
  const attempts=new Map((saved?.attempts||[]).map(([ticket,a])=>[ticket,{checkpoint:a.checkpoint,publicView:a.publicView,keys:new Map(a.keys.map(([id,key])=>[id,{options:new Set(key.options),correct:key.correct}]))}]));
  const count=new Map(saved?.count||[]);let diagnosticResult=saved?.diagnosticResult??null,practical=saved?.practical??null,feedback=saved?.feedback??false;
  let diagnosticAttempt=saved?.diagnosticAttempt??null;
  function snapshot(){
    return {completed:[...completed],attempts:[...attempts].map(([ticket,a])=>[ticket,{checkpoint:a.checkpoint,publicView:a.publicView,keys:[...a.keys].map(([id,k])=>[id,{options:[...k.options],correct:k.correct}])}]),count:[...count],diagnosticResult,diagnosticAttempt,practical:practical?{...practical}:null,feedback};
  }
  function status(){
    const next=diagnosticResult===null?'diagnostic':allCheckpoints.find(c=>!completed.includes(c.checkpoint))?.checkpoint||
      (!completed.includes('final')?'final':!practical?.passed?'practical':!feedback?'feedback':null);
    return {next,completed:[...completed],diagnosticResult,practical:practical?{...practical}:null,feedback,eligible:next===null,
      finalAttempts:count.get('final')||0};
  }
  function submitDiagnostic(answers){
    assert.equal(status().next,'diagnostic');
    const score=diagnosticProvider.grade(answers);
    assert.ok(Number.isInteger(score)&&score>=0&&score<=10);
    diagnosticResult=score;return {score,total:10,diagnosticOnly:true};
  }
  function openDiagnostic(language){
    assert.equal(status().next,'diagnostic');assert.ok(['ar','en'].includes(language));
    assert.equal(diagnosticAttempt,null,'Only one diagnostic ticket is allowed');
    const shuffle=items=>{const a=[...items];for(let i=a.length-1;i>0;i--){const j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
    const aliases={};
    const questions=shuffle(diagnosticProvider.publicQuestions()).map(q=>{
      const id=crypto.randomUUID(),lookup={};
      const choices=shuffle(q.choices.map((c,i)=>({c,i}))).map(({c,i})=>{const alias=crypto.randomUUID();lookup[alias]=i;return {id:alias,text:c[language]};});
      aliases[id]={originalId:q.id,lookup};return {id,prompt:q.prompt[language],choices};
    });
    diagnosticAttempt={ticket:crypto.randomUUID(),aliases,publicView:{diagnosticOnly:true,language,questions}};
    return {ticket:diagnosticAttempt.ticket,...diagnosticAttempt.publicView};
  }
  function gradeDiagnostic(ticket,answers){
    assert.equal(status().next,'diagnostic');const a=diagnosticAttempt;assert.ok(a&&ticket===a.ticket);
    diagnosticAttempt=null;assert.ok(Array.isArray(answers)&&answers.length===10);
    const mapped={},seen=new Set();
    for(const answer of answers){const row=a.aliases[answer?.questionId];assert.ok(row&&!seen.has(answer.questionId)&&Object.hasOwn(row.lookup,answer.choiceId));seen.add(answer.questionId);mapped[row.originalId]=row.lookup[answer.choiceId];}
    return submitDiagnostic(mapped);
  }
  function open(checkpoint,language){
    assert.equal(status().next,checkpoint);assert.ok(release.privateGroups.has(checkpoint));
    assert.ok(['ar','en'].includes(language));
    if(checkpoint==='final')assert.ok((count.get('final')||0)<2,'Final attempts exhausted');
    assert.equal(attempts.size,0,'Only one outstanding ticket allowed');
    const group=release.privateGroups.get(checkpoint);
    const a=createAttempt(group,checkpoint==='final'?{kind:'final',language}:{kind:'lesson',unit:1,language});
    const ticket=crypto.randomUUID();const {questions}=a.publicView;
    const publicView={checkpoint,questions};attempts.set(ticket,{checkpoint,keys:a.privateKeys,publicView});
    return {ticket,...publicView};
  }
  function outstanding(){
    if(diagnosticAttempt?.publicView)return {ticket:diagnosticAttempt.ticket,...diagnosticAttempt.publicView};
    const a=attempts.entries().next().value;return a?.[1]?.publicView?{ticket:a[0],...a[1].publicView}:null;
  }
  function submit(ticket,answers){
    const a=attempts.get(ticket);assert.ok(a,'Invalid ticket');attempts.delete(ticket);
    assert.equal(status().next,a.checkpoint);
    const result=grade(a.keys,{answers});
    count.set(a.checkpoint,(count.get(a.checkpoint)||0)+1);
    if(result.passed)completed.push(a.checkpoint);
    return result;
  }
  function submitPractical(checks,role){
    assert.equal(role,'assessor');assert.equal(status().next,'practical');
    assert.deepEqual(Object.keys(checks).sort(),[...ids].sort());
    assert.ok(ids.every(id=>Number.isInteger(checks[id])&&checks[id]>=0&&checks[id]<=2));
    const score=ids.reduce((s,id)=>s+checks[id],0);
    const criticalFailures=critical.filter(id=>checks[id]!==2).length;
    practical={score,maxScore:60,criticalFailures,passed:score>=48&&criticalFailures===0};
    return {...practical};
  }
  function submitFeedback(ratings){
    assert.equal(status().next,'feedback');assert.equal(ratings.length,10);
    assert.ok(ratings.every(r=>Number.isInteger(r)&&r>=1&&r<=5));feedback=true;
  }
  function certificateSample(){
    assert.equal(status().eligible,true);
    return {courseId:release.course.id,courseNameEn:release.course.nameEn,courseNameAr:release.course.nameAr,
      durationHours:release.course.durationHours,trainingTopics:release.course.trainingTopics,
      testingOnly:true,emailStatus:'qa_suppressed',verificationStatus:'synthetic-sample-not-a-credential'};
  }
  return {status,submitDiagnostic,openDiagnostic,gradeDiagnostic,open,submit,submitPractical,submitFeedback,certificateSample,snapshot,outstanding};
}
module.exports={buildRelease,createLocalQaLearner,parseFoundation,allCheckpoints,ids,critical,publicDiagnostic:diagnostic.publicQuestions};
