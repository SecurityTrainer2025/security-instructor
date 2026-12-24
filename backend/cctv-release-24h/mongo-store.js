'use strict';
// Private synthetic-only isolated persistence. Not a production credential service.
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {createLocalQaLearner}=require('./release');
const POLICY='cctv-24h-v2';
const COLLECTION='cctv24hqasessions';
const digest=token=>createHash('sha256').update(token).digest('hex');
const qaConfig=(db,env)=>env.SI_DEPLOYMENT_ENV==='staging'&&env.SI_CCTV_24H_QA_ENABLED==='true'&&env.SI_CCTV_24H_DB_NAME==='si_cctv_qa_staging'&&db?.databaseName===env.SI_CCTV_24H_DB_NAME;
const err=(message,status)=>Object.assign(new Error(message),{status});
function makeStore({getDb,release,env=process.env,now=Date.now,ttlMs=120*60*60*1000}) {
  const coll=()=>{const db=getDb();if(!qaConfig(db,env))throw err('CCTV 24h QA unavailable',404);return db.collection(COLLECTION);};
  const assertActive=row=>{if(!row||row.policy!==POLICY||row.expiresAt<=new Date(now()))throw err('Synthetic learner session unavailable',401);};
  const resolve=async token=>{
    if(typeof token!=='string'||!/^CCTV24QA\.[\w-]{43}$/.test(token))throw err('Synthetic learner session unavailable',401);
    const row=await coll().findOne({policy:POLICY,digest:digest(token)});assertActive(row);return row;
  };
  const resolveAssessor=async id=>{
    if(typeof id!=='string'||!/^SI-QA-[a-f0-9-]{36}$/.test(id))throw err('Synthetic learner not found',404);
    const row=await coll().findOne({_id:id,policy:POLICY});assertActive(row);return row;
  };
  async function enroll(){
    const token='CCTV24QA.'+randomBytes(32).toString('base64url'),id='SI-QA-'+randomUUID();
    await coll().insertOne({_id:id,policy:POLICY,digest:digest(token),seq:0,createdAt:new Date(now()),expiresAt:new Date(now()+ttlMs),state:createLocalQaLearner(release).snapshot()});
    return {id,token,expiresAt:new Date(now()+ttlMs).toISOString(),syntheticOnly:true};
  }
  async function mutate(row,apply){
    const learner=createLocalQaLearner(release,row.state);
    let result, failure;
    // Invalid submissions consume tickets just as direct QA behavior does.
    try{result=apply(learner);}catch(e){failure=e;}
    const state=learner.snapshot();
    const changed=await coll().updateOne({_id:row._id,policy:POLICY,seq:row.seq,expiresAt:{$gt:new Date(now())}},{$set:{state,updatedAt:new Date(now())},$inc:{seq:1}});
    if(changed.modifiedCount!==1)throw err('Conflicting or expired request; reload progress',409);
    if(failure)throw err('Invalid or out-of-sequence learner action',400);
    return result;
  }
  const publicStatus=l=>l.status();
  return {enroll,learnerStatus:async t=>publicStatus(createLocalQaLearner(release,(await resolve(t)).state)),
    outstanding:async t=>createLocalQaLearner(release,(await resolve(t)).state).outstanding(),
    openDiagnostic:async(t,lang)=>mutate(await resolve(t),l=>l.openDiagnostic(lang)),
    diagnostic:async(t,ticket,a)=>mutate(await resolve(t),l=>l.gradeDiagnostic(ticket,a)),
    open:async(t,c,lang)=>mutate(await resolve(t),l=>l.open(c,lang)),
    submit:async(t,ticket,a)=>mutate(await resolve(t),l=>l.submit(ticket,a)),
    feedback:async(t,ratings)=>mutate(await resolve(t),l=>{l.submitFeedback(ratings);return {ok:true};}),
    practical:async(id,checks)=>mutate(await resolveAssessor(id),l=>l.submitPractical(checks,'assessor')),
    assessorStatus:async id=>publicStatus(createLocalQaLearner(release,(await resolveAssessor(id)).state)),
    sample:async id=>{try{return createLocalQaLearner(release,(await resolveAssessor(id)).state).certificateSample();}catch(e){if(e.status)throw e;throw err('Not eligible for QA sample',409);}}
  };
}
module.exports={makeStore,qaConfig,POLICY,COLLECTION};
