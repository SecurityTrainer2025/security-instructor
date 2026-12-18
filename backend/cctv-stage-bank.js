'use strict';

const {randomUUID,randomInt,createHash}=require('node:crypto');
const {CCTV_CODE,loadQaCourse}=require('./cctv-stage-pilot');
const {gradeContext,recordGrade,recordEvidence,evidenceStep,practicalEvidence,feedbackEvidence}=require('./cctv-qa-grade-evidence');
const {BASE:LEARNER_BASE}=require('./cctv-qa-learner-session');
const COLLECTION='cctvprivatebanks';
const ROUTE='/api/admin/cctv-qa-bank-attempts';
const MAX_BYTES=256*1024;
const TTL=5*60_000;
const MAX_ACTIVE=24;
const MAX_STARTS=10;
const ATTEMPT_WINDOW=10*60_000;
const TAGS=['A','B','C'];
const ID=/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const TICKET=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class BankError extends Error{}
class AttemptError extends Error{}
function exact(value,fields,ErrorType=BankError){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
    !fields.every(k=>Object.hasOwn(value,k)))throw new ErrorType();
}
function plain(value,max){
  if(typeof value!=='string')throw new BankError();
  const text=value.trim().normalize('NFC');
  if(!text||text.length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text)||/<\/?[a-z!][^>]*>|\b(?:https?|file):\/\/|\bdata:\w/i.test(text))throw new BankError();
  return text;
}
function bilingual(value,max){
  exact(value,['ar','en']);
  return {ar:plain(value.ar,max),en:plain(value.en,max)};
}
function normalizeBank(packet,expectedVersion){
  exact(packet,['courseId','version','visibility','status','scopeNote','rules','items']);
  if(Buffer.byteLength(JSON.stringify(packet),'utf8')>MAX_BYTES||packet.courseId!==CCTV_CODE||
    typeof packet.version!=='string'||!ID.test(packet.version)||packet.version!==expectedVersion||
    packet.visibility!=='instructor-server-only-do-not-publish'||packet.status!=='draft-review-required'||
    !Array.isArray(packet.items)||packet.items.length!==80)throw new BankError();
  plain(packet.scopeNote,1500);
  const r=packet.rules;
  exact(r,['lesson','final','practical','shuffleChoicesOnServer']);
  exact(r.lesson,['questions','minCorrect']);exact(r.final,['questions','minCorrect']);
  exact(r.practical,['minimumPercent','maximumCriticalFailures']);
  if(r.lesson.questions!==5||r.lesson.minCorrect!==4||r.final.questions!==30||r.final.minCorrect!==21||
    r.practical.minimumPercent!==80||r.practical.maximumCriticalFailures!==0||r.shuffleChoicesOnServer!==true)throw new BankError();
  const items=[],ids=new Set(),counts=Array.from({length:10},()=>({lesson:0,final:0}));
  for(const item of packet.items){
    exact(item,['id','unit','kind','prompt','choices','answer','rationale']);
    if(typeof item.id!=='string'||!ID.test(item.id)||ids.has(item.id)||!Number.isInteger(item.unit)||item.unit<1||item.unit>10||
      !['lesson','final'].includes(item.kind)||!Array.isArray(item.choices)||item.choices.length!==3||!TAGS.includes(item.answer))
      throw new BankError();
    ids.add(item.id);counts[item.unit-1][item.kind]++;
    const seen=new Set();
    const choices=item.choices.map(c=>{
      exact(c,['id','text']);
      if(!TAGS.includes(c.id)||seen.has(c.id))throw new BankError();
      seen.add(c.id);
      return {id:c.id,text:bilingual(c.text,800)};
    });
    for(const language of ['ar','en']){
      if(new Set(choices.map(c=>c.text[language].replace(/\s+/g,' ').toLocaleLowerCase(language))).size!==3)throw new BankError();
    }
    bilingual(item.rationale,1500); // Validate the expected shape, but drop rationale before retaining the normalized bank.
    items.push({id:item.id,unit:item.unit,kind:item.kind,prompt:bilingual(item.prompt,1400),choices,answer:item.answer});
  }
  if(counts.some(c=>c.lesson!==5||c.final!==3))throw new BankError();
  return {version:packet.version,items};
}
function normalizeSelection(body){
  if(body?.kind==='lesson')exact(body,['kind','unit','language'],AttemptError);
  else exact(body,['kind','language'],AttemptError);
  if(!['lesson','final'].includes(body.kind)||!['ar','en'].includes(body.language)||
    (body.kind==='lesson'&&(!Number.isInteger(body.unit)||body.unit<1||body.unit>10)))throw new AttemptError();
  return {kind:body.kind,language:body.language,...(body.kind==='lesson'?{unit:body.unit}:{})};
}
function shuffle(input,random=randomInt){
  const list=[...input];
  for(let i=list.length-1;i>0;i--){const j=random(i+1);[list[i],list[j]]=[list[j],list[i]];}
  return list;
}
function createAttempt(bank,selection,{id=randomUUID,random=randomInt}={}){
  const chosen=normalizeSelection(selection);
  const keys=new Map();
  const projected=shuffle(bank.items.filter(i=>i.kind===chosen.kind&&(chosen.kind==='final'||i.unit===chosen.unit)),random).map(item=>{
    const questionId=id(),options=new Set();
    let correct;
    const choices=shuffle(item.choices,random).map(c=>{
      const alias=id();
      options.add(alias);
      if(c.id===item.answer)correct=alias;
      return {id:alias,text:c.text[chosen.language]};
    });
    keys.set(questionId,{options,correct});
    return {id:questionId,prompt:item.prompt[chosen.language],choices};
  });
  if(keys.size!==(chosen.kind==='lesson'?5:30))throw new BankError();
  return {privateKeys:keys,publicView:{version:bank.version,language:chosen.language,kind:chosen.kind,
    ...(chosen.unit?{unit:chosen.unit}:{}),questions:projected}};
}
function grade(privateKeys,body){
  exact(body,['answers'],AttemptError);
  if(!Array.isArray(body.answers)||body.answers.length!==privateKeys.size||![5,30].includes(privateKeys.size))throw new AttemptError();
  const seen=new Set();
  let correct=0;
  for(const entry of body.answers){
    exact(entry,['questionId','choiceId'],AttemptError);
    if(typeof entry.questionId!=='string'||typeof entry.choiceId!=='string'||seen.has(entry.questionId))throw new AttemptError();
    const key=privateKeys.get(entry.questionId);
    if(!key||!key.options.has(entry.choiceId))throw new AttemptError();
    seen.add(entry.questionId);
    if(entry.choiceId===key.correct)correct++;
  }
  return {correct,total:privateKeys.size,passed:correct>=(privateKeys.size===5?4:21)};
}
const configuration=env=>{
  const version=String(env.SI_CCTV_BANK_QA_VERSION||'').trim();
  return env.SI_CCTV_LEARNER_QA==='true'&&env.SI_CCTV_BANK_QA==='true'&&ID.test(version)?version:null;
};
function sessionKey(req){
  const token=req.headers?.authorization;
  if(typeof token!=='string'||!token.startsWith('Bearer ')||token.length>4096)return null;
  return createHash('sha256').update(token).digest('base64url');
}
async function bankRecord(db,version,includeItems){
  return db.collection(COLLECTION).findOne({courseId:CCTV_CODE,version,qaApproved:true},
    {projection:{_id:0,courseId:1,version:1,qaApproved:1,...(includeItems?{packet:1}:{})}});
}
function registerCctvStageBank(app,{requireAdmin,requireLearner,getDb,env=process.env,now=Date.now,makeId=randomUUID,random=randomInt}){
  const attempts=new Map();
  let starts=[],boundStarts=[];
  const expire=t=>{for(const [k,v] of attempts)if(v.expires<=t)attempts.delete(k);starts=starts.filter(x=>x>t-ATTEMPT_WINDOW);boundStarts=boundStarts.filter(x=>x>t-ATTEMPT_WINDOW);};
  async function guarded(req,res,handler){
    res.set('Cache-Control','no-store');
    const version=configuration(env),owner=sessionKey(req);
    if(!version||!owner)return res.status(404).json({message:'CCTV assessment QA is not enabled'});
    try{
      const db=getDb();
      const course=await loadQaCourse(db,env);
      if(!course)return res.status(404).json({message:'CCTV assessment QA is not enabled'});
      return await handler(db,version,owner,course);
    }catch(error){
      if(error instanceof AttemptError)return res.status(400).json({message:'Invalid or incomplete assessment submission'});
      return res.status(503).json({message:'CCTV assessment QA is unavailable'});
    }
  }
  app.get(ROUTE+'/readiness',requireAdmin,(req,res)=>guarded(req,res,async(db,version)=>{
    const record=await bankRecord(db,version,true);
    if(!record||record.qaApproved!==true||record.version!==version)return res.status(404).json({message:'No approved private staging bank is available'});
    normalizeBank(record.packet,version);
    return res.json({ready:true,version,units:10,lessonItems:50,finalItems:30,public:false});
  }));
  const conflict=res=>res.status(409).json({message:'This assessment step is not available; refresh QA progress'});
  const openAttempt=(bound,learner=false)=>(req,res)=>guarded(req,res,async(db,version,owner,course)=>{
    if(bound&&env.SI_CCTV_QA_GRADE_EVIDENCE!=='true')return res.status(404).json({message:'Enrollment-bound QA is not enabled'});
    const enrollmentId=learner?req.cctvLearner?.enrollment?.enrollmentId:bound?req.params?.enrollmentId:null;
    if(bound&&(typeof enrollmentId!=='string'||!/^ENR-[0-9]{1,16}$/.test(enrollmentId)))throw new AttemptError();
    const selection=normalizeSelection(req.body),step=evidenceStep(selection),t=now();
    expire(t);
    const capped=()=>attempts.size>=MAX_ACTIVE||(bound?boundStarts.length>=30:starts.length>=MAX_STARTS);
    if(capped())return res.status(429).json({message:'Staging assessment attempt limit reached'});
    const context=bound?await gradeContext(db,course,enrollmentId,step,version,env):null;
    if(bound&&!context)return res.status(404).json({message:'Active synthetic CCTV enrollment not found'});
    if(context?.blocked)return conflict(res);
    if(learner&&context?.identity.traineeId!==req.cctvLearner.enrollment.traineeId)return conflict(res);
    const record=await bankRecord(db,version,true);
    if(!record||record.qaApproved!==true||record.version!==version)return res.status(404).json({message:'No approved private staging bank is available'});
    const bank=normalizeBank(record.packet,version);
    const started=now();expire(started);
    if(capped())return res.status(429).json({message:'Staging assessment attempt limit reached'});
    const {privateKeys,publicView}=createAttempt(bank,selection,{id:makeId,random});
    const attemptId=makeId(), expires=started+TTL;
    attempts.set(attemptId,{owner,version,expires,privateKeys,context,enrollmentId,step,learner});
    (bound?boundStarts:starts).push(started);
    return res.status(201).json({attemptId,expiresAt:new Date(expires).toISOString(),...publicView});
  });
  app.post(ROUTE,requireAdmin,openAttempt(false));
  app.post(ROUTE+'/enrollments/:enrollmentId',requireAdmin,openAttempt(true));
  const gradeAttempt=(learner=false)=>(req,res)=>guarded(req,res,async(db,version,owner,course)=>{
    const attemptId=req.params?.attemptId;
    if(typeof attemptId!=='string'||!TICKET.test(attemptId))throw new AttemptError();
    expire(now());
    const entry=attempts.get(attemptId);
    if(!entry||entry.owner!==owner||entry.version!==version||entry.learner!==learner||
      (learner&&entry.enrollmentId!==req.cctvLearner?.enrollment?.enrollmentId))return res.status(404).json({message:'Invalid or expired assessment attempt'});
    // Consume before validation (and before any await) to deny retries, double submits and answer probing.
    attempts.delete(attemptId);
    const record=await bankRecord(db,version,false);
    if(!record||record.qaApproved!==true||record.version!==version)return res.status(404).json({message:'No approved private staging bank is available'});
    const result=grade(entry.privateKeys,req.body);
    if(entry.context){
      if(env.SI_CCTV_QA_GRADE_EVIDENCE!=='true')return res.status(404).json({message:'Enrollment-bound QA is not enabled'});
      const current=await gradeContext(db,course,entry.enrollmentId,entry.step,version,env);
      if(!current)return res.status(404).json({message:'Active synthetic CCTV enrollment not found'});
      if(current.blocked||current.attempt!==entry.context.attempt||
         current.identity.traineeId!==entry.context.identity.traineeId)return conflict(res);
      if(!await recordGrade(db,current,entry.step,version,result,now()))return conflict(res);
      return res.json({...result,recorded:true});
    }
    return res.json(result);
  });
  app.post(ROUTE+'/:attemptId/grade',requireAdmin,gradeAttempt());
  const recordCompletionEvidence=(component,normalize,learner=false)=>(req,res)=>guarded(req,res,async(db,version,owner,course)=>{
    if(env.SI_CCTV_QA_GRADE_EVIDENCE!=='true'||env.SI_CCTV_QA_COMPLETION_EVIDENCE!=='true')
      return res.status(404).json({message:'Completion evidence QA is not enabled'});
    const enrollmentId=learner?req.cctvLearner?.enrollment?.enrollmentId:req.params?.enrollmentId;
    if(typeof enrollmentId!=='string'||!/^ENR-[0-9]{1,16}$/.test(enrollmentId))throw new AttemptError();
    const evidence=normalize(req.body);
    if(!evidence)return res.status(400).json({message:'Invalid or incomplete QA evidence'});
    const step={component};
    const context=await gradeContext(db,course,enrollmentId,step,version,env);
    if(!context)return res.status(404).json({message:'Active synthetic CCTV enrollment not found'});
    if(context.blocked)return conflict(res);
    if(learner&&context.identity.traineeId!==req.cctvLearner.enrollment.traineeId)return conflict(res);
    const record=await bankRecord(db,version,false);
    if(!record||record.qaApproved!==true||record.version!==version)
      return res.status(404).json({message:'No approved private staging bank is available'});
    if(!await recordEvidence(db,context,step,evidence,now()))return conflict(res);
    return res.status(201).json({recorded:true,component,...(component==='practical'?{
      score:evidence.score,criticalFailures:evidence.criticalFailures,passed:evidence.score>=80&&evidence.criticalFailures===0
    }:{submissionComplete:true})});
  });
  app.post(ROUTE+'/enrollments/:enrollmentId/practical',requireAdmin,recordCompletionEvidence('practical',practicalEvidence));
  app.post(ROUTE+'/enrollments/:enrollmentId/feedback',requireAdmin,recordCompletionEvidence('feedback',feedbackEvidence));
  if(requireLearner){
    app.post(LEARNER_BASE+'/attempts',requireLearner,openAttempt(true,true));
    app.post(LEARNER_BASE+'/attempts/:attemptId/grade',requireLearner,gradeAttempt(true));
    app.post(LEARNER_BASE+'/feedback',requireLearner,recordCompletionEvidence('feedback',feedbackEvidence,true));
  }
}
module.exports={normalizeBank,createAttempt,grade,registerCctvStageBank};
