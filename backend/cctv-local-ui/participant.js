'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const A='/api/cctv-qa/learner';
 let token='',busy=false,attempt=null;
 const language=()=>$('language').value==='en'?'en':'ar';
 function el(p,tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;p.append(n);return n;}
 const messages={
  ar:{doing:'لحظة…',denied:'الكود غير صالح أو انتهت صلاحيته.',failure:'تعذّر إتمام الخطوة. راجع تقدّمك ثم جرّب مرة أخرى.',
   unit:'ابدأ اختبار الدرس',final:'ابدأ الاختبار النهائي',practical:'الخطوة التالية: التقييم العملي مع المشرف.',feedback:'أكمل الاستبيان التجريبي',
   refresh:'تحديث التقدّم',done:'اكتملت خطوات التقييم. إصدار الشهادة التجريبية من صلاحيات المشرف.',submit:'إرسال',label:'بند تجريبي',pass:'ناجح',retry:'أعد المحاولة',
   progress:n=>n+' / 13 خطوة مكتملة'},
  en:{doing:'One moment…',denied:'The access code is invalid or has expired.',failure:'This step could not be completed. Refresh your progress and try again.',
   unit:'Start lesson check',final:'Start final assessment',practical:'Next: your assessor records the practical evaluation.',feedback:'Complete the trial feedback',
   refresh:'Refresh progress',done:'All assessments are complete. Only the assessor can issue the test certificate.',submit:'Submit',label:'Trial prompt',pass:'Passed',retry:'Try again',
   progress:n=>n+' / 13 steps complete'}
 };
 const msg=()=>messages[language()];
 function notice(s){$('notice').textContent=s;}
 async function api(path,body){
   const r=await fetch(A+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,
       ...(body===undefined?{}:{'Content-Type':'application/json'})},cache:'no-store',redirect:'error',
       ...(body===undefined?{}:{body:JSON.stringify(body)})});
   if(r.status===401){leave();throw Error(msg().denied);}
   if(!r.ok)throw Error(msg().failure);
   return r.json();
 }
 async function run(fn){
   if(busy)return;
   busy=true;notice(msg().doing);
   const buttons=Array.from(document.querySelectorAll('button:not(:disabled)'));buttons.forEach(b=>b.disabled=true);
   try{notice(await fn()||'');}
   catch(e){notice(e.message||msg().failure);}
   finally{buttons.forEach(b=>b.disabled=false);busy=false;}
 }
 function activate(yes){$('signin').hidden=yes;$('workspace').hidden=!yes;$('logout').hidden=!yes;}
 function resetQuiz(){attempt=null;$('quiz').replaceChildren();$('quiz').hidden=true;}
 function leave(){token='';$('access').value='';resetQuiz();for(const id of ['progress','lesson','actions','coach'])$(id).replaceChildren();$('coach').hidden=true;activate(false);}
 function button(text,fn){const b=el($('actions'),'button',text);b.type='button';b.addEventListener('click',()=>void run(fn));}
 $('logout').addEventListener('click',()=>{if(!busy){leave();notice('');}});
 $('login').addEventListener('submit',e=>{e.preventDefault();void run(async()=>{
   const value=$('access').value.trim();$('access').value='';
   if(!/^CCTVQA\.[A-Za-z0-9_-]{43}$/.test(value))throw Error(msg().denied);
   token=value;try{await refresh();activate(true);}catch(e){leave();throw e;}
 });});
 $('language').addEventListener('change',()=>{if(token&&!attempt)void run(refresh);});
 async function refresh(){
   const d=await api('/progress'),l=language(),m=msg();
   resetQuiz();$('lesson').replaceChildren();$('actions').replaceChildren();$('coach').replaceChildren();$('coach').hidden=true;
   $('workspace').lang=l;$('workspace').dir=l==='ar'?'rtl':'ltr';
   $('progress').textContent=m.progress(d.completedSteps.length);
   if(d.eligible){el($('actions'),'p',m.done);return;}
   const step=d.nextStep;
   if(!step)return;
   if(step.component==='lesson'){
     const {unit}=await api('/lessons/'+encodeURIComponent(step.unitId)), article=$('lesson');
     el(article,'h3',unit.title[l]);for(const k of ['outcome','principle','walkthrough'])el(article,'p',unit[k][l]);
     for(const x of unit.exercises){const section=el(article,'details');el(section,'summary',x.title[l]);el(section,'p',x.case[l]);
       const list=el(section,'ol');for(const line of x.steps)el(list,'li',line[l]);el(section,'p',x.deliverable[l]);}
     showCoach(unit.id,l);
     button(m.unit,()=>begin({kind:'lesson',unit:Number(step.unitId.slice(-2)),language:l}));
   }else if(step.component==='final')button(m.final,()=>begin({kind:'final',language:l}));
   else if(step.component==='practical'){el($('actions'),'p',m.practical);button(m.refresh,refresh);}
   else if(step.component==='feedback')button(m.feedback,survey);
 }
 function showCoach(unitId,l){
   const host=$('coach'),isAr=l==='ar';host.hidden=false;
   const box=el(host,'section');el(box,'h3',isAr?'اسأل SI':'Ask SI');
   el(box,'p',isAr?'الشرح من الدرس المفتوح فقط، وليس من بنك الأسئلة. لا تكتب بيانات شخصية.':
     'Answers use the open lesson only, not the assessment bank. Do not enter personal details.');
   const form=el(box,'form'),label=el(form,'label',isAr?'سؤالك عن الدرس':'Your question about the lesson');
   const field=el(label,'input');field.type='text';field.maxLength=360;field.minLength=2;field.required=true;
   field.placeholder=isAr?'مثال: اعملي ملخص للدرس':'Example: Summarize this lesson';
   field.autocomplete='off';
   el(form,'button',isAr?'اشرح لي':'Explain');
   const out=el(box,'div');out.setAttribute('aria-live','polite');
   form.addEventListener('submit',e=>{e.preventDefault();void run(async()=>{
     out.replaceChildren();const r=await api('/lessons/'+encodeURIComponent(unitId)+'/ask',{question:field.value,language:l});
     el(out,'p',r.answer);
     for(const ref of (r.references||[])){
       const cite=el(out,'blockquote');el(cite,'b',[ref.title,ref.section].filter(Boolean).join(' · '));
       el(cite,'p',ref.excerpt);
     }
   });});
 }
 async function begin(selection){
   const a=await api('/attempts',selection);attempt=a;$('coach').hidden=true;
   const f=$('quiz');f.replaceChildren();f.hidden=false;
   for(const [i,q] of a.questions.entries()){
     const field=el(f,'fieldset');el(field,'legend',(i+1)+'. '+q.prompt);
     for(const c of q.choices){
       const label=el(field,'label'),input=el(label,'input');
       input.type='radio';input.name=q.id;input.value=c.id;input.required=true;label.append(document.createTextNode(' '+c.text));
     }
   }
   el(f,'button',msg().submit);
   f.onsubmit=e=>{e.preventDefault();void run(async()=>{
     const fd=new FormData(f), answers=a.questions.map(q=>({questionId:q.id,choiceId:fd.get(q.id)}));
     const result=await api('/attempts/'+encodeURIComponent(a.attemptId)+'/grade',{answers});
     await refresh();return result.correct+'/'+result.total+' · '+(result.passed?msg().pass:msg().retry);
   });};
 }
 function survey(){
   const f=$('quiz');resetQuiz();f.hidden=false;
   const fields=Array.from({length:10},(_,i)=>{
     const label=el(f,'label',msg().label+' '+(i+1)+' '),s=el(label,'select');s.required=true;
     el(s,'option','…').value='';for(let j=1;j<=5;j++)el(s,'option',String(j)).value=String(j);
     return s;
   });
   el(f,'button',msg().submit);
   f.onsubmit=e=>{e.preventDefault();void run(async()=>{await api('/feedback',{ratings:fields.map(f=>Number(f.value))});await refresh();});};
 }
})();
