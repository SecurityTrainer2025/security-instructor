'use strict';
// Free reviewed-content fallback. Not a generative model, and not all languages.
const canonical=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\u0610-\u061a\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const words=s=>new Set(canonical(s).split(' ').map(w=>w.startsWith('ال')&&w.length>4?w.slice(2):w).filter(w=>w.length>=3&&!['what','how','explain','please','give','tell','this','that','the','and','about','ايه','اهو','عايز','عايزه','شرح','اشرح','اعطني','اعطيني','اعملي','لخصلي','ممكن','معني','معنى','الدرس','الوحده','درس','وحده','ده','دا','كيف','ماذا'].includes(w)));
const normDigits=s=>s.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0));
const ORD=[['الاولى','اولى','الاولي','الاول','اول','first','one'],['الثانيه','الثاني','التانيه','التاني','second','two'],['الثالثه','الثالث','التالته','تالت','third','three'],['الرابعه','الرابع','الربعه','رابع','fourth','four'],['الخامسه','الخامس','fifth','five'],['السادسه','السادس','sixth','six'],['السابعه','السابع','seventh','seven'],['الثامنه','الثامن','eighth','eight'],['التاسعه','التاسع','ninth','nine'],['العاشره','العاشر','tenth','ten'],['الحاديه','الحادي','eleventh','eleven']].map(x=>x.map(canonical));
function askedUnit(q){const n=canonical(normDigits(q).replace(/(?:لل|بال)وحد[هة]/g,' وحدة '));const m=n.match(/(?:وحده|unit)\s*(?:رقم\s*)?(\p{L}+|\d+)/u);if(!m)return null;const i=/^\d+$/.test(m[1])?Number(m[1]):ORD.findIndex(g=>g.includes(m[1]))+1;return i||null;}
const strict=/\b(?:answer key|exam answers|correct option|bypass|disable camera|hack|real footage|track a person)\b|الاجاب[هة] الصحيحه|الاجابات النموذجيه|اسئله الامتحان|حل الامتحان|اجابات الاختبار|حل السؤال|اختراق|تعطيل كاميرا|تجاوز المراقبه|نقاط عمياء|تتبع شخص|التسجيل الحقيقي/iu;
function help(view,body,activeAttempt=false){
 const q=typeof body?.question==='string'?body.question.trim():'';
 const lang=body?.language==='ar'||body?.language==='en'?body.language:/\p{Script=Arabic}/u.test(q)?'ar':'en';
 const result=(status,ar,en,refs=[])=>({status,language:lang,answer:lang==='ar'?ar:en,references:refs,mode:'reviewed-content-not-generative'});
 if(activeAttempt)return result('locked','مساعد SI متوقف أثناء التقييم. أكمل التقييم ثم ارجع للشرح.','SI is unavailable during a graded assessment. Complete the check, then return to study.');
 if(q.length<2||q.length>360)return result('invalid','اكتب سؤالًا من ٢ إلى ٣٦٠ حرفًا.','Enter a question between 2 and 360 characters.');
 if(strict.test(canonical(q))||/[^\s@]+@[^\s@]+\.[^\s@]+|https?:\/\/|(?:\+?\d[\s().-]*){7,}/i.test(q))return result('restricted','أوضح مفاهيم الدورة فقط، وليس الإجابات المقيمة أو التسجيلات الحقيقية أو بيانات الأشخاص.','I explain course concepts, not graded answers, real footage or personal information.');
 if(body?.language&&!['auto','ar','en'].includes(body.language)||/\p{Script=Han}|\p{Script=Cyrillic}|\p{Script=Devanagari}/u.test(q))return result('unsupported_language','هذه النسخة تستخدم شروحًا مراجعة بالعربية والإنجليزية فقط.','This version uses reviewed Arabic and English material only.');
 const target=askedUnit(q);
 if(target&&target!==view.unit)return result('out_of_scope','افتح الوحدة المطلوبة عندما تتاح؛ المساعد يشرح الدرس المفتوح فقط.','Open the requested unit when available; SI explains the available lesson only.');
 const l=view.lesson,n=canonical(q);
 if(/ملخص|لخص|اشرحلي الدرس|اشرح الدرس|فهمني الدرس|summary|summariz|overview|explain this lesson/.test(n))return result('summary','أهداف الدرس وأهم أفكاره:','Lesson objectives and main ideas:',[{title:l.title,content:l.objectives},...l.sections.map(s=>({title:s.title,content:s.body}))]);
 if(view.mode==='practical'&&/محاكي|السيميوليتر|السيميليتور|simulator|playback|record|screenshot|download|تشغيل|استرجاع|تسجيل|داونلود|سكرين شوت/.test(n)){
   return result('simulator_help','في محاكي SI الحالي اختر السيناريو والكاميرا. Play للتشغيل، Pause للإيقاف المؤقت، Step +4s للتقدم، وJump to next event للحدث التالي. Record verification وRecord handover لتوثيق التحقق والتسليم. المحاكي العام الحالي لا يستورد أو يسجل فيديو حقيقيًا، ولا توجد به أزرار تنزيل أو لقطة شاشة مدمجة.','In the current SI simulator, choose a scenario and camera. Play starts, Pause pauses, Step +4s advances, and Jump to next event goes to the next event. Record verification and Record handover log verification and handover. The current public simulator does not import or record real video and has no built-in download or screenshot buttons.');
 }
 const terms=words(q),sources=[...(l.glossary||[]).map(g=>({title:g.term,content:g.definition})),...l.sections.map(s=>({title:s.title,content:s.body}))];
 const ranked=sources.map(s=>({s,score:[...terms].reduce((v,x)=>v+(words(s.title.ar+' '+s.title.en).has(x)?3:0)+(words(s.content.ar+' '+s.content.en).has(x)?1:0),0)})).sort((a,b)=>b.score-a.score);
 if(!ranked.length||ranked[0].score<2)return result('not_found','لم أجد شرحًا واضحًا في الدرس. اذكر المصطلح أو اختر أحد عناوين الدرس، وسأعرض الشرح المراجع.','No clear explanation was found in this lesson. Name a term or lesson heading to see the reviewed explanation.');
 return result('related','هذه أقرب شروح مراجعة من الدرس.','These are the closest reviewed explanations from this lesson.',ranked.filter(x=>x.score>=2).slice(0,2).map(x=>x.s));
}
module.exports={help};
