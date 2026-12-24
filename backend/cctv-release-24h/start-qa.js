'use strict';
// Standalone synthetic staging API. Never start against the shared SI workspace database.
// Run only with an independent Mongo database and private source files, not Git content.
const express=require('express'),helmet=require('helmet'),rateLimit=require('express-rate-limit');
const {MongoClient}=require('mongodb');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {buildRelease}=require('./release');
const {register24hQa}=require('./routes');
const {qaConfig,COLLECTION}=require('./mongo-store');
function createApp({db,release,adminToken,env=process.env,now=Date.now}){
 if(!qaConfig(db,env)||typeof adminToken!=='string'||!/^[-_A-Za-z0-9]{43,128}$/.test(adminToken))throw Error('Isolated QA configuration required');
 const adminDigest=crypto.createHash('sha256').update(adminToken).digest();
 const requireAdmin=(req,res,next)=>{const a=req.headers.authorization||'';if(!a.startsWith('Bearer '))return res.status(401).json({message:'Assessor required'});const d=crypto.createHash('sha256').update(a.slice(7)).digest();return crypto.timingSafeEqual(d,adminDigest)?next():res.status(401).json({message:'Assessor required'});};
 const app=express();app.disable('x-powered-by');app.use(helmet({contentSecurityPolicy:{directives:{mediaSrc:["'self'",'blob:']}}}));app.use(express.json({limit:'100kb'}));app.use(rateLimit({windowMs:60_000,max:60,standardHeaders:true,legacyHeaders:false}));
 app.get('/health',(req,res)=>res.json({status:'ok',scope:'synthetic-qa-only'}));
 register24hQa(app,{getDb:()=>db,getRelease:()=>release,requireAdmin,env,now});
 app.use('/cctv24h-qa',(req,res,next)=>{res.set('Cache-Control','no-store');res.set('X-Robots-Tag','noindex, nofollow');next();},express.static(path.join(__dirname,'ui'),{index:'index.html',fallthrough:false,etag:false,lastModified:false,maxAge:0}));
 app.use((_req,res)=>res.status(404).json({message:'Not found'}));
 return app;
}
async function start(env=process.env){
 const required=env.SI_CCTV_24H_DB_NAME;
 if(env.SI_DEPLOYMENT_ENV!=='staging'||env.SI_CCTV_24H_QA_ENABLED!=='true'||required!=='si_cctv_qa_staging')throw Error('Isolated QA configuration required');
 if(!env.SI_CCTV_24H_MONGODB_URI||!env.SI_CCTV_24H_PRIVATE_DIR||!env.SI_CCTV_24H_ADMIN_TOKEN)throw Error('Private inputs required');
 const connectionString=new URL(env.SI_CCTV_24H_MONGODB_URI);
 if(decodeURIComponent(connectionString.pathname.slice(1))!==required)throw Error('Dedicated DB URI required');
 const privateDir=env.SI_CCTV_24H_PRIVATE_DIR;
 const read=name=>fs.readFileSync(path.join(privateDir,name));
 const release=buildRelease({contentBytes:read('learner-content.json'),foundationBytes:read('foundation-instructor.md'),bankBytes:read('assessment-bank.json'),foundationLearnerBytes:read('foundation-learner.json')});
 const mongo=new MongoClient(env.SI_CCTV_24H_MONGODB_URI,{serverSelectionTimeoutMS:10000});
 await mongo.connect();const db=mongo.db(required);if(!qaConfig(db,env))throw Error('Dedicated QA database required');
 await db.collection(COLLECTION).createIndex({digest:1},{unique:true});
 await db.collection(COLLECTION).createIndex({expiresAt:1},{expireAfterSeconds:0});
 const app=createApp({db,release,adminToken:env.SI_CCTV_24H_ADMIN_TOKEN,env});
 const server=app.listen(Number(env.PORT)||10000,'0.0.0.0',()=>console.log('Isolated CCTV synthetic QA service ready'));
 const close=()=>server.close(()=>mongo.close());process.once('SIGTERM',close);process.once('SIGINT',close);
}
if(require.main===module)start().catch(()=>{console.error('Isolated CCTV synthetic QA startup refused');process.exit(1);});
module.exports={createApp,start};
