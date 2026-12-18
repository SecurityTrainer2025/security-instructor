'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
// Only run against a freshly-provisioned loopback fixture. Never add source packets to git.
const origin=process.env.SI_QA_LOCAL_ORIGIN;
if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin||''))throw new Error('Use an explicit loopback origin and disposable DB.');
const input=(name)=>{if(!process.env[name])throw new Error(name+' is required');return process.env[name];};
const bank=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_BANK_FILE')));
const draft=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_CONTENT_FILE')));
const B='/api/admin/cctv-qa-bank-attempts', A='/api/admin';
let token='';
async function call(path,method='GET',body,status=200,raw=false){
  const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
  if(r.status!==status)throw Error(method+' '+path+' expected '+status+' got '+r.status+' '+(await r.text()).slice(0,250));
  return raw?r:r.json();
}
(async()=>{
  const ui=await call('/cctv-qa/','GET',undefined,200,true);
  assert.match(ui.headers.get('cache-control'),/no-store/);
  assert.match(await ui.text(),/تجربة مسار دورة الكاميرات/);
  assert.match(await (await call('/cctv-qa/app.js','GET',undefined,200,true)).text(),/createElement/);
  assert.doesNotMatch(JSON.stringify(await call('/api/courses')),/CRS-CCTV-001/);
  await call(B+'/readiness','GET',undefined,401);
  token=(await call(A+'/login','POST',{email:input('SI_QA_LOCAL_ADMIN_EMAIL'),password:input('SI_QA_LOCAL_ADMIN_PASSWORD')})).token;
  await call(A+'/cctv-content-draft','POST',{...draft,expectedRevision:0},201);
  const d=await call(A+'/cctv-content-draft');assert.equal(d.units.length,10);
  const r=await call(A+'/cctv-qa-learner-registration','POST',{},201),id=r.enrollmentId;
  assert.match(id,/^ENR-\d+$/);
  const route=B+'/enrollments/'+id, complete=A+'/enrollments/'+id+'/complete-certificate';
  await call(complete,'POST',{},409);
  await call(A+'/enrollments/'+id+'/status','PATCH',{status:'active'});
  const select=(kind,unit)=>({kind,language:unit%2?'ar':'en',...(unit?{unit}:{})});
  await call(route,'POST',select('lesson',2),409);
  async function take(kind,unit,numWrong){
    const a=await call(route,'POST',select(kind,unit),201);
    assert.doesNotMatch(JSON.stringify(a),/"answer"|"rationale"/);
    const answers=a.questions.map((q,i)=>{
      const l=a.language;
      const item=bank.items.find(x=>x.kind===kind&&(!unit||x.unit===unit)&&x.prompt[l]===q.prompt&&x.choices.every(c=>q.choices.some(o=>o.text===c.text[l])));
      assert.ok(item);
      const correct=item.choices.find(c=>c.id===item.answer).text[l];
      return {questionId:q.id,choiceId:q.choices.find(c=>i<numWrong?c.text!==correct:c.text===correct).id};
    });
    return call(B+'/'+a.attemptId+'/grade','POST',{answers});
  }
  assert.deepEqual(await take('lesson',1,2),{correct:3,total:5,passed:false,recorded:true});
  for(let i=1;i<=10;i++)assert.deepEqual(await take('lesson',i,1),{correct:4,total:5,passed:true,recorded:true});
  assert.deepEqual(await take('final',0,9),{correct:21,total:30,passed:true,recorded:true});
  await call(complete,'POST',{},409);
  const rubric='qa-fixture-30-v1', checks=Array(30).fill(2);checks[0]=1;
  const practical=await call(route+'/practical','POST',{rubric,checks},201);assert.equal(practical.passed,false);
  await call(route+'/feedback','POST',{ratings:Array(10).fill(4)},409);
  checks[0]=2;assert.equal((await call(route+'/practical','POST',{rubric,checks},201)).passed,true);
  await call(complete,'POST',{},409);
  await call(route+'/feedback','POST',{ratings:Array(10).fill(4)},201);
  const c=await call(complete,'POST',{});
  assert.equal(c.certificateIssued,true);assert.equal(c.emailStatus,'qa_suppressed');
  const same=await call(complete,'POST',{});assert.equal(c.certificateId,same.certificateId);
  const q=await call('/api/training-certificates/'+c.certificateId+'/qr','GET',undefined,200,true);
  assert.match(q.headers.get('content-type'),/image\/(png|svg\+xml)/);
  const png=Buffer.from(await q.arrayBuffer());
  const v=await call('/api/verify/training-certificate?id='+c.certificateId);assert.equal(v.valid,true);assert.equal(v.courseId,'CRS-CCTV-001');
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  const {PNG}=require('pngjs');
  const jsQR=require('jsqr');
  const picture=PNG.sync.read(png);
  const decoded=jsQR(Uint8ClampedArray.from(picture.data),picture.width,picture.height);
  assert.equal(decoded?.data,origin+'/api/verify/training-certificate?id='+c.certificateId);
  const qrResponse=await fetch(decoded.data);assert.equal(qrResponse.status,200);assert.equal((await qrResponse.json()).valid,true);
  console.log('PASS actual isolated MongoDB/HTTP: production catalogue unchanged, authenticated private import, synthetic enrollment, 10 sequential lesson checks, final, critical practical block, feedback, idempotent no-mail certificate and QR verified.');
})().catch(e=>{console.error('Local CCTV QA failed:',e.message);process.exitCode=1;});
