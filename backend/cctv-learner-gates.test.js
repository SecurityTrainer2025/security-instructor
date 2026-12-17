'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {TRACK,POLICY,UNIT_IDS,assessLearnerProgress,readLearnerProgress}=require('./cctv-learner-gates');
const pilot=require('./cctv-stage-pilot');

const env={SI_DEPLOYMENT_ENV:'staging',SI_CCTV_STAGE_QA:'true',SI_CCTV_LEARNER_QA:'true',
  SI_TRAFFIC_STAGING_DB_NAME:'si_gates_staging',SI_QA_TEST_EMAIL:'fixture@example.test'};
const enrollment={courseId:pilot.CCTV_CODE,enrollmentId:'fixture-enrollment',traineeId:'fixture-trainee',cctvTrack:TRACK,status:'active'};
const stamp=i=>new Date(100000+i*1000);
function completed(){
  const identity={courseId:enrollment.courseId,enrollmentId:enrollment.enrollmentId,traineeId:enrollment.traineeId,policy:POLICY,attempt:1};
  return [
    ...UNIT_IDS.map((unitId,i)=>({...identity,component:'lesson',unitId,source:'server-graded',questionCount:5,correctCount:4,recordedAt:stamp(i+1)})),
    {...identity,component:'final',source:'server-graded',questionCount:30,correctCount:21,recordedAt:stamp(11)},
    {...identity,component:'practical',source:'admin-rubric',score:80,criticalFailures:0,recordedAt:stamp(12)},
    {...identity,component:'feedback',source:'server-feedback',submissionComplete:true,recordedAt:stamp(13)}
  ];
}
function dbHarness(rows,{name=env.SI_TRAFFIC_STAGING_DB_NAME,course=pilot.COURSE,email=env.SI_QA_TEST_EMAIL}={}){
  const touched=[];
  const db={databaseName:name,collection(n){
    touched.push(n);
    if(n==='trainingcourses')return{findOne:async()=>course};
    if(n==='trainees')return{findOne:async()=>({email})};
    assert.equal(n,'cctvlearnercheckresults');
    return{find(query,opts){
      assert.equal(query.enrollmentId,enrollment.enrollmentId);assert.equal(query.policy,POLICY);
      assert.equal(opts.projection.questionCount,1);assert.equal(opts.projection.answer,undefined);assert.equal(opts.projection.feedbackText,undefined);
      return{limit(n){assert.equal(n,501);return this;},toArray:async()=>rows};
    }};
  }};
  return{db,touched};
}
test('requires the 80% lesson gate for each of the ten five-question checks in order',()=>{
  for(let i=0;i<10;i++){
    const rows=completed();rows[i].correctCount=3;
    const r=assessLearnerProgress(enrollment,rows);
    assert.equal(r.eligible,false);assert.equal(r.completedSteps.length,i);
    assert.deepEqual(r.nextStep,{component:'lesson',unitId:UNIT_IDS[i]});
  }
});
test('requires 21 out of exactly 30 on the final, 80% practical, zero critical failures, and feedback',()=>{
  for(const [i,patch,step] of [
    [10,{questionCount:20,correctCount:20},'final'],[10,{correctCount:20},'final'],
    [11,{score:79.99},'practical'],[11,{criticalFailures:1},'practical'],
    [11,{source:'client'},'practical'],[12,{submissionComplete:false},'feedback']
  ]){
    const rows=completed();Object.assign(rows[i],patch);
    const r=assessLearnerProgress(enrollment,rows);assert.equal(r.eligible,false);assert.equal(r.nextStep.component,step);
  }
  const r=assessLearnerProgress(enrollment,completed());
  assert.equal(r.eligible,true);assert.equal(r.nextStep,null);assert.equal(r.completedSteps.length,13);
});
test('rejects out-of-order, stale latest attempts, duplicate attempts and untrusted evidence',()=>{
  for(const mutate of [
    rows=>{rows[1].recordedAt=stamp(0);},
    rows=>{rows[3].traineeId='someone-else';},
    rows=>{rows[3].policy='retired';},
    rows=>{rows[4].source='client-grade';},
    rows=>rows.push({...rows[8],attempt:2,correctCount:3,recordedAt:stamp(19)}),
    rows=>rows.push({...rows[8]}),
    rows=>rows.push({...rows[8],attempt:0})
  ]){
    const rows=completed();mutate(rows);assert.equal(assessLearnerProgress(enrollment,rows).eligible,false);
  }
  assert.deepEqual(assessLearnerProgress({...enrollment,status:'pending'},completed()).nextStep,{component:'activate'});
});
test('enabled isolated staging, exact QA recipient and synthetic marker are required for completion',async()=>{
  const {db,touched}=dbHarness(completed());
  assert.equal(await pilot.canCompleteQa(db,enrollment,env),true);
  assert.ok(touched.includes('cctvlearnercheckresults'));
  for(const [h,opts,e] of [
    [dbHarness(completed()),{...env,SI_DEPLOYMENT_ENV:'production'},enrollment],
    [dbHarness(completed()),{...env,SI_CCTV_LEARNER_QA:'false'},enrollment],
    [dbHarness(completed(),{name:'other_staging'}),env,enrollment],
    [dbHarness(completed(),{email:'wrong@example.test'}),env,enrollment],
    [dbHarness(completed()),env,{...enrollment,cctvTrack:undefined}],
    [dbHarness(completed(),{course:{...pilot.COURSE,status:'active'}}),env,enrollment]
  ]){
    assert.equal(await pilot.canCompleteQa(h.db,e,opts),false);
    assert.ok(!h.touched.includes('cctvlearnercheckresults'));
  }
});
test('readiness output includes milestone names only and excludes private answers and feedback',async()=>{
  const rows=completed();rows[0].answer='never return';rows[12].feedbackText='never return';
  const h=dbHarness(rows);
  const r=await readLearnerProgress(h.db,enrollment);
  assert.equal(r.eligible,true);assert.doesNotMatch(JSON.stringify(r),/never return|fixture-trainee|fixture-enrollment|correctCount/);
});
