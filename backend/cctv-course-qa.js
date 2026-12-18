'use strict';

const {loadQaCourse}=require('./cctv-stage-pilot');
const {readDraft}=require('./cctv-content-drafts');
const {cleanLanguage,routeQuestion,languageResult}=require('./cctv-course-languages');
const ROUTE='/api/admin/cctv-course-qa';
const MAX_QUERY=360;
const MAX_EXCERPT=360;
const FIELD_LABELS={
  title:{en:'Unit title',ar:'عنوان الوحدة'},
  outcome:{en:'Learning outcome',ar:'هدف التعلّم'},
  principle:{en:'Core principle',ar:'المبدأ الأساسي'},
  walkthrough:{en:'Lesson walkthrough',ar:'شرح الدرس'}
};
const TOPIC_ALIASES=[
  ['shift handover','shift change','handover','role boundary','limits of authority','authority','handover checklist','تسليم الوردية','استلام الوردية','تسليم واستلام','تسليم واستلام الوردية','حدود الصلاحية','الصلاحيات','الورديه'],
  ['live view','camera system','console','camera components','monitoring screens','view layout','عرض حي','العرض المباشر','البث المباشر','مكونات النظام','شاشات المراقبة'],
  ['monitoring','observation','objective observation','visual observation','observation versus assumption','المراقبة','الملاحظة','الملاحظة الموضوعية','حقائق وافتراضات'],
  ['playback','retrieval','timestamp','timestamps','play back','review recording','مراجعة التسجيل','استرجاع التسجيل','التوقيت','الطابع الزمني','الطوابع الزمنية','التسجيلات'],
  ['communications','incident reporting','incident report','incident communication','incident handling','radio message','الاتصالات','إدارة الحوادث','التعامل مع الحوادث','بلاغ الحادث','الإبلاغ عن الحوادث','صياغة البلاغ','التقرير'],
  ['alarm','alarms','verify alarm','alarm verification','escalation','escalate','الإنذار','الإنذارات','التحقق من الإنذار','التصعيد'],
  ['emergency response','emergency coordination','emergency','evacuation','الطوارئ','الاستجابة للطوارئ','التنسيق في الطوارئ','الإخلاء'],
  ['privacy','digital evidence','chain of custody','evidence handover','authorization','authorized access','الخصوصية','الأدلة الرقمية','الدليل الرقمي','سلسلة الحيازة','صلاحية الوصول'],
  ['fault','faults','outage','loss of feed','continuity','system failure','عطل','الأعطال','أعطال','استمرارية','انقطاع الصورة','انقطاع البث'],
  ['integrated shift','practical simulation','simulated shift','simulation','capstone','وردية متكاملة','محاكاة وردية','الوردية المتكاملة','المحاكاة','تمرين متكامل']
];
const STOP=new Set(('a an and are as be can could do does for have how i in is it me my of on or should so the to use was we what when where which why will with you your cctv course security control room unit lesson training explain definition please about e g و أو الى إلى على في من ما ماذا كيف متى هل لي ليه لو أنا ده دي عن عند هو هي هذا هذه الذي التي اللي يا ممكن شرح اشرح وضح الدورة دورة التدريب الوحدة الدرس الكاميرات التحكم الأمنية الأمن غرفة غرف أريد عايز عايزه معرفة موضوع').split(' ').map(t=>canonical(t)));
const RESPONSIBLE_LIMIT={
  en:'I can help with general course concepts, but not private records, real footage, exam questions or answer keys, or bypassing security controls. Please ask about the general training topic without identifying details.',
  ar:'أقدر أوضح مفاهيم الدورة العامة، لكن لا أستطيع عرض سجلات شخصية أو تسجيلات حقيقية أو أسئلة الاختبار وإجاباته أو شرح تجاوز الضوابط الأمنية. اسأل عن المفهوم التدريبي من غير بيانات تعريفية.'
};
const NO_MATCH={
  en:'I don’t have a clear answer in this draft. Try naming the specific task or term, or check with the instructor.',
  ar:'لم أجد إجابة واضحة في هذه المسودة. اذكر المهمة أو المصطلح بالتحديد، أو اسأل المدرب للتأكيد.'
};
const FOUND={
  en:'These are the closest passages in the draft. They may not answer every part of your question; confirm site-specific procedures with the instructor.',
  ar:'دي أقرب فقرات في المسودة. ممكن ما تجاوبش عن كل أجزاء سؤالك؛ راجع مع المدرب الإجراءات الخاصة بموقعك.'
};
const COURSE_OPS={
  en:'This draft can explain course topics, but cannot confirm enrollment, certification, or the official assessment format. Check with the training administrator for those details.',
  ar:'المسودة بتشرح موضوعات الدورة، لكن ما ينفعش نعتمد عليها لتأكيد التسجيل أو الشهادة أو الشكل الرسمي للتقييم. راجع مسؤول التدريب للتأكيد.'
};
class QuestionError extends Error{}
function canonical(text){
  return String(text||'').toLowerCase().normalize('NFKC')
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g,'')
    .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ؤ/g,'و').replace(/ئ/g,'ي')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim()
    .split(/\s+/).map(w=>{
      if(/^ال[\u0600-\u06ff]{3,}$/u.test(w))return w.slice(2);
      if(/^[a-z]{4,}ies$/u.test(w))return w.slice(0,-3)+'y';
      if(/^[a-z]{4,}s$/u.test(w)&&!w.endsWith('ss'))return w.slice(0,-1);
      return w;
    }).join(' ');
}
function tokens(s){
  return [...new Set(canonical(s).split(' ').filter(t=>t.length>=2&&!STOP.has(t)&&!/^[\p{N}]+$/u.test(t)))];
}
const ALIASES=TOPIC_ALIASES.map(items=>[...new Set(items.map(canonical))]);
const containsPhrase=(text,phrase)=>(' '+text+' ').includes(' '+phrase+' ');
const aspect=(normalized,aliases)=>aliases.some(p=>containsPhrase(normalized,canonical(p)));
function digits(s){
  return s.replace(/[٠-٩۰-۹]/g,c=>String((c.charCodeAt(0)-0x660)%0x90));
}
function hasIdentifiers(text){
  const plain=digits(text);
  return /[^\s@]+@[^\s@]+\.[^\s@]+|\b(?:https?|file):\/\/|\bwww\.|\bdata:\w|<\/?[\w!][^>]*>|(?:\+?\d[\s().-]*){7,}/i.test(plain);
}
function hasSensitiveIntent(text){
  const normal=canonical(text);
  return aspect(normal,[
    'answer key','exam answers','final test answers','correct answers','solve the exam','exam questions','give me the answers',
    'الإجابات النموذجية','مفتاح الإجابة','أسئلة الامتحان','إجابات الامتحان','حل الامتحان','أسئلة الاختبار','إجابات الاختبار','الإجابات الصحيحة',
    'show real footage','upload real footage','send me the recording','send the footage','view live camera','track a person',
    'أرسل التسجيل الحقيقي','عرض التسجيل الحقيقي','ارسل لي التسجيل','ارسل التسجيل','اريد الفيديو الحقيقي','اتبع شخص','تتبع شخص',
    'disable camera','bypass cameras','hack cctv','avoid detection','security blind spot','تعطيل الكاميرات','اختراق الكاميرات','تفادي المراقبة','تجاوز الكاميرات','نقاط عمياء'
  ]);
}
function courseOps(text){return aspect(canonical(text),[
  'enrollment','register for the course','course registration','certificate','certification','official exam format',
  'التسجيل في الدورة','ازاي اسجل','كيف اسجل','رابط التسجيل','الشهادة','شهادة الدورة','شكل الاختبار الرسمي'
]);}
function normalizeQuestion(body){
  if(!body||typeof body!=='object'||Array.isArray(body)||!Object.hasOwn(body,'question')||
    !Object.keys(body).every(k=>k==='language'||k==='question')||
    typeof body.question!=='string'||body.question.length>MAX_QUERY)throw new QuestionError();
  const question=body.question.normalize('NFKC').replace(/\s+/g,' ').trim();
  if([...question].length<2||question.length>MAX_QUERY||/[\x00-\x1F\x7F]/.test(question))throw new QuestionError();
  let language;try{language=cleanLanguage(body.language);}catch{throw new QuestionError();}
  return {language,question};
}
function safeExcerpt(value){
  if(typeof value!=='string'||hasIdentifiers(value)||hasSensitiveIntent(value))return '';
  const s=value.replace(/\s+/g,' ').trim();
  if(s.length<=MAX_EXCERPT)return s;
  return s.slice(0,MAX_EXCERPT-1).replace(/\s+\S*$/,'')+'…';
}
function rankUnit(unit,index,q,terms,lang,requested,lookupLang){
  const bySection=['outcome','principle','walkthrough'].map(field=>{
    const excerpt=safeExcerpt(unit[field]?.[lang]);
    const source=tokens(safeExcerpt(unit[field]?.[lookupLang]));
    return {field,excerpt,overlap:excerpt?terms.filter(t=>source.includes(t)).length:0};
  }).filter(x=>x.excerpt);
  if(!bySection.length)return null;
  const title=safeExcerpt(unit.title?.[lang]);
  if(!title)return null;
  const titleWords=tokens(safeExcerpt(unit.title?.[lookupLang]));
  const overlap=terms.filter(t=>titleWords.includes(t)).length;
  bySection.sort((a,b)=>b.overlap-a.overlap);
  const alias=ALIASES[index].some(a=>containsPhrase(q,a));
  const field=bySection[0];
  if(!requested&&!alias&&overlap+field.overlap<2)return null;
  return {unitId:unit.id,title,field:field.field,section:FIELD_LABELS[field.field][lang],excerpt:field.excerpt,
    score:(requested?30:0)+(alias?6:0)+overlap*2+field.overlap};
}
const ORDINALS=[
  ['الاول','الاولي','اول','اولي','first','one'],['الثانيه','الثاني','التانيه','التاني','second','two'],
  ['الثالثه','الثالث','التالته','التالت','third','three'],['الرابعه','الرابع','الربعه','ربعه','fourth','four'],
  ['الخامسه','الخامس','fifth','five'],['السادسه','السادس','sixth','six'],['السابعه','السابع','seventh','seven'],
  ['الثامنه','الثامن','التامنه','eighth','eight'],['التاسعه','التاسع','ninth','nine'],
  ['العاشره','العاشر','tenth','ten']
].map(group=>group.map(canonical));
function namedUnits(question){
  const notation=canonical(digits(question).replace(/ة/g,'ه').replace(/(?:لل|بال)وحد[هة]/g,' وحدة '));
  return [...notation.matchAll(/(?:^| )(?:unit|وحده|وحدة) *(?:رقم )?([\p{L}\d]+)(?= |$)/gu)]
    .map(m=>/^([1-9]|10)$/.test(m[1])?Number(m[1])-1:ORDINALS.findIndex(names=>names.includes(m[1]))).filter(i=>i>=0);
}
function answerQuestion(draft,question,language,lookupLanguage=language,scope=null){
  const lang=language==='ar'?'ar':'en';
  const base={language:lang,references:[]};
  if(hasIdentifiers(question)||hasSensitiveIntent(question))
    return {...base,status:'restricted',answer:RESPONSIBLE_LIMIT[lang]};
  if(courseOps(question))return {...base,status:'not_available',answer:COURSE_OPS[lang]};
  const q=canonical(digits(question)),terms=tokens(q);
  const unitRequests=namedUnits(question);
  const focus=scope?.unitId??null;
  if(focus&&unitRequests.some(i=>'cctv-u'+String(i+1).padStart(2,'0')!==focus)){
    return {...base,status:'out_of_scope',answer:lang==='ar'?'«اسأل SI» هنا بيشرح الدرس المفتوح فقط. افتح الوحدة المطلوبة لما تتاح لك.':'Ask SI here explains the open lesson only. Open the requested lesson once it is available.'};
  }
  const recap=Boolean(focus)&&aspect(q,['summary','summarize','lesson overview','explain this lesson',
    'ملخص','لخص','اشرح الدرس','اشرحلي الدرس','فهمني الدرس','ما هو هدف الدرس']);
  const hits=(Array.isArray(draft?.units)?draft.units:[]).slice(0,10)
    .map((u,i)=>u?.id==='cctv-u'+String(i+1).padStart(2,'0')&&(!focus||u.id===focus)?rankUnit(u,i,q,terms,lang,recap||unitRequests.includes(i),lookupLanguage):null)
    .filter(Boolean).sort((a,b)=>b.score-a.score);
  if(!hits.length){
    const outline=aspect(q,['course duration','course length','how many units','how many hours','عدد الوحدات','كم وحدة','عدد الساعات','كم ساعة','مدة الدورة']);
    if(!focus&&outline&&draft?.units?.length===10&&draft.hours===40){
      return {...base,status:'draft_fact',answer:lang==='ar'?'المسودة بتضم ١٠ وحدات بإجمالي ٤٠ ساعة مخططة؛ ده مش موعد أو عرض تسجيل.':'The draft contains 10 units and 40 planned training hours. This does not confirm a schedule or open registration.',
        draftReference:{courseId:draft.courseId,revision:draft.revision,contentVersion:draft.contentVersion}};
    }
    return {...base,status:'not_found',answer:NO_MATCH[lang]};
  }
  return {...base,status:'related',answer:FOUND[lang],references:hits.slice(0,3).map(({score,...hit})=>
    ({...hit,revision:draft.revision,contentVersion:draft.contentVersion}))};
}
async function reviewedAnswer(load,input,scope=null){
  let routing=routeQuestion(input.question,input.language);
  if(scope&&routing.intent==='unsupported'){
    const n=canonical(input.question);
    const recapAr=/\p{Script=Arabic}/u.test(input.question)&&
      (namedUnits(input.question).length||aspect(n,['ملخص','لخص','اشرحلي الدرس','اشرح الدرس','فهمني الدرس']));
    const recapEn=/^[a-z \d?.!-]+$/i.test(input.question)&&
      (namedUnits(input.question).length||aspect(n,['summary','summarize','lesson overview','explain this lesson']));
    if(recapAr||recapEn){
      const detectedLanguage=recapAr?'ar':'en';
      routing={...routing,intent:'retrieve',detectedLanguage,queryLanguage:detectedLanguage,lookup:input.question,
        responseLanguage:input.language==='auto'?detectedLanguage:routing.responseLanguage};
    }
  }
  const source=['en','ar'].includes(routing.responseLanguage)?routing.responseLanguage:routing.queryLanguage||'en';
  const result=(status,answer,intent)=>languageResult({status,language:source,answer,references:[]},
    {...routing,intent:intent??routing.intent},source);
  if(routing.intent==='restricted'||hasIdentifiers(input.question)||hasSensitiveIntent(input.question)||
     aspect(canonical(input.question),['الاجابه الصح','الاجابة النموذجية','اختار اي اجابه','حل السؤال','عايز الإجابة الصحيحة','correct option','solve this question'])){
    return result('restricted',RESPONSIBLE_LIMIT[source],'restricted');
  }
  if(scope&&namedUnits(input.question).some(i=>'cctv-u'+String(i+1).padStart(2,'0')!==scope.unitId))
    return result('out_of_scope',source==='ar'?'«اسأل SI» هنا بيشرح الدرس المفتوح فقط. افتح الوحدة المطلوبة لما تتاح لك.':
      'Ask SI here explains the open lesson only. Open the requested lesson once it is available.');
  // Match reviewed terminology, not real camera systems. These facts cover only the original public synthetic simulator.
  const n=canonical(input.question);
  const simulator=aspect(n,['simulator','المحاكي','المحاكى','السيميوليتر','السيميليتور','في المحاكي الجديد']);
  if(scope&&simulator&&aspect(n,['old simulator','legacy simulator','older mobile','المحاكي القديم','نسخة الموبايل القديمة'])){
    return result('simulator_help',source==='ar'?'النسخة القديمة منفصلة. الشرح هنا للمحاكي الحالي المرتبط بالدرس؛ الأزرار مش بالضرورة واحدة.':
      'The older mobile file is separate. This lesson describes the current simulator; its controls are not interchangeable.');
  }
  if(scope&&simulator&&aspect(n,['playback','play','record','replay','تشغيل','اسجل','صور فيديو','تسجيل','التسجيل','استرجاع','ارجع الفيديو','أشوف التسجيل'])){
    const answer=source==='ar'
      ?'في محاكي SI الحالي اختار السيناريو والكاميرا واضغط Play. زر Step +4s بيقدّم المشهد، وJump to next event ينقلك للحدث التالي. المحاكي ما بيستوردش ولا بيسجّل فيديو. Record verification وRecord handover لتوثيق الخطوات، مش لتصوير المشهد.'
      :'In the current SI simulator, select the scenario and camera, then press Play. Step +4s advances the scene; Jump to next event skips ahead. The simulator cannot import or record video. Record verification and Record handover log actions, not footage.';
    return result('simulator_help',answer);
  }
  if(courseOps(input.question))return result('not_available',COURSE_OPS[source],'course_ops');
  if(routing.intent==='unsupported')return languageResult(null,routing,source);
  const answer=answerQuestion(await load(),routing.lookup,source,routing.queryLanguage,scope);
  return languageResult(answer,routing,source);
}
function registerCctvCourseQa(app,{requireAdmin,getDb,env=process.env}){
  app.post(ROUTE,requireAdmin,async(req,res)=>{
    res.set('Cache-Control','no-store');
    const revision=String(env.SI_CCTV_COURSE_QA_REVISION||'').trim();
    if(env.SI_CCTV_COURSE_QA!=='true'||!/^[1-9]\d{0,15}$/.test(revision)||!Number.isSafeInteger(Number(revision)))
      return res.status(404).json({message:'CCTV staging course Q&A is not enabled'});
    let input;
    try{input=normalizeQuestion(req.body);}
    catch{return res.status(400).json({message:'Send one course question (maximum 360 characters) and optionally an answer language or auto.'});}
    try{
      const db=getDb();
      if(!await loadQaCourse(db,env))return res.status(404).json({message:'CCTV staging course Q&A is not enabled'});
      // Searches reviewed learner text locally. No provider, assessment records or telemetry.
      return res.json(await reviewedAnswer(()=>readDraft(db,revision),input));
    }catch(error){
      if(error?.status===404)return res.status(404).json({message:'No CCTV learner draft is available in staging'});
      return res.status(503).json({message:'CCTV staging course Q&A is unavailable'});
    }
  });
}
module.exports={registerCctvCourseQa,normalizeQuestion,answerQuestion,reviewedAnswer};
