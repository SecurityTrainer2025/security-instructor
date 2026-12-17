'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const pilot=require('./cctv-stage-pilot');
const {registerCctvDraftRoutes,normalizeImport,importDraft,readDraft}=require('./cctv-content-drafts');
const path='/api/admin/cctv-content-draft';
const env={SI_DEPLOYMENT_ENV:'staging',SI_CCTV_STAGE_QA:'true',
  SI_TRAFFIC_STAGING_DB_NAME:'si_qa_staging',SI_QA_TEST_EMAIL:'placeholder@example.test'};
const bi=(en='Synthetic example')=>({en,ar:'نموذج تجريبي'});
const number=i=>String(i).padStart(2,'0');
function packet(expectedRevision=0){
  return {courseId:pilot.CCTV_CODE,slug:pilot.CCTV_SLUG,contentVersion:'qa-synthetic-v1',
    status:'internal-review-not-live',source:'Description not retained',registrationEnabled:false,
    containsExamKeys:false,containsSimulator:false,expectedRevision,
    units:Array.from({length:10},(_,i)=>{
      const n=number(i+1);
      return{id:'cctv-u'+n,hours:4,title:bi('Synthetic unit '+n),outcome:bi(),principle:bi(),
        walkthrough:bi(),exercises:Array.from({length:3},(_,j)=>({
          id:'P'+n+'-'+(j+1),title:bi(),case:bi(),steps:[bi(),bi(),bi()],deliverable:bi()
        }))};
    })};
}
function fakeDb({name=env.SI_TRAFFIC_STAGING_DB_NAME,course=pilot.COURSE}={}){
  const records=new Map(),touched=[];
  const db={databaseName:name,collection(collection){
    touched.push(collection);
    if(collection==='trainingcourses')return {findOne:async query=>{
      assert.deepEqual(query,{code:pilot.CCTV_CODE,slug:pilot.CCTV_SLUG});return course;
    }};
    assert.equal(collection,'cctvcoursedraftrevisions');
    return{
      find(query){assert.deepEqual(query,{courseId:pilot.CCTV_CODE});return {
        sort(sort){assert.deepEqual(sort,{revision:-1});return this;},
        limit(n){assert.equal(n,1);return this;},
        async next(){return [...records.values()].sort((a,b)=>b.revision-a.revision)[0]||null;}
      };},
      findOne:async query=>records.get(query._id)||null,
      async insertOne(row){
        if(records.has(row._id))throw Object.assign(new Error('duplicate'),{code:11000});
        records.set(row._id,structuredClone(row));
      }
    };
  }};
  return {db,records,touched};
}
function endpointHarness(database,settings=env){
  const routes={};
  const app={get:(p,...handlers)=>routes['GET '+p]=handlers,post:(p,...handlers)=>routes['POST '+p]=handlers};
  let guarded=0;
  const requireAdmin=(req,res,next)=>{guarded++;return req.allowed?next():res.status(401).json({message:'auth'});};
  registerCctvDraftRoutes(app,{requireAdmin,getDb:()=>database,env:settings});
  async function call(method,target,{allowed=true,body,revision}={}){
    const req={allowed,body,params:revision===undefined?{}:{revision}};
    const res={code:200,headers:{},status(code){this.code=code;return this;},set(k,v){this.headers[k]=v;return this;},json(body){this.body=body;return this;}};
    const [auth,handler]=routes[method+' '+target];
    assert.equal(auth,requireAdmin);
    await auth(req,res,()=>handler(req,res));
    return res;
  }
  return {call,countAuth:()=>guarded,routes};
}
test('normalizes the 40-hour, 10-unit, 30-exercise bilingual packet without retaining source',()=>{
  const p=packet();p.units[0].principle.en='  One line\r\nAnother.  ';
  const result=normalizeImport(p);
  assert.equal(result.units.length,10);
  assert.equal(result.units.reduce((sum,u)=>sum+u.hours,0),40);
  assert.equal(result.units.flatMap(u=>u.exercises).length,30);
  assert.equal(result.units[0].principle.en,'One line\nAnother.');
  assert.equal(result.source,undefined);
});
test('rejects release flags, incorrect identifiers, external links, media, and unexpected answers',()=>{
  const mutations=[
    p=>p.registrationEnabled=true,p=>p.containsSimulator=true,p=>p.containsExamKeys=true,p=>p.units.pop(),
    p=>p.slug='different',p=>p.units[0].hours=3,p=>p.units[0].id=p.units[1].id,
    p=>p.units[0].exercises[0].steps.pop(),p=>p.units[0].exercises[0].id='P01-2',
    p=>p.units[0].exercises[0].answerKey='not allowed',p=>p.units[0].walkthrough.en='<img src="x">',
    p=>p.units[0].walkthrough.en='https://example.test/media',p=>p.units[0].outcome.ar=' ',
    p=>p.expectedRevision=1.25,p=>p.contentVersion='../../path'
  ];
  for(const mutate of mutations){const p=packet();mutate(p);assert.throws(()=>normalizeImport(p));}
  const over=packet();for(const unit of over.units){unit.walkthrough.en='x'.repeat(9000);unit.walkthrough.ar='ز'.repeat(9000);}
  assert.throws(()=>normalizeImport(over),e=>e.status===413);
});
test('supports import plus immutable latest and historical readback, with stale writes rejected',async()=>{
  const {db,records}=fakeDb();
  const first=await importDraft(db,packet());
  assert.equal(first.public,false);assert.equal(first.revision,1);assert.equal(first.units,undefined);
  const again=packet(1);again.units[0].title=bi('Second synthetic version');
  const second=await importDraft(db,again);assert.equal(second.revision,2);
  assert.equal((await readDraft(db)).units[0].title.en,'Second synthetic version');
  assert.equal((await readDraft(db,'1')).units[0].title.en,'Synthetic unit 01');
  await assert.rejects(importDraft(db,packet(1)),e=>e.status===409);
  await assert.rejects(readDraft(db,'02'),e=>e.status===400);
  await assert.rejects(readDraft(db,'3'),e=>e.status===404);
  assert.equal(records.size,2);
});
test('concurrent imports cannot overwrite or duplicate the same revision',async()=>{
  const {db,records}=fakeDb();
  const results=await Promise.allSettled([importDraft(db,packet()),importDraft(db,packet())]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  assert.equal(records.size,1);
});
test('GET and POST require admin before database access and refuse non-isolated or disabled staging',async()=>{
  const good=fakeDb(), h=endpointHarness(good.db);
  assert.deepEqual(Object.keys(h.routes).sort(),['GET '+path,'GET '+path+'/:revision','POST '+path]);
  for(const [method,url] of [['GET',path],['GET',path+'/:revision'],['POST',path]]){
    assert.equal((await h.call(method,url,{allowed:false,body:packet(),revision:'1'})).code,401);
  }
  assert.equal(h.countAuth(),3);assert.deepEqual(good.touched,[]);
  for(const [state,cfg] of [
    [fakeDb(),{...env,SI_DEPLOYMENT_ENV:'production'}],
    [fakeDb(),{...env,SI_CCTV_STAGE_QA:'false'}],
    [fakeDb({name:'wrong_staging'}),env],
    [fakeDb({course:{...pilot.COURSE,status:'active'}}),env]
  ]){
    const blocked=endpointHarness(state.db,cfg);
    assert.equal((await blocked.call('POST',path,{body:packet()})).code,404);
    assert.equal((await blocked.call('GET',path)).code,404);
    assert.equal(state.records.size,0);assert.ok(!state.touched.includes('cctvcoursedraftrevisions'));
  }
});
test('authenticated stage route can import and read back synthetic content without caching',async()=>{
  const good=fakeDb(), h=endpointHarness(good.db);
  const post=await h.call('POST',path,{body:packet()});assert.equal(post.code,201);
  const get=await h.call('GET',path+'/:revision',{revision:'1'});
  assert.equal(get.code,200);assert.equal(get.headers['Cache-Control'],'no-store');assert.equal(get.body.revision,1);
  assert.equal(get.body.units[9].exercises[2].id,'P10-3');assert.equal(get.body.source,undefined);
});
