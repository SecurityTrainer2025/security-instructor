'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const state={token:'',enrollment:'',draft:null,attempt:null,busy:false,certificate:''};
  const A='/api/admin', B=A+'/cctv-qa-bank-attempts';
  const labels={lesson:'اختبار الدرس',final:'الاختبار النهائي',practical:'تقييم عملي تجريبي',feedback:'استبيان تجريبي'};
  const lang=()=>$('language').value==='en'?'en':'ar';
  const add=(p,tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;p.append(e);return e;};
  const notice=t=>{$('status').textContent=t;};
  const route=(id)=>encodeURIComponent(id);
  async function api(path,method='GET',body){
    if(!path.startsWith('/api/')||path.startsWith('//'))throw Error('Unknown QA endpoint');
    const headers={Accept:'application/json'};
    if(state.token)headers.Authorization='Bearer '+state.token;
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await fetch(path,{method,headers,cache:'no-store',redirect:'error',credentials:'same-origin',
      ...(body!==undefined?{body:JSON.stringify(body)}:{})});
    if(!res.ok)throw Error('الطلب لم يكتمل ('+res.status+'). راجع الخطوة الحالية أو أعد تسجيل الدخول.');
    return res.json();
  }
  async function action(fn){
    if(state.busy)return;
    state.busy=true;notice('جاري التنفيذ…');
    const buttons=[...document.querySelectorAll('button:not(:disabled)')];
    buttons.forEach(e=>{e.disabled=true;});
    try{notice(await fn()||'');}catch(e){notice(e.message||'تعذّر إتمام الخطوة.');}
    finally{state.busy=false;buttons.forEach(e=>{e.disabled=false;});}
  }
  const button=(p,title,fn)=>{const e=add(p,'button',title);e.type='button';e.addEventListener('click',()=>action(fn));return e;};
  function clearForm(){state.attempt=null;$('assessment').replaceChildren();$('assessment').hidden=true;}
  function signedIn(yes){$('session').hidden=yes;$('workspace').hidden=!yes;$('signout').hidden=!yes;}
  $('login').addEventListener('submit',e=>{
    e.preventDefault();
    void action(async()=>{
      let auth;try{auth=await api(A+'/login','POST',{email:$('email').value,password:$('password').value});}
      finally{$('password').value='';}
      if(typeof auth.token!=='string'||!auth.token)throw Error('لم تبدأ جلسة المشرف.');
      state.token=auth.token;
      try{await api(B+'/readiness');state.draft=await api(A+'/cctv-content-draft');}
      catch(e){state.token='';throw e;}
      signedIn(true);await refresh();
    });
  });
  $('signout').addEventListener('click',()=>{
    if(state.busy)return;clearForm();
    Object.assign(state,{token:'',enrollment:'',draft:null,certificate:''});
    for(const id of ['actions','lesson','certificate','progress'])$(id).replaceChildren();
    signedIn(false);notice('انتهت الجلسة المحلية.');
  });
  function lesson(unit){
    if(!unit)return;
    const host=$('lesson'), c=lang();host.lang=c;host.dir=c==='ar'?'rtl':'ltr';
    add(host,'h3',unit.title?.[c]);
    for(const key of ['outcome','principle','walkthrough'])add(host,'p',unit[key]?.[c]);
  }
  async function refresh(){
    clearForm();$('actions').replaceChildren();$('lesson').replaceChildren();
    if(!state.enrollment){
      $('progress').textContent='ابدأ بسجل افتراضي جديد. لا تُستخدم بيانات شخصية.';
      button($('actions'),'إنشاء متدرب تجريبي',async()=>{
        const r=await api(A+'/cctv-qa-learner-registration','POST',{});
        if(!/^ENR-\d+$/.test(r.enrollmentId))throw Error('معرّف الاختبار غير صالح.');
        state.enrollment=r.enrollmentId;await refresh();
      });
      return;
    }
    const id=route(state.enrollment),player=B+'/enrollments/'+id;
    const p=await api(A+'/cctv-qa-learner-progress/'+id);
    $('progress').textContent=p.completedSteps.length+' من ١٣ خطوة مكتملة';
    if(p.eligible){
      if(!state.certificate)button($('actions'),'إصدار شهادة الاختبار',async()=>{
        const result=await api(A+'/enrollments/'+id+'/complete-certificate','POST',{});
        if(!result.certificateIssued||result.emailStatus!=='qa_suppressed')throw Error('لم تتأكد شهادة الاختبار أو منع البريد.');
        await showCertificate(result.certificateId);await refresh();
        return 'صدرت شهادة محلية تجريبية بدون إرسال بريد.';
      });
      return;
    }
    const step=p.nextStep;
    if(step&&step.component!=='activate'){
      button($('actions'),'إنشاء كود المتدرب',async()=>{
        const session=await api(A+'/cctv-qa-learner-sessions/'+id,'POST',{});
        if(!/^CCTVQA\.[A-Za-z0-9_-]{43}$/.test(session.token))throw Error('لم يتم إنشاء الكود.');
        let panel=$('learnerAccessCode');
        if(!panel){panel=add($('lesson'),'section');panel.id='learnerAccessCode';}
        panel.replaceChildren();
        add(panel,'p','كود مؤقت لواجهة المتدرب التجريبية فقط. لا تشاركه خارج الاختبار.');
        const input=add(panel,'input');input.readOnly=true;input.dir='ltr';input.value=session.token;
        input.setAttribute('aria-label','كود تجربة المتدرب');input.select();
        const a=add(panel,'a','فتح واجهة المتدرب');a.href='/cctv-qa/participant.html';
      });
    }
    if(!step){notice('لا توجد خطوة متاحة.');return;}
    if(step.component==='activate'){
      button($('actions'),'تفعيل المتدرب التجريبي',async()=>{await api(A+'/enrollments/'+id+'/status','PATCH',{status:'active'});await refresh();});
      return;
    }
    if(step.component==='lesson'){
      const u=state.draft?.units?.find(x=>x.id===step.unitId);
      if(!u){notice('محتوى الدرس غير متاح في نسخة الاختبار.');return;}
      lesson(u);
    }
    if(['lesson','final'].includes(step.component))button($('actions'),labels[step.component],async()=>{
      const s={kind:step.component,language:lang()};
      if(step.component==='lesson')s.unit=Number(step.unitId.slice(-2));
      state.attempt=await api(player,'POST',s);renderQuestions(state.attempt);
    });
    if(['practical','feedback'].includes(step.component))button($('actions'),labels[step.component],()=>renderFixture(player,step.component));
  }
  function renderQuestions(a){
    const f=$('assessment');f.replaceChildren();f.hidden=false;f.lang=a.language;
    f.dir=a.language==='en'?'ltr':'rtl';
    a.questions.forEach((q,i)=>{
      const group=add(f,'fieldset');add(group,'legend',(i+1)+'. '+q.prompt);
      q.choices.forEach(c=>{
        const l=add(group,'label');const r=add(l,'input');r.type='radio';r.name=q.id;r.value=c.id;r.required=true;
        l.append(document.createTextNode(' '+c.text));
      });
    });
    add(f,'button',a.language==='en'?'Submit answers':'إرسال الإجابات');
    f.onsubmit=e=>{e.preventDefault();void action(async()=>{
      const fd=new FormData(f);
      const answers=a.questions.map(q=>({questionId:q.id,choiceId:fd.get(q.id)}));
      const g=await api(B+'/'+route(a.attemptId)+'/grade','POST',{answers});await refresh();
      return `النتيجة: ${g.correct}/${g.total}. ${g.passed?'ناجح':'أعد المحاولة.'}`;
    });};
  }
  function renderFixture(player,kind){
    const f=$('assessment');clearForm();f.hidden=false;f.lang='ar';f.dir='rtl';
    const practical=kind==='practical',n=practical?30:10;
    add(f,'p','حقول وهمية لاختبار النظام، وليست التقييم المعتمد للمتدربين.');
    const fields=Array.from({length:n},(_,i)=>{
      const label=add(f,'label',(i+1)+'. '+(practical?'بند اختبار':'تقييم تجريبي')+' ');
      const select=add(label,'select');select.required=true;add(select,'option','اختر').value='';
      for(const v of (practical?[0,1,2]:[1,2,3,4,5]))add(select,'option',String(v)).value=String(v);
      return select;
    });
    add(f,'button','إرسال البيانات التجريبية');
    f.onsubmit=e=>{e.preventDefault();void action(async()=>{
      const values=fields.map(x=>Number(x.value));
      const r=await api(player+'/'+kind,'POST',practical?{rubric:'qa-fixture-30-v1',checks:values}:{ratings:values});
      await refresh();return practical?`العملي: ${r.score}٪، أخطاء حرجة: ${r.criticalFailures}.`:'تم تسجيل الاستبيان.';
    });};
  }
  async function showCertificate(id){
    if(typeof id!=='string'||!/^[A-Z0-9-]{8,100}$/i.test(id))throw Error('رقم الشهادة غير صالح.');
    const v=await api('/api/verify/training-certificate?id='+route(id));
    if(v.valid!==true||v.courseId!=='CRS-CCTV-001')throw Error('لم يتم التحقق من الشهادة.');
    state.certificate=id;
    const p=$('certificate');p.replaceChildren();add(p,'h3','شهادة اختبار تم التحقق منها');
    add(p,'p',id);const img=add(p,'img');img.alt='رمز QR لشهادة الاختبار';img.src='/api/training-certificates/'+route(id)+'/qr';
  }
  $('language').addEventListener('change',()=>{if(state.token&&!state.attempt)void action(refresh);});
})();
