'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const p=require('./cctv-stage-pilot');
const {normalizeAction,openAiProvider,registerCctvUnit1Assistant}=require('./cctv-unit1-assistant');
const route='/api/admin/cctv-unit1-assistant';
const action={unitId:'cctv-u01',language:'en',mode:'simplify',topic:'check'};
const env={
  SI_DEPLOYMENT_ENV:'staging',SI_CCTV_STAGE_QA:'true',SI_TRAFFIC_STAGING_DB_NAME:'si_qa_staging',
  SI_QA_TEST_EMAIL:'qa@example.test',SI_CCTV_UNIT1_ASSISTANT:'true',
  SI_CCTV_ASSISTANT_PROVIDER:'openai',SI_CCTV_ASSISTANT_OPENAI_ENABLED:'true',
  SI_CCTV_ASSISTANT_OPENAI_API_KEY:'synthetic-fixture-only',SI_CCTV_ASSISTANT_OPENAI_MODEL:'fixture-model'
};
function harness({settings=env,databaseName=env.SI_TRAFFIC_STAGING_DB_NAME,course=p.COURSE,answer=async()=> 'Synthetic guidance.',clock=()=>0}={}){
  let registration,dbCalls=0,callCount=0;
  const auth=(req,res,next)=>req.authorized?next():res.status(401).json({message:'Administrative authentication required'});
  const app={post:(...args)=>{assert.equal(registration,undefined);registration=args;}};
  const db={databaseName,collection(name){
    dbCalls++;
    assert.equal(name,'trainingcourses');return{findOne:async()=>course};
  }};
  registerCctvUnit1Assistant(app,{
    requireAdmin:auth,getDb:()=>db,env:settings,makeProvider:()=>async chosen=>{callCount++;return answer(chosen);},now:clock
  });
  assert.equal(registration[0],route);assert.equal(registration[1],auth);
  async function call(body=action,authorized=true){
    const req={body,authorized};
    const res={code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(c){this.code=c;return this;},json(body){this.body=body;return this;}};
    await registration[1](req,res,()=>registration[2](req,res));
    return res;
  }
  return {call,getCalls:()=>callCount,getDbCalls:()=>dbCalls};
}
function providerResponse(answer){
  return {ok:true,json:async()=>({status:'completed',output:[{
    type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({answer})}]
  }]})};
}
test('accepts only Unit 1 and exact panel enums, rejecting text and extra fields',async()=>{
  assert.deepEqual(normalizeAction(action),action);
  for(const a of [{...action,question:'never send'},{...action,unitId:'cctv-u02'},
    {...action,mode:'exam'},{...action,topic:'system'},{...action,language:'fr'},{...action,topic:['check']},
    {...action,topic:'toString'}]){
    const h=harness();assert.equal((await h.call(a)).code,400);
    assert.equal(h.getDbCalls(),0);assert.equal(h.getCalls(),0);
  }
});
test('admin authentication, named staging and every opt-in prevent provider use otherwise',async()=>{
  const denied=harness();assert.equal((await denied.call(action,false)).code,401);
  assert.equal(denied.getDbCalls(),0);assert.equal(denied.getCalls(),0);
  for(const input of [
    {settings:{...env,SI_DEPLOYMENT_ENV:'production'}},{databaseName:'wrong_staging'},
    {settings:{...env,SI_CCTV_STAGE_QA:'false'}},{course:{...p.COURSE,status:'active'}},
    {settings:{...env,SI_CCTV_UNIT1_ASSISTANT:''}},{settings:{...env,SI_CCTV_ASSISTANT_PROVIDER:'unexpected'}},
    {settings:{...env,SI_CCTV_ASSISTANT_OPENAI_ENABLED:''}},{settings:{...env,SI_CCTV_ASSISTANT_OPENAI_API_KEY:''}},
    {settings:{...env,SI_CCTV_ASSISTANT_OPENAI_MODEL:''}}
  ]){
    const h=harness(input);assert.equal((await h.call()).code,404);assert.equal(h.getCalls(),0);
  }
});
test('transport mock sees a fixed OpenAI URL, only allowlisted built-in context, and safe request caps',async()=>{
  let count=0;
  const call=openAiProvider({key:'fixture-only',model:'fixture-model'},async(url,options)=>{
    count++;
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.Authorization,'Bearer fixture-only');
    const request=JSON.parse(options.body);
    assert.deepEqual(Object.keys(request).sort(),['input','instructions','max_output_tokens','model','store','text','tools']);
    assert.equal(request.store,false);assert.deepEqual(request.tools,[]);assert.equal(request.text.format.type,'json_schema');
    assert.ok(request.max_output_tokens<=420);assert.match(request.input,/Modern Standard Arabic/);assert.match(request.input,/designated supervisor/);
    assert.doesNotMatch(options.body,/fixture-only|example\.test|contentVersion|traineeId/);
    return providerResponse('توجيه تجريبي فقط.');
  });
  const a={unitId:'cctv-u01',language:'ar',mode:'example',topic:'confirm'};
  assert.equal(await call(a),'توجيه تجريبي فقط.');
  await assert.rejects(call({...a,learnerId:'must not be sent'}));
  assert.equal(count,1);
});
test('unusable provider output and errors return a generic no-cache response without exception leakage',async()=>{
  for(const answer of [
    async()=>'<img src="x">',async()=>'https://example.test/file',async()=>'x'.repeat(851),
    async()=>{throw new Error('private-provider-error');}
  ]){
    const h=harness({answer});const r=await h.call();assert.equal(r.code,502);
    assert.doesNotMatch(JSON.stringify(r.body),/private-provider-error|example\.test|<img/);
    assert.equal(r.headers['Cache-Control'],'no-store');assert.equal(h.getCalls(),1);
  }
  const refusal=openAiProvider({key:'fixture',model:'fixture'},async()=>({
    ok:true,json:async()=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:'fixture'}]}]})
  }));
  await assert.rejects(refusal(action));
});
test('assistant responds only to fixed action metadata; six calls per process per minute, no retry',async()=>{
  let time=0;
  const h=harness({clock:()=>time,answer:async within=>{
    assert.deepEqual(within,action);return 'Synthetic guidance.';
  }});
  const first=await h.call();
  assert.deepEqual(first.body,{...action,answer:'Synthetic guidance.'});
  assert.equal(first.headers['Cache-Control'],'no-store');
  for(let i=0;i<5;i++)assert.equal((await h.call()).code,200);
  assert.equal((await h.call()).code,429);assert.equal(h.getCalls(),6);
  time=60_000;assert.equal((await h.call()).code,200);
});
test('admits no second concurrent provider call',async()=>{
  let start,release;const started=new Promise(r=>{start=r;});
  const h=harness({answer:async()=>{start();return new Promise(r=>{release=r;});}});
  const first=h.call();await started;
  assert.equal((await h.call()).code,429);release('Synthetic guidance.');
  assert.equal((await first).code,200);assert.equal(h.getCalls(),1);
});
