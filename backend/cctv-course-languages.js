'use strict';

// Small, deterministic bridges, not a translator or a claim of full dialect coverage.
const SUPPORTED=new Set(['ar','en','fr','es','de']);
const TOPICS=['shift handover','live view','objective observation','playback and timestamps','incident reporting','alarm escalation','emergency coordination','privacy and digital evidence','faults and continuity','integrated shift'];
const BRIDGES={
  fr:[
    /\b(releve|passation|prise de poste|limites de responsabilite)\b/, /\b(vue en direct|affichage en direct|ecrans de controle)\b/,
    /\b(observation|surveillance des ecrans)\b/, /\b(lecture|relecture|horodatage)\b/, /\b(incident|rapport|compte rendu)\b/,
    /\b(alarme|escalade|signalement)\b/, /\b(urgence|evacuation)\b/, /\b(confidentialite|vie privee|preuve numerique)\b/,
    /\b(panne|continuite|coupure)\b/, /\b(simulation|exercice integre)\b/
  ],
  es:[
    /\b(relevo|entrega de turno|entrega el turno|cambio de turno|recibir el turno|limites de autoridad)\b/, /\b(vista en vivo|imagen en directo|pantallas de control)\b/,
    /\b(observacion|monitoreo)\b/, /\b(reproduccion|grabacion|marca de tiempo)\b/, /\b(incidente|informe|comunicacion)\b/,
    /\b(alarma|escalamiento|escalada)\b/, /\b(emergencia|evacuacion)\b/, /\b(privacidad|evidencia digital|proteccion de datos)\b/,
    /\b(falla|averia|continuidad)\b/, /\b(simulacion|turno integrado)\b/
  ],
  de:[
    /\b(schichtubergabe|schichtwechsel|zustandigkeit|befugnis)\b/, /\b(livebild|liveansicht|kontrollbildschirm)\b/,
    /\b(beobachtung|objektive beobachtung|uberwachung)\b/, /\b(wiedergabe|zeitstempel|aufzeichnung)\b/, /\b(vorfall|vorfallsbericht|kommunikation)\b/,
    /\b(alarm|eskalation|alarmprufung)\b/, /\b(notfall|evakuierung)\b/, /\b(datenschutz|privatsphare|digitale beweise)\b/,
    /\b(storung|ausfall|kontinuitat)\b/, /\b(simulation|ubungsschicht)\b/
  ]
};
const TRANSLATED_RESTRICTIONS=[
  /\b(corrige d examen|reponses d examen|reponses aux questions|questions d examen|corrige de l examen|images reelles|videos reelles|contourner les cameras|pirater|desactiver les cameras)\b/,
  /\b(respuestas del examen|respuestas de la prueba|preguntas del examen|clave de respuestas|video real|grabaciones reales|evitar las camaras|desactivar las camaras|hackear)\b/,
  /\b(prufungsantworten|prufungsfragen|losungsschlussel|echte aufnahmen|echte videos|kameras umgehen|kameras abschalten|kameras hacken)\b/
];
const LATIN_CUES={
  fr:/\b(quel|quels|comment|pourquoi|expliquez|explique|quelle|quelles|cours|que faire|c est quoi|confidentialite|releve|horodatage)\b/g,
  es:/\b(cual|cuales|como|que|explica|quiero|curso|puedo|para|sobre|relevo|privacidad|grabacion)\b/g,
  de:/\b(was|wie|warum|welche|erklare|bitte|kurs|der|die|beim|datenschutz|schichtubergabe|zeitstempel)\b/g
};
const EN_CUE=/\b(how|what|which|why|when|where|explain|define|course|tell|give|can i|guide|handover|playback|timestamp|timestamps|incident|alarm|privacy|outage|camera|cctv|simulation|emergency|observation|authority|live view|equipment|fault|continuity|retrieval|monitoring|evidence|communications)\b/;
const AR_CUE=/(?:^| )(ايش|ازاي|كيف|كيفاش|شنو|شلون|شو|واش|عافاك|ابي|ابغى|ابغي|وش|بدي|عايز|عاوز|ايه|ممكن|اقدر|اكتب|سجل|ابلغ|شرح|طريقة|وقت|وقتاش|كاميرا|كاميرات|وردية|الوردية|النوبة|الورديه|الصلاحيات|الصلاحية|بلاغ|البلاغ|التصعيد|الخصوصية|الطوارئ|التسجيل|انذار|الانذار|الانذارات|الاختبار|المباشر|مكونات|الملاحظة|المراقبة|الادلة|الدليل|الاعطال|عطل|استمرارية|المحاكاة|الطابع|استرجاع|الطوابع|الاخلاء|الحوادث|الشاشات)(?= |$)/u;
const AR_VARIANTS=[
  [/(?:استلام|تسليم|تبديل|اسلم|استلم|نستلم|نسلم|اسوي|نبدل|ابدل|استلامي)\s+(?:(?:ال)?(?:نوبة|نوبه|وردية|ورديه|شفت|شيفت|مناوبة|مناوبه))/, 'استلام وتسليم الوردية'],
  [/(?:اسجل|اكتب|اثبت|اوثق)\s+(?:ال)?(?:وقت|توقيت)/, 'توثيق الطابع الزمني'],
  [/(?:ارجع|اعيد|اراجع|اشوف)\s+(?:ال)?(?:تسجيل|فيديو)/, 'مراجعة التسجيل'],
  [/(?:ابلغ|ارفع)\s+(?:ال)?(?:بلاغ|حادث|مشرف)/, 'الإبلاغ عن الحوادث'],
  [/(?:خربت|تعطلت|وقفت|وقفات|توقفت)\s+(?:ال)?(?:كاميرا|كامره|كاميرة|صورة)/, 'أعطال وانقطاع الصورة'],
  [/(?:حريق|اخلاء|طوارئ|الطوارئ)/, 'التنسيق أثناء الطوارئ']
];
const NOTES={
  ar:{unknown:'مش قادر أحدد اللغة أو موضوع السؤال بثقة. ممكن تعيد صياغته بالعربي أو الإنجليزي وتذكر موضوع التدريب بالتحديد؟',source:'المقتطفات معروضة بلغتها الأصلية، من غير ترجمة آلية.'},
  en:{unknown:'I could not confidently identify the language or topic. Please rephrase in Arabic or English and name the training topic.',source:'Source excerpts are shown in their original language, without machine translation.'},
  fr:{unknown:'Je ne comprends pas assez bien la langue ou le sujet. Reformulez en arabe ou en anglais en précisant le sujet de formation.',related:'Voici les passages les plus proches dans le brouillon. Ils peuvent ne pas répondre à toute la question.',source:'Les extraits restent dans leur langue originale, sans traduction automatique.',not_found:'Je ne trouve pas de réponse claire dans le brouillon. Précisez le sujet ou demandez à votre formateur.',restricted:'N’envoyez pas de données personnelles, de vraies vidéos ni de questions ou réponses d’examen. Posez une question générale sur le cours.',not_available:'Le brouillon ne confirme ni les inscriptions, ni les certificats, ni les modalités officielles de l’examen.'},
  es:{unknown:'No pude identificar con seguridad el idioma o el tema. Reformule la pregunta en árabe o inglés e indique el tema de la formación.',related:'Estos son los pasajes más cercanos del borrador. Es posible que no respondan toda la pregunta.',source:'Los extractos se muestran en su idioma original, sin traducción automática.',not_found:'No encuentro una respuesta clara en el borrador. Indique un tema más específico o consulte al instructor.',restricted:'No envíe datos personales, grabaciones reales ni preguntas o respuestas de examen. Pregunte por un concepto general del curso.',not_available:'El borrador no confirma la inscripción, los certificados ni el formato oficial del examen.'},
  de:{unknown:'Sprache oder Thema konnte ich nicht sicher erkennen. Bitte formulieren Sie die Frage auf Arabisch oder Englisch und nennen Sie das Schulungsthema.',related:'Diese Abschnitte kommen Ihrer Frage im Entwurf am nächsten. Sie beantworten sie möglicherweise nicht vollständig.',source:'Die Auszüge werden in ihrer Originalsprache angezeigt, ohne Maschinenübersetzung.',not_found:'Im Entwurf finde ich keine klare Antwort. Nennen Sie ein genaueres Thema oder fragen Sie die Schulungsleitung.',restricted:'Senden Sie keine personenbezogenen Daten, echten Aufnahmen oder Prüfungsfragen und -antworten. Fragen Sie nach einem allgemeinen Schulungsthema.',not_available:'Der Entwurf bestätigt keine Anmeldung, Zertifizierung oder offiziellen Prüfungsmodalitäten.'}
};
const AR_NONARABIC=/(?:^| )(چگونه|درباره|سوالات|آموزش|ہے|ہیں|کیا|کس|پر|کے|میری|کیسے)(?= |$)/u;
const normalizedLatin=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z]+/g,' ').trim();
const normalizedArabic=s=>s.normalize('NFKC').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function cleanLanguage(raw){
  if(raw===undefined||raw==='auto')return 'auto';
  if(typeof raw!=='string'||raw.length>35||!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(raw))throw new Error('Invalid language');
  return new Intl.Locale(raw).language.toLowerCase();
}
function chosenResponse(detected,requested){
  const effective=requested!=='auto'&&SUPPORTED.has(requested)?requested:(SUPPORTED.has(detected)?detected:'en');
  return {responseLanguage:effective,requestedLanguage:requested,languageFallback:requested!=='auto'&&effective!==requested};
}
function responseMeta(detected,requested){
  return {...chosenResponse(detected,requested),detectedLanguage:detected};
}
function routeQuestion(question,requested){
  const a=normalizedArabic(question), l=normalizedLatin(question);
  const refusal=TRANSLATED_RESTRICTIONS.findIndex(rule=>rule.test(l));
  if(refusal>=0){
    const language=['fr','es','de'][refusal];
    return {...responseMeta(language,requested),intent:'restricted'};
  }
  if(/\p{Script=Arabic}/u.test(question)&&!AR_NONARABIC.test(a)&&(AR_CUE.test(a)||AR_VARIANTS.some(([p])=>p.test(a)))){
    const cues=AR_VARIANTS.filter(([rule])=>rule.test(a)).map(([,hint])=>hint);
    return {...responseMeta('ar',requested),intent:'retrieve',queryLanguage:'ar',lookup:question+(cues.length?' '+cues.join(' '):'')};
  }
  if(/^[\p{Script=Latin}\p{N}\p{P}\p{Z}\p{M}\s]+$/u.test(question)){
    const ranked=Object.entries(BRIDGES).map(([language,patterns])=>{
      const topics=patterns.flatMap((pattern,i)=>pattern.test(l)?[TOPICS[i]]:[]);
      const cues=[...l.matchAll(LATIN_CUES[language])].length;
      return {language,topics,score:topics.length+2*cues,cues};
    }).sort((a,b)=>b.score-a.score);
    const one=ranked[0], next=ranked[1];
    const queryWords=l.split(' ');
    if(one.cues>0&&one.score>next.score){
      if(!one.topics.length)return {...responseMeta(one.language,requested),intent:'unsupported'};
      return {...responseMeta(one.language,requested),intent:'retrieve',queryLanguage:'en',lookup:one.topics.join(' and ')};
    }
    if(EN_CUE.test(l))return {...responseMeta('en',requested),intent:'retrieve',queryLanguage:'en',lookup:question};
    if(one.topics.length>0&&one.score>next.score&&queryWords.length<=3)
      return {...responseMeta(one.language,requested),intent:'retrieve',queryLanguage:'en',lookup:one.topics.join(' and ')};
  }
  return {...responseMeta('und',requested),intent:'unsupported'};
}
function languageResult(result,routing,sourceLanguage){
  const language=routing.responseLanguage;
  const meta={language,detectedLanguage:routing.detectedLanguage,requestedLanguage:routing.requestedLanguage,
    languageFallback:routing.languageFallback};
  if(routing.intent==='unsupported')return {...meta,status:'unsupported_language',answer:NOTES[language].unknown,references:[]};
  const mapped=NOTES[language][result.status];
  const same=result.language===language;
  const out={...result,...meta,answer:same?result.answer:mapped||NOTES[language].unknown};
  if(result.references.length){
    out.sourceLanguage=sourceLanguage;
    if(sourceLanguage!==language)out.sourceLanguageNote=NOTES[language].source;
  }
  if(!same&&!mapped&&result.status!=='related'){
    delete out.draftReference;
    out.status='unsupported_language';
    out.references=[];
  }
  return out;
}
module.exports={cleanLanguage,routeQuestion,languageResult};
