'use strict';
// Hosted synthetic-only smoke test. Public endpoints expose only generic result,
// never credentials, test learner tokens, or the assessment payload.
const http=require('node:http'),{spawn}=require('node:child_process'),path=require('node:path');
let result={status:'running',passed:0,previousBootMarker:false,syntheticOnly:true};
const server=http.createServer((req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(req.method==='GET'&&req.url==='/health'){res.statusCode=200;res.end(JSON.stringify({status:'ok',scope:'synthetic-qa-only'}));return;}
  if(req.method==='GET'&&req.url==='/result'){res.end(JSON.stringify(result));return;}
  res.statusCode=404;res.end(JSON.stringify({message:'Not found'}));
});
server.listen(Number(process.env.PORT)||10000,'0.0.0.0');
const child=spawn(process.execPath,[path.join(__dirname,'atlas-synthetic-check.cjs')],{env:process.env,stdio:['ignore','pipe','pipe']});
let out='';
child.stdout.on('data',d=>{if(out.length<10000)out+=d;});
child.stderr.on('data',()=>{}); // never reveal error payloads or secrets
child.on('error',()=>{result={...result,status:'failed'};});
child.on('exit',code=>{
 const passed=out.includes('RESULT 7/7 Atlas-backed HTTP checks passed');
 const removed=out.includes('Synthetic test rows removed: 3');
 result={status:code===0&&passed&&removed?'passed':'failed',passed:passed?7:0,previousBootMarker:out.includes('PASS marker from previous hosted boot persisted'),syntheticRowsRemoved:removed,syntheticOnly:true,hosted:true};
 console.log('Isolated synthetic smoke finished:',result.status);
});
