'use strict';

const CODE='CRS-CCTV-001';
const TRACK='qa-self-study-v1';
const POLICY='cctv-learning-gates-v1';
const UNIT_IDS=Array.from({length:10},(_,i)=>'cctv-u'+String(i+1).padStart(2,'0'));
const STEPS=[
  ...UNIT_IDS.map(unitId=>({component:'lesson',unitId,source:'server-graded',questions:5,minCorrect:4})),
  {component:'final',source:'server-graded',questions:30,minCorrect:21},
  {component:'practical',source:'admin-rubric'},
  {component:'feedback',source:'server-feedback'}
];
const MAX_ROWS=500;
const identityMatches=(r,e)=>r?.courseId===CODE&&r?.enrollmentId===e?.enrollmentId&&r?.traineeId===e?.traineeId&&r?.policy===POLICY;
function passed(row,s){
  if(row?.source!==s.source)return false;
  if(s.questions)return row.questionCount===s.questions&&Number.isInteger(row.correctCount)&&
    row.correctCount>=s.minCorrect&&row.correctCount<=s.questions;
  if(s.component==='practical')return typeof row.score==='number'&&Number.isFinite(row.score)&&row.score>=80&&row.score<=100&&row.criticalFailures===0;
  return row.submissionComplete===true;
}
function assessLearnerProgress(enrollment, rows){
  const out={eligible:false,completedSteps:[],nextStep:null};
  if(enrollment?.courseId!==CODE||enrollment?.cctvTrack!==TRACK||!['pending','confirmed','active','completed'].includes(enrollment.status)||
    !Array.isArray(rows)||rows.length>MAX_ROWS)return out;
  if(enrollment.status==='pending'||enrollment.status==='confirmed')return {...out,nextStep:{component:'activate'}};
  let prior=0;
  for(const step of STEPS){
    const records=rows.filter(r=>identityMatches(r,enrollment)&&r.component===step.component&&
      (step.unitId?r.unitId===step.unitId:!r.unitId));
    // A same-attempt duplicate or malformed attempt fails closed instead of selecting an arbitrary row.
    const malformed=records.some(r=>!Number.isSafeInteger(r.attempt)||r.attempt<1)||
      new Set(records.map(r=>r.attempt)).size!==records.length;
    const last=malformed?null:records.sort((a,b)=>b.attempt-a.attempt)[0];
    const ts=last?.recordedAt instanceof Date?last.recordedAt.getTime():Date.parse(last?.recordedAt);
    const key={component:step.component,...(step.unitId?{unitId:step.unitId}:{})};
    if(!last||!Number.isFinite(ts)||ts<=prior||!passed(last,step)){
      out.nextStep=key;
      return out;
    }
    out.completedSteps.push(key);
    prior=ts;
  }
  return {...out,eligible:true};
}
async function readLearnerProgress(db,enrollment){
  if(enrollment?.courseId!==CODE||enrollment?.cctvTrack!==TRACK)return assessLearnerProgress(enrollment,[]);
  const rows=await db.collection('cctvlearnercheckresults').find({
    courseId:CODE,enrollmentId:enrollment.enrollmentId,traineeId:enrollment.traineeId,policy:POLICY
  },{projection:{_id:0,courseId:1,enrollmentId:1,traineeId:1,policy:1,component:1,unitId:1,attempt:1,source:1,
    recordedAt:1,questionCount:1,correctCount:1,score:1,criticalFailures:1,submissionComplete:1}}).limit(MAX_ROWS+1).toArray();
  // Only aggregate milestones escape this module. No answers, keys or feedback content are read or returned.
  return assessLearnerProgress(enrollment,rows);
}
module.exports={TRACK,POLICY,UNIT_IDS,assessLearnerProgress,readLearnerProgress};
