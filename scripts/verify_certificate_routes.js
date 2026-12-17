'use strict';
// Exercise the real issuer/route handlers and page scripts without a database or email.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
const read=p=>readFileSync(join(__dirname,'..',p),'utf8');
const site='https://securitytrainer2025.github.io/security-instructor/frontend/';
const api='https://security-instructor.onrender.com';
const staging='https://si-staging-ui.onrender.com/';
const catalog=[
  ['CRS-FIRE-001','fire-safety-emergency-response','Fire Safety & Emergency Response','السلامة من الحرائق'],
  ['CRS-CROWD-001','crowd-management-event-security','Crowd Management & Event Security','إدارة الحشود'],
  ['CRS-VEHICLE-001','vehicle-search-security-inspection','Vehicle Search & Security Inspection','تفتيش المركبات'],
  ['CRS-PERSON-001','person-search-security-screening','Person Search & Security Screening','تفتيش الأشخاص'],
  ['CRS-TRAFFIC-001','traffic-management-vehicle-control','Traffic Management & Vehicle Control','إدارة المرور'],
];
const matches=(row,query)=>Object.entries(query).every(([key,value])=>
  key==='$or'?value.some(part=>matches(row,part)):key.split('.').reduce((result,k)=>result?.[k],row)===value);
const query=(rows,params)=>({lean:async()=>rows.find(row=>matches(row,params))||null});
function fixture(course,{mode='production',selfStudy=false,passes=true,enabled=true,status='completed'}={}){
  const [courseId,slug,courseNameEn,courseNameAr]=course;
  const enrollments=[{enrollmentId:'fixture-enrollment',traineeId:'fixture-trainee',courseId,courseNameEn,courseNameAr,status,selfStudy,score:91}];
  const courses=[{code:courseId,slug,durationHours:24,level:'Level 1',trainerName:'Test Trainer'}];
  const trainees=[{traineeId:'fixture-trainee',englishFirstName:'Test',englishLastName:'Learner',arabicFirstName:'متدرب',arabicLastName:'اختبار',email:'test@example.invalid',idNumber:'TEST0001'}];
  const access=[{enrollmentId:'fixture-enrollment',courseSlug:slug,progress:{finalPassed:passes}}];
  const certs=[], mail=[], encodedQR=[], routes=new Map();
  const models={TrainingCertificateTrainee:trainees,TrainingCertificateEnrollment:enrollments,TrainingCertificate:certs};
  const mongoose={
    Schema:function(){},
    model(name){const rows=models[name];return {findOne:params=>query(rows,params),create:async data=>{const row={issuedAt:new Date('2026-12-17'),verificationStatus:'valid',...data};rows.push(row);return row;},updateOne:async (params,change)=>Object.assign(await query(rows,params).lean(),change.$set)};},
    Types:{ObjectId:{isValid:()=>false}},
    connection:{collection:name=>({findOne:async params=>query({trainingcourses:courses,selfstudyaccess:access}[name],params).lean()})},
  };
  const modules={
    './traffic-course-curriculum':{meta:{durationHours:24,finalPassScore:70,modules:[{en:'Traffic Safety',ar:'السلامة المرورية'}]}},
    './traffic-deployment':{PRODUCTION_FRONTEND:site.slice(0,-1),trafficDatabaseMode:()=>mode,trafficCertificatesEnabled:()=>enabled},
    './staging-mail.js':{canSendMailTo:to=>to==='test@example.invalid'},
    './cctv-stage-pilot':require('../backend/cctv-stage-pilot'),
    express:{application:{get(){},post(){},patch(){}}},mongoose,crypto:require('node:crypto'),dotenv:{config(){}},
    qrcode:{toString:async url=>(encodedQR.push(url),'<svg xmlns="http://www.w3.org/2000/svg"></svg>')},
  };
  const context={module:{exports:{}},require:name=>{assert.ok(name in modules,name);return modules[name];},console,
    process:{env:{SI_DEPLOYMENT_ENV:mode,FRONTEND_PUBLIC_URL:mode==='staging'?staging:site,BREVO_API_KEY:'fixture-only',MAIL_FROM:'sender@example.invalid'}},
    fetch:async (url,options)=>{assert.equal(url,'https://api.brevo.com/v3/smtp/email');mail.push(JSON.parse(options.body));return {ok:true};}};
  vm.runInNewContext(read('backend/training-certificate-routes.js'),context);
  const {issueForEnrollment,registerTrainingCertificateDirectRoutes}=context.module.exports;
  registerTrainingCertificateDirectRoutes({get:(url,handler)=>routes.set(url,handler)});
  const endpoint='/api/training-certificates/:certificateId';
  async function get(path,{id,view}={}){
    const res={code:200,headers:{},status(code){this.code=code;return this;},set(k,v){this.headers[k]=v;return this;},type(v){return this.set('Content-Type',v);},json(v){this.data=v;return this;},send(v){this.data=v;return this;},end(){return this;}};
    assert.ok(routes.has(path),path);await routes.get(path)({params:{certificateId:id},query:{id,view}},res);return res;
  }
  return {issue:()=>issueForEnrollment('fixture-enrollment'),certs,mail,encodedQR,endpoint,get};
}
function inline(path){ return [...read(path).matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1]; }
function dom(){
  const el=()=>({style:{},classList:{add(){},toggle(){}},append(){},replaceChildren(){},appendChild(child){this.child=child;},querySelector:()=>el(),closest:()=>el()});
  const elements=new Map(), classes=[];
  const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id);};
  get('certificate').classList.add=name=>classes.push(name);
  get('certificate').querySelector=()=>el();
  return {get,classes,document:{getElementById:get,createElement:el}};
}
async function show(url,route){
  const d=dom(), location=new URL(url);let redirect;
  location.replace=next=>{redirect=next;};
  const window={location};
  vm.runInNewContext(read('frontend/traffic-staging-config.js'),{window});
  if(location.searchParams.get('traffic'))assert.ok(window.SI_TRAFFIC_API);
  const calls=[];
  await vm.runInNewContext(inline('frontend/certificate.html'),{...d,window,location,URL,URLSearchParams,requestAnimationFrame(){},
    fetch:async endpoint=>{calls.push(endpoint);const response=await route(new URL(endpoint));return {status:response.code,ok:response.code===200,text:async()=>JSON.stringify(response.data),json:async()=>response.data};}});
  return {...d,redirect,calls};
}
async function dashboard(cert,expectedView,expectedVerify,baseAPI=api){
  const opened=[],buttons={view:{dataset:{viewCert:cert.certificateId}},verify:{dataset:{verifyCert:cert.certificateId}}};
  const rows={innerHTML:''};
  const window={SI_ADMIN_CONFIG:{api:baseAPI,tokenKey:'fixture'},open:href=>opened.push(new URL(href,site+'admin/index.html'))};
  vm.runInNewContext(read('frontend/certificates-center.js'),{window,URL,location:new URL(site+'admin/index.html'),console,
    localStorage:{getItem:()=>null},fetch:async()=>({ok:true,json:async()=>({certificates:[cert]})}),setInterval(){},setTimeout(){},
    document:{querySelector:()=>null,querySelectorAll:s=>[buttons[s.includes('verify')?'verify':'view']],getElementById:id=>id==='certificateRows'?rows:{value:''},addEventListener(){}}});
  await window.SICertificates.refresh();
  assert.match(rows.innerHTML,/data-view-cert/);
  buttons.view.onclick();buttons.verify.onclick();
  for(const [i,name] of [expectedView,expectedVerify].entries()){
    assert.equal(opened[i].pathname.split('/').at(-1),name);assert.equal(opened[i].searchParams.get('id'),cert.certificateId);
  }
}
async function retryTest(course,finalPassed,enabled,expected){
  const src=read('backend/self-study-routes.js');
  const block=src.match(/const certificateRetryHandler=[\s\S]*?(?=\nconst finalQuestionsHandler=)/);
  assert.ok(block,'Could not find self-study certificate handler');
  const f=fixture(course,{selfStudy:true,passes:finalPassed,enabled});
  let code=200,body,saved;
  const res={status(n){code=n;return this;},json(d){body=d;}};
  const context={TRAFFIC_SLUG:catalog.at(-1)[1],TRAFFIC_META:{code:catalog.at(-1)[0]},baseProgress:()=>({}),expandedTraffic:()=>false,
    trafficCertificateEnabled:()=>enabled,console,
    mongoose:{connection:{collection:name=>name==='enrollments'?{findOne:async()=>({status:'completed'})}:{updateOne:async(_,{$set:data})=>{saved=data['progress.certificateId'];}}}},
    require:name=>{assert.equal(name,'./training-certificate-routes.js');return {issueForEnrollment:f.issue};}};
  const retry=vm.runInNewContext(block[0]+'\ncertificateRetryHandler;',context);
  await retry({selfStudy:{_id:'fixture-access',courseSlug:course[1],enrollmentId:'fixture-enrollment',progress:{finalPassed}}},res);
  assert.equal(code,expected);
  if(expected===200){assert.equal(body.certificateId,saved);assert.equal(f.certs.length,1);}
  else {assert.equal(f.certs.length,0);assert.equal(saved,undefined);}
}
async function run(){
  assert.ok(catalog.every(([id])=>read('backend/server.js').includes(id)),'Published course IDs changed; adjust the certificate test matrix.');
  const traffic=catalog.at(-1);
  const cases=[...catalog.map(course=>({course,options:{},dedicated:false})),
    {course:catalog[0],options:{selfStudy:true},dedicated:false},
    {course:traffic,options:{selfStudy:true},dedicated:true},
    {course:traffic,options:{mode:'staging',selfStudy:true},dedicated:true}];
  for(const {course,options,dedicated} of cases){
    const f=fixture(course,options),cert=await f.issue(),id=cert.certificateId;
    const stage=options.mode==='staging',view=dedicated?'traffic-certificate.html':'certificate.html',verify=dedicated?'traffic-verify.html':'verify.html';
    const route=dedicated?(stage?'/api/verify/traffic-staging-certificate':'/api/verify/traffic-certificate'):'/api/verify/training-certificate';
    assert.equal(cert.courseNameEn,course[2]);assert.equal(cert.courseNameAr,course[3]);assert.ok(cert.trainingTopics.length);
    assert.equal(cert.emailStatus,'sent');assert.equal((await f.issue()).certificateId,id);assert.equal(f.mail.length,1);
    const viewUrl=new URL((stage?staging:site)+view);viewUrl.searchParams.set('id',id);
    assert.match(f.mail[0].textContent,new RegExp(view+'[?]id='+id));assert.ok(f.mail[0].textContent.includes(cert.verificationUrl));
    const verified=await f.get(route,{id,view:'certificate'});assert.equal(verified.data.valid,true);assert.equal(verified.data.certificateId,id);
    const generic=await f.get(f.endpoint,{id});assert.equal(generic.code,dedicated?404:200);
    await dashboard(cert,view,verify,stage?'https://si-avs-staging-test.onrender.com':api);
    if(dedicated){
      const wrapper={URL,URLSearchParams,location:new URL(viewUrl),document:{getElementById:()=>({})}};
      wrapper.location.replace=href=>{viewUrl.href=href;};
      vm.runInNewContext(inline('frontend/traffic-certificate.html'),wrapper);
      assert.equal(viewUrl.searchParams.get('traffic'),'1');
      assert.equal(viewUrl.searchParams.get('id'),id);
    }
    const result=await show(viewUrl,endpoint=>endpoint.pathname.includes('/verify/')?f.get(endpoint.pathname,{id:endpoint.searchParams.get('id'),view:endpoint.searchParams.get('view')}):f.get(f.endpoint,{id:endpoint.pathname.split('/').at(-1)}));
    assert.equal(result.get('name').textContent,'Test Learner');
    assert.equal(result.get('courseEn').textContent,course[2]);
    assert.equal(result.get('id').textContent,id);assert.match(result.get('qr').child.src,/\/qr(?:\?|$)/);
    assert.equal(new URL(result.get('verifyLink').href).pathname.split('/').at(-1),verify);
    const qr=await f.get(f.endpoint+'/qr',{id});assert.equal(qr.code,200);assert.match(qr.headers['Content-Type'],/^image\//);
    assert.deepEqual(f.encodedQR,[cert.verificationUrl]);
    if(dedicated)assert.equal(qr.headers['Cross-Origin-Resource-Policy'],'cross-origin');
    if(dedicated&&!stage){
      const legacy=new URL('certificate.html?id='+id,site);
      const active=await show(legacy,u=>u.pathname.includes('/verify/')?f.get(route,{id:u.searchParams.get('id')}):f.get(f.endpoint,{id}));
      assert.equal(new URL(active.redirect).searchParams.get('traffic'),'1');
      const unavailable=await show(legacy,()=>({code:503,data:{message:'Service temporarily unavailable'}}));
      assert.equal(unavailable.redirect,undefined);assert.equal(unavailable.calls.length,1);
      cert.verificationStatus='revoked';
      const revoked=await show(legacy,u=>u.pathname.includes('/verify/')?f.get(route,{id:u.searchParams.get('id')}):f.get(f.endpoint,{id}));
      assert.equal(revoked.redirect,undefined);assert.equal((await f.get(route,{id})).data.valid,false);
      const incorrect=await show(legacy,u=>u.pathname.includes('/verify/')?{code:200,data:{valid:true,courseId:traffic[0],certificateId:'SI-CERT-WRONG'}}:f.get(f.endpoint,{id}));
      assert.equal(incorrect.redirect,undefined);
      const unknown=await show(new URL('certificate.html?id=SI-CERT-UNKNOWN',site),u=>u.pathname.includes('/verify/')?f.get(route,{id:u.searchParams.get('id')}):f.get(f.endpoint,{id:'SI-CERT-UNKNOWN'}));
      assert.equal(unknown.redirect,undefined);assert.ok(unknown.classes.includes('load-failed'));
    }
    console.log('PASS:',course[0],stage?'staging self-study':options.selfStudy?'production self-study':'regular enrollment','issuance + email links + admin + certificate page + verification + QR');
  }
  for(const [options,message] of [[{status:'pending'},/must be completed/],[{selfStudy:true,passes:false},/must be passed/],[{selfStudy:true,enabled:false},/disabled/]]){
    const f=fixture(traffic,options);await assert.rejects(f.issue,message);assert.equal(f.certs.length,0);assert.equal(f.mail.length,0);
  }
  for(const course of [catalog[0],traffic]){
    await retryTest(course,true,true,200);
    await retryTest(course,false,true,403);
  }
  await retryTest(traffic,true,false,503);
  console.log('PASS: Fire and Traffic self-study certificate retries and safety gates');
  console.log('PASS: incomplete, failed final, disabled issuance, invalid legacy link, revoked record, and temporary service failure stay blocked');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
