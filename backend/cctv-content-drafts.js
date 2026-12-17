'use strict';

const {CCTV_CODE,CCTV_SLUG,loadQaCourse}=require('./cctv-stage-pilot');
const COLLECTION='cctvcoursedraftrevisions';
const STATUS='internal-review-not-live';
const MAX_BYTES=128*1024;
const PATH='/api/admin/cctv-content-draft';

class DraftError extends Error{
  constructor(message,status=400){super(message);this.status=status;}
}
function shape(value,required,at,optional=[]){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new DraftError(at+' must be an object');
  for(const key of Object.keys(value))if(!required.includes(key)&&!optional.includes(key))
    throw new DraftError(at+' contains unsupported fields');
  for(const key of required)if(!Object.hasOwn(value,key))throw new DraftError(at+' is missing '+key);
}
function plain(value,max,at){
  if(typeof value!=='string')throw new DraftError(at+' must be plain text');
  const text=value.replace(/\r\n?/g,'\n').normalize('NFC').trim();
  if(!text||text.length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(text)||/<\/?[a-z!][^>]*>/i.test(text)||/\b(?:https?|file):\/\/|\bdata:(?:image|audio|video|application)\//i.test(text))
    throw new DraftError(at+' must be nonempty plain text of at most '+max+' characters without embedded links or media');
  return text;
}
function translated(value,max,at){
  shape(value,['ar','en'],at);
  return {ar:plain(value.ar,max,at+'.ar'),en:plain(value.en,max,at+'.en')};
}
const numberLabel=n=>String(n).padStart(2,'0');
function normalizeImport(input){
  shape(input,['courseId','slug','contentVersion','status','registrationEnabled','containsExamKeys','containsSimulator','units','expectedRevision'],'packet',['source']);
  if(Buffer.byteLength(JSON.stringify(input),'utf8')>MAX_BYTES)throw new DraftError('Draft payload exceeds 128 KiB',413);
  if(input.courseId!==CCTV_CODE||input.slug!==CCTV_SLUG||input.status!==STATUS||
    input.registrationEnabled!==false||input.containsExamKeys!==false||input.containsSimulator!==false)
    throw new DraftError('Only the CCTV internal-review packet with all release flags disabled is accepted');
  if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||input.expectedRevision>=Number.MAX_SAFE_INTEGER)
    throw new DraftError('expectedRevision must be a nonnegative safe integer below the maximum revision');
  if(typeof input.contentVersion!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(input.contentVersion))
    throw new DraftError('contentVersion must be a nonempty version label');
  if(input.source!==undefined&&(typeof input.source!=='string'||input.source.length>500))
    throw new DraftError('source must be a short plain-text label when included');
  if(!Array.isArray(input.units)||input.units.length!==10)throw new DraftError('Exactly 10 units are required');
  const units=input.units.map((unit,i)=>{
    const n=numberLabel(i+1), id='cctv-u'+n, at='unit '+n;
    shape(unit,['id','hours','title','outcome','principle','walkthrough','exercises'],at);
    if(unit.id!==id||unit.hours!==4||!Array.isArray(unit.exercises)||unit.exercises.length!==3)
      throw new DraftError(at+' must have the expected ID, four hours and three exercises');
    const exercises=unit.exercises.map((exercise,j)=>{
      const exId='P'+n+'-'+(j+1);
      shape(exercise,['id','title','case','steps','deliverable'],exId);
      if(exercise.id!==exId||!Array.isArray(exercise.steps)||exercise.steps.length!==3)
        throw new DraftError(exId+' must have the expected ID and three steps');
      return {id:exId,title:translated(exercise.title,240,exId+' title'),
        case:translated(exercise.case,2500,exId+' case'),
        steps:exercise.steps.map((step,k)=>translated(step,800,exId+' step '+(k+1))),
        deliverable:translated(exercise.deliverable,1000,exId+' deliverable')};
    });
    return {id,hours:4,title:translated(unit.title,240,at+' title'),outcome:translated(unit.outcome,1200,at+' outcome'),
      principle:translated(unit.principle,2500,at+' principle'),walkthrough:translated(unit.walkthrough,4000,at+' walkthrough'),exercises};
  });
  return {expectedRevision:input.expectedRevision,contentVersion:input.contentVersion,units};
}
const key=revision=>CCTV_CODE+':'+revision;
const latest=collection=>collection.find({courseId:CCTV_CODE}).sort({revision:-1}).limit(1).next();
const summary=row=>({courseId:CCTV_CODE,slug:CCTV_SLUG,status:STATUS,contentVersion:row.contentVersion,
  revision:row.revision, importedAt:row.importedAt, unitCount:10, hours:40, exerciseCount:30,
  registrationEnabled:false, containsExamKeys:false, containsSimulator:false, public:false});

async function importDraft(db,input){
  const {expectedRevision,contentVersion,units}=normalizeImport(input);
  const collection=db.collection(COLLECTION);
  const current=(await latest(collection))?.revision||0;
  if(current!==expectedRevision)throw new DraftError('Draft revision changed; read the latest revision before importing',409);
  const revision=expectedRevision+1;
  const row={_id:key(revision),courseId:CCTV_CODE,revision,contentVersion,units,importedAt:new Date()};
  try{
    // Deterministic _id plus MongoDB's unique _id index prevents concurrent duplicate revisions.
    await collection.insertOne(row);
  }catch(error){
    if(error?.code===11000)throw new DraftError('Draft revision changed; read the latest revision before importing',409);
    throw error;
  }
  return summary(row);
}
async function readDraft(db,requested){
  let revision;
  if(requested!==undefined){
    if(!/^[1-9]\d{0,15}$/.test(requested)||!Number.isSafeInteger(Number(requested)))
      throw new DraftError('Invalid draft revision');
    revision=Number(requested);
  }
  const collection=db.collection(COLLECTION);
  const row=revision===undefined?await latest(collection):await collection.findOne({_id:key(revision),courseId:CCTV_CODE});
  if(!row)throw new DraftError('CCTV draft revision not found',404);
  return {...summary(row),units:row.units};
}
function registerCctvDraftRoutes(app,{requireAdmin,getDb,env=process.env}){
  const route=handler=>async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      const db=getDb();
      if(!await loadQaCourse(db,env))return res.status(404).json({message:'CCTV staging draft authoring is not enabled'});
      return await handler(db,req,res);
    }catch(error){
      if(error instanceof DraftError)return res.status(error.status).json({message:error.message});
      console.error('CCTV staging draft storage error:',error?.name||'UnknownError');
      return res.status(500).json({message:'Unable to handle the CCTV staging draft'});
    }
  };
  app.post(PATH,requireAdmin,route(async(db,req,res)=>res.status(201).json(await importDraft(db,req.body))));
  app.get(PATH,requireAdmin,route(async(db,req,res)=>res.json(await readDraft(db))));
  app.get(PATH+'/:revision',requireAdmin,route(async(db,req,res)=>res.json(await readDraft(db,req.params.revision))));
}
module.exports={registerCctvDraftRoutes,normalizeImport,importDraft,readDraft};
