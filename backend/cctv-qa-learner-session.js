'use strict';
const {randomBytes,createHash}=require('node:crypto');
const {CCTV_CODE,loadQaCourse,canRegister}=require('./cctv-stage-pilot');
const {TRACK,readLearnerProgress}=require('./cctv-learner-gates');
const {readDraft}=require('./cctv-content-drafts');
const {normalizeQuestion,reviewedAnswer}=require('./cctv-course-qa');
const BASE='/api/cctv-qa/learner';
const COLLECTION='cctvqasessions';
const ID=/^ENR-[0-9]{1,16}$/;
const TOKEN=/^CCTVQA\.[A-Za-z0-9_-]{43}$/;
const TTL=45*60*1000;
const digest=token=>createHash('sha256').update(token).digest('hex');
const revisionOf=env=>String(env.SI_CCTV_QA_CONTENT_REVISION||'').trim();

function createCctvLearnerSessions({getDb,env=process.env,now=Date.now,newToken=()=> 'CCTVQA.'+randomBytes(32).toString('base64url')}){
  const ready=async()=>{
    const revision=revisionOf(env);
    if(env.SI_CCTV_QA_LEARNER_SESSIONS!=='true'||env.SI_CCTV_LEARNER_QA!=='true'||
      env.SI_CCTV_QA_GRADE_EVIDENCE!=='true'||!/^\d{1,15}$/.test(revision)||Number(revision)<1)return null;
    const db=getDb(),course=await loadQaCourse(db,env);
    if(!course)return null;
    return {db,course,revision};
  };
  const findEnrollment=async({db,course},enrollmentId)=>{
    if(typeof enrollmentId!=='string'||!ID.test(enrollmentId))return null;
    const e=await db.collection('enrollments').findOne({enrollmentId,courseId:CCTV_CODE,cctvTrack:TRACK});
    if(!e||!['active','completed'].includes(e.status))return null;
    const trainee=await db.collection('trainees').findOne({traineeId:e.traineeId},{projection:{email:1,idNumber:1}});
    return canRegister(db,course,trainee?.email,env)&&/^QA-CCTV-[0-9a-f]{18}$/.test(trainee?.idNumber??'')?e:null;
  };
  const guard=handler=>async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try{
      const settings=await ready();
      if(!settings)return res.status(404).json({message:'CCTV learner QA is not enabled'});
      return await handler(req,res,next,settings);
    }catch{
      return res.status(503).json({message:'CCTV learner QA is unavailable'});
    }
  };
  const requireLearner=guard(async(req,res,next,settings)=>{
    const header=req.headers?.authorization;
    const token=typeof header==='string'&&header.startsWith('Bearer ')?header.slice(7):'';
    const deny=()=>res.status(401).json({message:'Valid synthetic learner access is required'});
    if(!TOKEN.test(token))return deny();
    const row=await settings.db.collection(COLLECTION).findOne({digest:digest(token),revision:settings.revision,expiresAt:{$gt:new Date(now())}});
    if(!row)return deny();
    const enrollment=await findEnrollment(settings,row.enrollmentId);
    if(!enrollment||row.traineeId!==enrollment.traineeId)return deny();
    req.cctvLearner={...settings,enrollment};
    return next();
  });
  function register(app,requireAdmin){
    app.post('/api/admin/cctv-qa-learner-sessions/:enrollmentId',requireAdmin,guard(async(req,res,_next,settings)=>{
      const enrollment=await findEnrollment(settings,req.params?.enrollmentId);
      if(enrollment?.status!=='active')return res.status(404).json({message:'Active synthetic CCTV enrollment not found'});
      const revision=await readDraft(settings.db,settings.revision);
      if(revision.public!==false)return res.status(404).json({message:'CCTV private revision not found'});
      const token=newToken();
      if(!TOKEN.test(token))throw Error('Token source is not available');
      const expiresAt=new Date(now()+TTL);
      const saved=await settings.db.collection(COLLECTION).replaceOne({_id:enrollment.enrollmentId},{
        _id:enrollment.enrollmentId,enrollmentId:enrollment.enrollmentId,traineeId:enrollment.traineeId,
        revision:settings.revision,digest:digest(token),expiresAt
      },{upsert:true});
      if(!saved?.acknowledged)throw Error('Unable to save synthetic session');
      return res.status(201).json({token,expiresAt:expiresAt.toISOString()});
    }));
    app.delete('/api/admin/cctv-qa-learner-sessions/:enrollmentId',requireAdmin,guard(async(req,res,_next,{db})=>{
      const id=req.params?.enrollmentId;
      if(typeof id!=='string'||!ID.test(id))return res.status(400).json({message:'Invalid enrollment ID'});
      const result=await db.collection(COLLECTION).deleteOne({_id:id});
      if(!result?.acknowledged)throw Error('Unable to revoke synthetic session');
      return res.json({ok:true});
    }));
    app.get(BASE+'/progress',requireLearner,async(req,res)=>{
      try{
        const {db,enrollment,revision}=req.cctvLearner;
        const progress=await readLearnerProgress(db,enrollment);
        return res.json({...progress,revision:Number(revision)});
      }catch{return res.status(503).json({message:'CCTV learner progress is unavailable'});}
    });
    app.get(BASE+'/lessons/:unitId',requireLearner,async(req,res)=>{
      try{
        const {db,enrollment,revision}=req.cctvLearner;
        const p=await readLearnerProgress(db,enrollment),id=req.params?.unitId;
        const canRead=[...p.completedSteps,p.nextStep].some(s=>s?.component==='lesson'&&s.unitId===id);
        if(!canRead)return res.status(404).json({message:'Lesson is not available'});
        const draft=await readDraft(db,revision),unit=draft.units.find(u=>u.id===id);
        if(!unit)return res.status(404).json({message:'Lesson is not available'});
        return res.json({revision:Number(revision),unit:{id:unit.id,hours:unit.hours,title:unit.title,
          outcome:unit.outcome,principle:unit.principle,walkthrough:unit.walkthrough,exercises:unit.exercises}});
      }catch{return res.status(503).json({message:'CCTV learner content is unavailable'});}
    });
    app.post(BASE+'/lessons/:unitId/ask',requireLearner,async(req,res)=>{
      if(env.SI_CCTV_QA_LEARNER_ASK!=='true')return res.status(404).json({message:'Ask SI is not enabled for QA learners'});
      let input;
      try{input=normalizeQuestion(req.body);}catch{return res.status(400).json({message:'Send a question up to 360 characters'});}
      try{
        const {db,enrollment,revision}=req.cctvLearner,id=req.params?.unitId;
        const p=await readLearnerProgress(db,enrollment);
        const hasLesson=[...p.completedSteps,p.nextStep].some(s=>s?.component==='lesson'&&s.unitId===id);
        if(!hasLesson)return res.status(404).json({message:'Lesson is not available'});
        return res.json(await reviewedAnswer(()=>readDraft(db,revision),input,{unitId:id}));
      }catch{return res.status(503).json({message:'Ask SI is temporarily unavailable'});}
    });
  }
  return {register,requireLearner};
}
module.exports={BASE,createCctvLearnerSessions};
