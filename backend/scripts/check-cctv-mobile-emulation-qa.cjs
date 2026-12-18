'use strict';
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs');
const origin=process.env.SI_QA_LOCAL_ORIGIN;
if(!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(origin||''))throw new Error('Use an explicit loopback origin and disposable DB.');
const input=name=>{if(!process.env[name])throw new Error(name+' is required');return process.env[name];};
const draft=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_CONTENT_FILE')));
const bank=JSON.parse(fs.readFileSync(input('SI_QA_LOCAL_BANK_FILE')));
(async()=>{
 const pkg=await import('@sparticuz/chromium');
 const bundled=pkg.default;
 const local=await bundled.executablePath();
 const browser=await chromium.launch({executablePath:local,args:bundled.args,headless:true});
 try{
  const credentials={email:input('SI_QA_LOCAL_ADMIN_EMAIL'),password:input('SI_QA_LOCAL_ADMIN_PASSWORD')};
  const j=async (path,body,token,method=body===undefined?'GET':'POST')=>{
    const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    assert.equal(r.ok,true,path);return r.json();
  };
  const {token}=await j('/api/admin/login',credentials);
  await j('/api/admin/cctv-content-draft',{...draft,expectedRevision:0},token);
  const {enrollmentId}=await j('/api/admin/cctv-qa-learner-registration',{},token);
  await j('/api/admin/enrollments/'+enrollmentId+'/status',{status:'active'},token,'PATCH');
  const s=await j('/api/admin/cctv-qa-learner-sessions/'+enrollmentId,{},token);
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.name));page.on('request',r=>{if(!r.url().startsWith(origin))remote.push(new URL(r.url()).origin);});
  const home=await page.goto(origin+'/cctv-qa/participant.html');
  assert.equal(home.status(),200);
  await page.locator('#access').fill(s.token);
  await page.getByRole('button',{name:'دخول',exact:true}).tap();
  await page.locator('#coach input').fill('اعملي ملخص للدرس');
  await page.locator('#coach button').tap();
  await page.locator('#coach blockquote').waitFor();
  assert.match(await page.locator('#coach blockquote').innerText(),new RegExp(draft.units[0].title.ar));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  const started=page.waitForResponse(r=>r.status()===201&&r.url().endsWith('/learner/attempts'));
  await page.getByRole('button',{name:'ابدأ اختبار الدرس'}).tap();
  const q=await(await started).json();
  await page.locator('#assessment, #quiz').waitFor();
  assert.equal(await page.locator('#coach').isVisible(),false);
  for(const x of q.questions){
   const m=bank.items.find(i=>i.kind==='lesson'&&i.unit===1&&i.prompt.ar===x.prompt);
   const choice=x.choices.find(c=>c.text===m.choices.find(o=>o.id===m.answer).text.ar);
   await page.locator(`input[value="${choice.id}"]`).check();
  }
  await page.locator('#quiz button').tap();
  await page.waitForFunction(()=>document.getElementById('progress').textContent.startsWith('1 /'));
  assert.match(await page.locator('#lesson h3').innerText(),new RegExp(draft.units[1].title.ar));
  await page.setViewportSize({width:360,height:800});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  await page.locator('#language').selectOption('en');
  await page.getByRole('heading',{name:draft.units[1].title.en,exact:true}).waitFor();
  assert.equal(await page.locator('#workspace').getAttribute('dir'),'ltr');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('PASS real Chromium mobile emulation (390px/360px): touch, Arabic/English directions, no horizontal scroll, scoped Ask SI, quiz hide/show, progression, no third-party requests.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
