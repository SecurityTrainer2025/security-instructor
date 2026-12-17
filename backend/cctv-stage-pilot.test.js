'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const p=require('./cctv-stage-pilot');

const env={
  SI_DEPLOYMENT_ENV:'staging', SI_CCTV_STAGE_QA:'true',
  SI_TRAFFIC_STAGING_DB_NAME:'si_testing_staging', SI_QA_TEST_EMAIL:'qa@example.test'
};
function fixture({name=env.SI_TRAFFIC_STAGING_DB_NAME,course=null,results=[]}={}){
  let writes=0;
  let query;
  const db={databaseName:name,collection(n){
    if(n==='trainingcourses')return{
      findOne:async()=>course,
      updateOne:async(filter,update,options)=>{
        assert.deepEqual(filter,{code:p.CCTV_CODE});
        assert.equal(options.upsert,true);
        writes++;
        course=update.$setOnInsert;
      }
    };
    if(n==='trainees')return{findOne:async()=>({email:env.SI_QA_TEST_EMAIL})};
    if(n==='assessmentresults')return{find(filter){
      query=filter;
      return {sort(sort){assert.deepEqual(sort,{attempt:-1});return this;},limit(n){assert.equal(n,1);return this;},
        async next(){return results.filter(r=>Object.keys(filter).every(k=>r[k]===filter[k])).sort((a,b)=>b.attempt-a.attempt)[0];}};
    }};
    throw new Error('Unexpected collection '+n);
  }};
  return {db,getWrites:()=>writes,getQuery:()=>query};
}
const enrollment={enrollmentId:'synthetic-enrollment',traineeId:'synthetic-trainee',courseId:p.CCTV_CODE,status:'active'};
const entered=(component,score,criticalFailures,overrides={})=>({
  ...enrollment,...p.qaAssessmentFields({component,criticalFailures},score),score,
  attempt:1,...overrides
});
const passes=[entered('theory',70,0),entered('practical',80,0)];
test('opt-in fixture is never seeded in production, wrong DB, or while flag/email is unset',async()=>{
  for(const [name,e] of [
    ['production',{...env,SI_DEPLOYMENT_ENV:'production'}],
    ['si_other_staging',env],
    [env.SI_TRAFFIC_STAGING_DB_NAME,{...env,SI_CCTV_STAGE_QA:''}],
    [env.SI_TRAFFIC_STAGING_DB_NAME,{...env,SI_QA_TEST_EMAIL:''}]
  ]){
    const m=fixture({name});assert.equal(await p.seedStagingCctv(m.db,e),null);assert.equal(m.getWrites(),0);
  }
});
test('staging seed is a single, idempotent 40-hour draft and rejects collision',async()=>{
  const m=fixture(), first=await p.seedStagingCctv(m.db,env);
  assert.equal(first.status,'draft');assert.equal(first.durationHours,40);assert.equal(first.trainingTopics.length,10);
  assert.equal(await p.seedStagingCctv(m.db,env),first);assert.equal(m.getWrites(),1);
  const conflict=fixture({course:{...first,status:'active'}});
  await assert.rejects(p.seedStagingCctv(conflict.db,env),/conflicts/);assert.equal(conflict.getWrites(),0);
});
test('only exact allowed fixture and qualified QA identity are accepted',()=>{
  const {db}=fixture();
  assert.equal(p.canRegister(db,p.COURSE,'QA@EXAMPLE.TEST',env),true);
  assert.equal(p.canRegister(db,p.COURSE,'stranger@example.test',env),false);
  assert.equal(p.canRegister(db,{...p.COURSE,status:'active'},env.SI_QA_TEST_EMAIL,env),false);
});
test('passed theory cannot replace practical and caller cannot declare a pass',()=>{
  assert.equal(p.qaAssessmentFields({component:'theory',result:'pass'},69.9).result,'fail');
  assert.equal(p.qaAssessmentFields({component:'practical',result:'pass',criticalFailures:1},100).result,'fail');
  assert.throws(()=>p.qaAssessmentFields({component:'practical'},90),/critical/);
  assert.throws(()=>p.qaAssessmentFields({component:'not-allowed'},90),/theory or practical/);
});
test('legacy synthetic assessment precheck requires matching course, enrollment, trainee, and both most recent components',async()=>{
  for(const results of [
    [passes[0]],
    [passes[0],entered('practical',80,1)],
    [passes[0],entered('practical',79.9,0)],
    [passes[0],entered('practical',80,0,{assessmentPolicy:'other'})],
    [passes[0],entered('practical',80,0,{courseId:'CRS-TRAFFIC-001'})],
    [passes[0],entered('practical',80,0,{traineeId:'different-trainee'})],
    [passes[0],entered('practical',80,0,{enrollmentId:'different-enrollment'})],
    [...passes,entered('practical',70,0,{attempt:2})]
  ]){
    const {db}=fixture({course:p.COURSE,results});
    assert.equal(await p.hasQaPass(db,enrollment,p.COURSE,env.SI_QA_TEST_EMAIL,env),false);
  }
  const {db}=fixture({course:p.COURSE,results:passes});
  assert.equal(await p.hasQaPass(db,enrollment,p.COURSE,env.SI_QA_TEST_EMAIL,env),true);
  assert.equal(await p.hasQaPass(db,{...enrollment,status:'cancelled'},p.COURSE,env.SI_QA_TEST_EMAIL,env),false);
  assert.equal(await p.hasQaPass(db,enrollment,p.COURSE,env.SI_QA_TEST_EMAIL,{...env,SI_DEPLOYMENT_ENV:'production'}),false);
});
