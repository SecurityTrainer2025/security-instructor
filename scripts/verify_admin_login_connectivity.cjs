const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync('frontend/admin/index.html','utf8');
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) if(m[1].trim())new vm.Script(m[1]);
const code=html.substring(html.indexOf('// A free Render instance'),html.indexOf("$('#logoutBtn').onclick"));
assert(code.includes('loginButton.onclick'));
const tests=[];
function harness(opt={}){
  const elements={};function el(id){return elements[id]??=( {value:'',disabled:false,classes:new Set,attributes:{},classList:{add(c){elements[id].classes.add(c)},remove(c){elements[id].classes.delete(c)}},setAttribute(k,v){this.attributes[k]=v}} )}
  el('#email').value='test@example.invalid';el('#password').value='synthetic-password';el('#retrySessionBtn').classes.add('hidden');
  const storage=new Map(opt.token?[['prod-key',opt.token]]:[]),calls=[],messages=[];let shown=false,nh=0;
  function response(status=200,data={ok:true},bad=false){return {ok:status>=200&&status<300,status,json:async()=>{if(bad)throw new Error('bad JSON');return data}}}
  const ctx={API:'https://security-instructor.onrender.com',tokenKey:'prod-key',token:opt.token||'',$:el,localStorage:{setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},msg:(m,error)=>messages.push({m,error}),showDash:()=>{shown=true},location:{search:''},URLSearchParams,AbortController,setTimeout:(fn,ms)=>setTimeout(fn,ms<=3000?0:ms),clearTimeout,console,fetch:async(url,options)=>{
    const p=new URL(url).pathname;calls.push({p,...options});if(p==='/health'){
      let mode=opt.health?.(++nh)||'ok';if(mode==='abort')throw new TypeError('Failed to fetch');if(mode==='loading')return response(200,{},true);if(mode==='fail')return response(503,{message:'waking'});return response()
    }
    if(p==='/api/admin/login'){if(opt.loginFail)return response(opt.loginFail,{message:'invalid'});if(opt.loginOffline)throw new TypeError('Failed to fetch');return response(200,{token:'test-token',email:'test@example.invalid'})}
    if(p==='/api/admin/me'){if(opt.meFail)return response(opt.meFail,{message:'expired'});return response(200,{email:'test@example.invalid'})}
    throw Error('unexpected path');
  }};
  vm.createContext(ctx);vm.runInContext(code,ctx);return {ctx,elements,calls,messages,storage,shown:()=>shown,login:()=>el('#loginBtn').onclick(),check:()=>vm.runInContext('check()',ctx),retry:()=>el('#retrySessionBtn').onclick()}
}
(async()=>{
 let h=harness({health:i=>i===1?'loading':'ok'});const op=h.login();await h.login();await op;
 assert(h.shown());assert.equal(h.calls.filter(x=>x.p==='/health').length,2);assert.equal(h.calls.filter(x=>x.p==='/api/admin/login').length,1);assert(h.calls.filter(x=>x.p==='/health').every(x=>!x.body&&!x.headers&&x.method==='GET'));assert.equal(h.storage.get('prod-key'),'test-token');assert.equal(h.elements['#password'].value,'');console.log('PASS cold start, duplicate click, credential-free probes');
 h=harness({health:()=> 'fail'});await h.login();assert.equal(h.calls.length,3);assert.equal(h.calls.filter(x=>x.p.includes('login')).length,0);assert.equal(h.elements['#loginBtn'].disabled,false);assert(h.messages.at(-1).m.includes('Admin server unavailable'));console.log('PASS prolonged outage, bounded retry, no credential submission');
 h=harness({loginFail:401});await h.login();assert.equal(h.calls.filter(x=>x.p.includes('login')).length,1);assert(h.messages.at(-1).m.includes('Invalid credentials'));assert(!h.shown());console.log('PASS incorrect credentials, 401, no retry');
 h=harness({loginOffline:true});await h.login();assert.equal(h.calls.filter(x=>x.p.includes('login')).length,1);assert(h.messages.at(-1).m.includes('Admin server unavailable'));console.log('PASS network error after POST, no automatic resend');
 h=harness({token:'old',health:i=>i<=3?'abort':'ok'});await h.check();assert.equal(h.storage.get('prod-key'),'old');assert(!h.elements['#retrySessionBtn'].classes.has('hidden'));await h.retry();assert(h.shown());assert.equal(h.calls.filter(x=>x.p==='/api/admin/me').length,1);console.log('PASS transient session outage preserves existing token, manual retry restores');
 h=harness({token:'expired',meFail:401});await h.check();assert.equal(h.storage.has('prod-key'),false);assert(h.messages.at(-1).m.includes('Session expired'));console.log('PASS definitive 401 removes expired token');
 h=harness();h.elements['#password'].value='';await h.login();assert.equal(h.calls.length,0);console.log('PASS blank credentials, no network');
 console.log('All inline scripts parse; 7 regression scenarios passed.');
})().catch(e=>{console.error(e);process.exit(1)})
