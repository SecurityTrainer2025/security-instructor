'use strict';
const {makeStore,qaConfig}=require('./mongo-store');
const {courseSummary,lessonView}=require('./learner-content');
const {help}=require('./study-helper');
const path=require('node:path');
const fs=require('node:fs');
const QRCode=require('qrcode');
const BASE='/api/cctv24h-qa';
// Mount only on the separate synthetic staging DB. Existing course routes are untouched.
function register24hQa(app,{getDb,getRelease,requireAdmin,env=process.env,now=Date.now}){
  const guard=async(req,res,next)=>{
    res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex, nofollow');
    if(!qaConfig(getDb(),env))return res.status(404).json({message:'CCTV 24h QA unavailable'});
    return next();
  };
  const wrap=handler=>async(req,res)=>{
    try{
      const release=await getRelease();
      if(!release||release.course.registrationOpen!==false)throw Error('Release unavailable');
      const store=makeStore({getDb,release,env,now});
      const hdr=req.headers.authorization||'';
      return res.json(await handler(store,hdr.startsWith('Bearer ')?hdr.slice(7):'',req,release));
    }catch(e){return res.status([400,401,404,409].includes(e.status)?e.status:503).json({message:[400,401,404,409].includes(e.status)?e.message:'CCTV 24h QA unavailable'});}
  };
  const admin=(suffix,handler)=>app.post(BASE+'/admin'+suffix,guard,requireAdmin,wrap(handler));
  const learner=(suffix,handler)=>app.post(BASE+'/learner'+suffix,guard,wrap(handler));
  admin('/enroll',s=>s.enroll());
  admin('/:id/practical',(s,_t,r)=>s.practical(r.params.id,r.body?.checks));
  admin('/:id/status',(s,_t,r)=>s.assessorStatus(r.params.id));
  admin('/:id/sample',(s,_t,r)=>s.sample(r.params.id));
  app.get(BASE+'/verify-sample/:id',guard,wrap((s,_t,r)=>s.verifySample(r.params.id)));
  app.get(BASE+'/sample-qr/:id',guard,async(req,res)=>{
    try{
      const release=await getRelease(),store=makeStore({getDb,release,env,now});
      const record=await store.verifySample(req.params.id);
      const origin=String(env.SI_CCTV_24H_VERIFY_ORIGIN||'');
      // No request Host trust and no arbitrary external destination.
      if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin)&&origin!=='https://si-cctv-24h-synthetic-qa.onrender.com')return res.status(404).json({message:'Verification origin not configured'});
      const url=origin+BASE+'/verify-sample/'+record.certificateId;
      const png=await QRCode.toBuffer(url,{type:'png',width:420,margin:4,errorCorrectionLevel:'M'});
      return res.type('png').send(png);
    }catch(e){return res.status(e.status===404?404:503).json({message:'Sample QR unavailable'});}
  });

  app.get(BASE+'/learner/status',guard,wrap((s,t)=>s.learnerStatus(t)));
  app.get(BASE+'/learner/course',guard,wrap(async(s,t,_r,release)=>{await s.learnerStatus(t);return courseSummary(release);}));
  app.get(BASE+'/learner/lesson/:checkpoint',guard,wrap(async(s,t,r,release)=>lessonView(release,await s.learnerStatus(t),r.params.checkpoint)));
  learner('/lesson/:checkpoint/ask',async(s,t,r,release)=>help(lessonView(release,await s.learnerStatus(t),r.params.checkpoint),r.body,Boolean(await s.outstanding(t))));
  app.get(BASE+'/learner/media/:checkpoint',guard,async(req,res)=>{
    try{
      const release=await getRelease();
      const h=req.headers.authorization||'';
      const store=makeStore({getDb,release,env,now});
      const status=await store.learnerStatus(h.startsWith('Bearer ')?h.slice(7):'');
      const view=lessonView(release,status,req.params.checkpoint);
      const dir=env.SI_CCTV_24H_PRIVATE_MEDIA_DIR;
      if(!dir||!Number.isInteger(view.unit)||view.unit<1||view.unit>11)return res.status(404).json({message:'Private review video unavailable'});
      const filename='Unit_'+String(view.unit).padStart(2,'0')+'_PRIVATE_REVIEW.mp4';
      const target=path.join(dir,filename);
      if(!fs.existsSync(target))return res.status(404).json({message:'Private review video unavailable'});
      res.set('X-Content-Type-Options','nosniff');
      return res.sendFile(path.resolve(target));
    }catch(e){return res.status([400,401,404,409].includes(e.status)?e.status:503).json({message:'Private review video unavailable'});}
  });

  app.get(BASE+'/learner/outstanding',guard,wrap((s,t)=>s.outstanding(t)));
  learner('/diagnostic/open',(s,t,r)=>s.openDiagnostic(t,r.body?.language));
  learner('/diagnostic',(s,t,r)=>s.diagnostic(t,r.body?.ticket,r.body?.answers));
  learner('/open',(s,t,r)=>s.open(t,r.body?.checkpoint,r.body?.language));
  learner('/submit',(s,t,r)=>s.submit(t,r.body?.ticket,r.body?.answers));
  learner('/feedback',(s,t,r)=>s.feedback(t,r.body?.ratings));
}
module.exports={BASE,register24hQa};
