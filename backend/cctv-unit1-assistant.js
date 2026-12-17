'use strict';

const {loadQaCourse}=require('./cctv-stage-pilot');
const ROUTE='/api/admin/cctv-unit1-assistant';
const UNIT_ID='cctv-u01';
const OPENAI_ENDPOINT='https://api.openai.com/v1/responses';
const MINUTE=60_000;
const REQUEST_TIMEOUT=8_000;
const MAX_ANSWER=850;
const MAX_OUTPUT_TOKENS=420;

const LANGUAGES=Object.freeze({en:'plain English',ar:'clear Modern Standard Arabic'});
const MODES=Object.freeze({
  explain:'Explain the approved principle in simple words.',
  example:'Illustrate the approved principle with one ordinary fictional workplace example. No site names, sensitive details or practical test questions.',
  recap:'Summarize the approved principle in two or three short plain sentences.'
});
// Deliberately generic policy summaries. Never use the private imported draft, participant details,
// client text, course assessment material, performance history or conversation history as context.
const TOPICS=Object.freeze({
  'shift-handover':'At shift change, review agreed handover items with the incoming or outgoing operator. Confirm open items, timing and the person responsible for follow-up. If information is missing, clarify it with the designated supervisor.',
  'authority-limits':'Follow the role and procedures approved by the site. When a decision is outside the operator’s authority, contact the designated supervisor rather than making an unsupported decision.',
  'logging-and-escalation':'Distinguish what you directly observed from what was reported or inferred. Record the time and objective facts, and pass unresolved matters to the designated supervisor through approved channels.'
});
const INSTRUCTIONS=[
  'You are a narrow lesson helper for Unit 1: shift handover and role boundaries.',
  'Use only the supplied policy summary. Do not add operational procedures, security weaknesses, surveillance locations, evasion, equipment configurations, authority claims or legal advice.',
  'Do not write exam questions, answer keys, scoring, or anything that resembles an official assessment.',
  'Return one plain-text paragraph in the requested language, at most 850 characters. No links, HTML, Markdown formatting, external sources or follow-up questions.'
].join(' ');
const FORMAT={type:'json_schema',name:'unit1_assistance',strict:true,schema:{
  type:'object',properties:{answer:{type:'string'}},required:['answer'],additionalProperties:false
}};
class InputError extends Error{}
class ProviderError extends Error{}
function normalizeAction(body){
  if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).length!==4||Object.keys(body).some(k=>!['unitId','language','mode','topic'].includes(k))||
    body.unitId!==UNIT_ID||typeof body.language!=='string'||!Object.hasOwn(LANGUAGES,body.language)||
    typeof body.mode!=='string'||!Object.hasOwn(MODES,body.mode)||
    typeof body.topic!=='string'||!Object.hasOwn(TOPICS,body.topic))throw new InputError();
  return {unitId:UNIT_ID,language:body.language,mode:body.mode,topic:body.topic};
}
function outputAnswer(value){
  if(typeof value!=='string')throw new ProviderError();
  const answer=value.trim().normalize('NFC');
  if(!answer||answer.length>MAX_ANSWER||/[<>\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(answer)||
    /\b(?:https?|file):\/\/|\bwww\.|\bdata:\w|\[[^\]]+\]\(|```/i.test(answer))
    throw new ProviderError();
  return answer;
}
function parseOpenAiResponse(payload){
  if(payload?.status!=='completed'||!Array.isArray(payload.output))throw new ProviderError();
  const messages=payload.output.filter(x=>x?.type==='message'&&x.role==='assistant');
  if(messages.length!==1||!Array.isArray(messages[0].content)||messages[0].content.length!==1||
    messages[0].content[0]?.type!=='output_text')throw new ProviderError();
  let content;
  try{content=JSON.parse(messages[0].content[0].text);}catch{throw new ProviderError();}
  if(!content||typeof content!=='object'||Array.isArray(content)||
    Object.keys(content).length!==1||!Object.hasOwn(content,'answer'))throw new ProviderError();
  return outputAnswer(content.answer);
}
function optionalProviderConfig(env){
  const key=String(env.SI_CCTV_ASSISTANT_OPENAI_API_KEY||'').trim();
  const model=String(env.SI_CCTV_ASSISTANT_OPENAI_MODEL||'').trim();
  if(env.SI_CCTV_UNIT1_ASSISTANT!=='true'||env.SI_CCTV_ASSISTANT_PROVIDER!=='openai'||
    env.SI_CCTV_ASSISTANT_OPENAI_ENABLED!=='true'||!key||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(model))return null;
  return {key,model};
}
function openAiProvider(config,fetchImpl=globalThis.fetch){
  return async action=>{
    const chosen=normalizeAction(action);
    // No request-body forwarding: build the entire provider payload from allowlisted server constants.
    const input=['Language: '+LANGUAGES[chosen.language],
      'Task: '+MODES[chosen.mode],'Approved context: '+TOPICS[chosen.topic]].join('\n');
    const r=await fetchImpl(OPENAI_ENDPOINT,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(REQUEST_TIMEOUT),
      headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},
      body:JSON.stringify({model:config.model,instructions:INSTRUCTIONS,input,
        store:false,tools:[],max_output_tokens:MAX_OUTPUT_TOKENS,text:{format:FORMAT}})
    });
    if(!r?.ok)throw new ProviderError();
    return parseOpenAiResponse(await r.json());
  };
}
function registerCctvUnit1Assistant(app,{
  requireAdmin,getDb,env=process.env,makeProvider=openAiProvider,now=Date.now
}){
  let running=false,started=[];
  app.post(ROUTE,requireAdmin,async(req,res)=>{
    res.set('Cache-Control','no-store');
    let action;
    try{action=normalizeAction(req.body);}
    catch{return res.status(400).json({message:'Choose an allowed Unit 1 action. Free text is not supported.'});}
    const configured=optionalProviderConfig(env);
    if(!configured)return res.status(404).json({message:'Unit 1 staging assistant is not enabled'});
    try{
      if(!await loadQaCourse(getDb(),env))return res.status(404).json({message:'Unit 1 staging assistant is not enabled'});
    }catch{return res.status(503).json({message:'Unit 1 staging assistant is unavailable'});}
    const time=now();
    started=started.filter(t=>time-t<MINUTE);
    if(running||started.length>=6)return res.status(429).json({message:'Unit 1 staging assistant is busy; try again later'});
    // Bound calls per service process; no queued requests and no automatic retries.
    running=true;
    started.push(time);
    try{
      const answer=outputAnswer(await makeProvider(configured)(action));
      return res.json({unitId:UNIT_ID,language:action.language,mode:action.mode,topic:action.topic,answer});
    }catch{
      // Do not log body, user identity, generated text, provider payload or exception.
      return res.status(502).json({message:'Unit 1 staging assistant did not return a usable response'});
    }finally{running=false;}
  });
}
module.exports={registerCctvUnit1Assistant,normalizeAction,openAiProvider};
