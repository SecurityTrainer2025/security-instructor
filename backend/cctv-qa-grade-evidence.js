'use strict';

const {createHash}=require('node:crypto');
const {CCTV_CODE,canRegister}=require('./cctv-stage-pilot');
const {TRACK,POLICY,UNIT_IDS,assessLearnerProgress}=require('./cctv-learner-gates');
const collection='cctvlearnercheckresults';
const MAX_ROWS=500;

async function gradeContext(db,course,enrollmentId,step,version,env){
  const enrollment=await db.collection('enrollments').findOne({
    enrollmentId,courseId:CCTV_CODE,cctvTrack:TRACK,status:'active'
  },{projection:{enrollmentId:1,traineeId:1,courseId:1,cctvTrack:1,status:1}});
  if(!enrollment||!enrollment.traineeId)return null;
  const trainee=await db.collection('trainees').findOne({traineeId:enrollment.traineeId},{projection:{email:1,idNumber:1}});
  if(!canRegister(db,course,trainee?.email,env)||!/^QA-CCTV-[0-9a-f]{18}$/.test(trainee?.idNumber??''))return null;

  const identity={courseId:CCTV_CODE,enrollmentId,traineeId:enrollment.traineeId,policy:POLICY};
  const rows=await db.collection(collection).find(identity).limit(MAX_ROWS+1).toArray();
  if(rows.length>=MAX_ROWS||rows.some(r=>r.source==='server-graded'&&r.bankVersion!==version))
    return {blocked:true};
  const {nextStep}=assessLearnerProgress(enrollment,rows);
  if(nextStep?.component!==step.component||nextStep.unitId!==step.unitId)return {blocked:true};
  const previous=rows.filter(r=>r.component===step.component&&r.unitId===step.unitId);
  const numbers=previous.map(r=>r.attempt);
  if(numbers.some(n=>!Number.isSafeInteger(n)||n<1||n>=MAX_ROWS)||new Set(numbers).size!==numbers.length)
    return {blocked:true};
  const times=rows.map(r=>new Date(r.recordedAt).getTime());
  if(times.some(t=>!Number.isFinite(t)))return {blocked:true};
  return {identity,attempt:1+Math.max(0,...numbers),lastRecordedAt:Math.max(0,...times)};
}

async function recordEvidence(db,context,step,evidenceFields,now){
  if(!Number.isSafeInteger(now)||now<=context.lastRecordedAt)return false;
  const _id=createHash('sha256').update(JSON.stringify([
    context.identity.courseId,context.identity.enrollmentId,context.identity.traineeId,
    context.identity.policy,step.component,step.unitId??null,context.attempt
  ])).digest('hex');
  const evidence={_id,...context.identity,...step,attempt:context.attempt,
    recordedAt:new Date(now),...evidenceFields};
  try{
    const saved=await db.collection(collection).insertOne(evidence);
    return saved?.acknowledged===true;
  }catch(e){
    if(e?.code===11000)return false;
    throw e;
  }
}
const recordGrade=(db,context,step,version,result,now)=>recordEvidence(db,context,step,{
  source:'server-graded',bankVersion:version,questionCount:result.total,correctCount:result.correct
},now);

const PRACTICAL_QA_RUBRIC='qa-fixture-30-v1'; // Disposable fixture, not the owner-approved rubric.
const PRACTICAL_QA_CRITICAL=[0,4,8,12,16,20,24,28];
function practicalEvidence(body){
  if(!body||Object.keys(body).length!==2||body.rubric!==PRACTICAL_QA_RUBRIC||
    !Array.isArray(body.checks)||body.checks.length!==30||
    !Array.from(body.checks).every(x=>Number.isInteger(x)&&x>=0&&x<=2))return null;
  const score=Math.round(1000*body.checks.reduce((a,b)=>a+b,0)/60)/10;
  const criticalFailures=PRACTICAL_QA_CRITICAL.filter(i=>body.checks[i]!==2).length;
  return {source:'admin-rubric',rubricVersion:PRACTICAL_QA_RUBRIC,score,criticalFailures};
}
function feedbackEvidence(body){
  if(!body||Object.keys(body).length!==1||!Array.isArray(body.ratings)||body.ratings.length!==10||
    !Array.from(body.ratings).every(x=>Number.isInteger(x)&&x>=1&&x<=5))return null;
  return {source:'server-feedback',submissionComplete:true};
}
const evidenceStep=selection=>selection.kind==='lesson'
  ? {component:'lesson',unitId:UNIT_IDS[selection.unit-1]}:{component:'final'};
module.exports={gradeContext,recordGrade,recordEvidence,evidenceStep,practicalEvidence,feedbackEvidence};

