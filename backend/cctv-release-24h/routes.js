'use strict';
const {makeStore,qaConfig}=require('./mongo-store');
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
      return res.json(await handler(store,hdr.startsWith('Bearer ')?hdr.slice(7):'',req));
    }catch(e){return res.status([400,401,404,409].includes(e.status)?e.status:503).json({message:[400,401,404,409].includes(e.status)?e.message:'CCTV 24h QA unavailable'});}
  };
  const admin=(suffix,handler)=>app.post(BASE+'/admin'+suffix,guard,requireAdmin,wrap(handler));
  const learner=(suffix,handler)=>app.post(BASE+'/learner'+suffix,guard,wrap(handler));
  admin('/enroll',s=>s.enroll());
  admin('/:id/practical',(s,_t,r)=>s.practical(r.params.id,r.body?.checks));
  admin('/:id/status',(s,_t,r)=>s.assessorStatus(r.params.id));
  admin('/:id/sample',(s,_t,r)=>s.sample(r.params.id));
  app.get(BASE+'/learner/status',guard,wrap((s,t)=>s.learnerStatus(t)));
  app.get(BASE+'/learner/outstanding',guard,wrap((s,t)=>s.outstanding(t)));
  learner('/diagnostic/open',(s,t,r)=>s.openDiagnostic(t,r.body?.language));
  learner('/diagnostic',(s,t,r)=>s.diagnostic(t,r.body?.ticket,r.body?.answers));
  learner('/open',(s,t,r)=>s.open(t,r.body?.checkpoint,r.body?.language));
  learner('/submit',(s,t,r)=>s.submit(t,r.body?.ticket,r.body?.answers));
  learner('/feedback',(s,t,r)=>s.feedback(t,r.body?.ratings));
}
module.exports={BASE,register24hQa};
