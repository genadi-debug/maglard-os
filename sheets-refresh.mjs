import {sign} from 'node:crypto';

const clock = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'medium'});
const text = value => String(value ?? '').trim();
function requireValue(condition) { if (!condition) throw Error('Incomplete source'); }
function date(value) {
  let s=text(value);
  const parts=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if(parts)s=parts[3]+'-'+parts[2].padStart(2,'0')+'-'+parts[1].padStart(2,'0');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';
  const d=new Date(s+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().startsWith(s)?s:'';
}
function stamp(raw) {
  const s=text(raw);
  if(/(?:Z|[+-]\d\d:\d\d)$/i.test(s))return clock.format(new Date(s));
  const m=s.match(/^(\S+)[ T](\d\d:\d\d)(?::(\d\d))?(?:\.\d+)?$/);
  requireValue(m && date(m[1]) && Number(m[2].slice(0,2))<24 && Number(m[2].slice(3))<60 && Number(m[3]||0)<60);
  return date(m[1])+' '+m[2]+':'+(m[3]||'00');
}
const offsetDay=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
function column(rows,name) { requireValue(rows[0]?.[0]===name); return rows.slice(1); }

export function botMetrics(previous,A,T,X,checkedAt) {
  A=column(A,'timestamp');T=column(T,'request_id');X=column(X,'planfix_task_id');
  const day=checkedAt.slice(0,10), ids=new Set(), latestByTask=new Map(), weekly=new Set();
  let submissions=0, latest=null;
  for(let i=0;i<Math.max(A.length,T.length,X.length);i++) {
    const raw=A[i]?.[0], request=text(T[i]?.[0]), id=text(X[i]?.[0]);
    if(!text(raw)){requireValue(!request&&!id);continue;}
    const at=stamp(raw);
    if(at.startsWith(day)){
      if(!request||!ids.has(request))submissions++;
      if(request)ids.add(request);
      if(!latest||latest<at)latest=at;
    }
    if(/^\d+$/.test(id)){
      if((latestByTask.get(id)||'')<at)latestByTask.set(id,at);
      if(at.slice(0,10)>=offsetDay(day,-6)&&at.slice(0,10)<=day)weekly.add(id);
    }
  }
  const history=Array.from(latestByTask,([id,at])=>[at,id]).sort((a,b)=>b[0].localeCompare(a[0])||b[1].localeCompare(a[1]));
  const daily=history.filter(([at])=>at.startsWith(day));
  requireValue(history.filter(([at])=>at.slice(0,10)>=offsetDay(day,-6)&&at.slice(0,10)<=day).length===weekly.size);
  return {...previous,day,checkedAt,latest,submissions,linkedTasks:daily.length,latestTasks:daily.slice(0,20).map(([at,id])=>({id,at})),history};
}

export function journal(rows) {
  requireValue(['מתי','מצב','חשבונות','דירות'].every((v,i)=>v===rows[0]?.[i]));
  const row=rows.findLast(r=>text(r[1])==='תקין');
  requireValue(row);
  const integer=v=>{const s=text(v).replaceAll(',','');requireValue(/^\d+$/.test(s)&&Number.isSafeInteger(+s));return +s};
  return {at:stamp(row[0]),accounts:integer(row[2]),apartments:integer(row[3])};
}
export function contracts(previous,AB,G,K,pull,day) {
  requireValue(AB[0]?.[1]==='קוד דירה');
  AB=column(AB,'מזהה Planfix');G=column(G,'סטטוס ב־Planfix');K=column(K,'סיום חוזה');
  const until=offsetDay(day,60), ids=new Set(), result={...previous,day,until,sourceAt:pull.at,working:[],pastDue:[],ending:[],later:[],missingEnd:0};
  let active=0,week=0;
  for(let i=0;i<Math.max(AB.length,G.length,K.length);i++){
    const id=text(AB[i]?.[0]),code=text(AB[i]?.[1]),status=text(G[i]?.[0]),raw=text(K[i]?.[0]);
    if(!id&&!code&&!status&&!raw)continue;
    requireValue(/^\d+$/.test(id)&&!ids.has(id));ids.add(id);
    const end=date(raw),row={id,code,status}; if(end)row.end=end;
    if(['הדירה חדשה','הדירה נבדקה'].includes(status))result.working.push(row);
    if(['הדירה בשכירות','מסיימים את השכירות'].includes(status)){
      active++;
      if(!end)result.missingEnd++;
      else if(end<day)result.pastDue.push(row);
      else if(end<=until)result.ending.push(row);
      else result.later.push(row);
      if(end>=day&&end<=offsetDay(day,6))week++;
    }
  }
  requireValue(ids.size===pull.apartments && active===result.pastDue.length+result.ending.length+result.later.length+result.missingEnd);
  requireValue(result.ending.filter(r=>r.end<=offsetDay(day,6)).length===week);
  for(const group of [result.working,result.ending,result.pastDue,result.later])group.sort((a,b)=>(a.end||'').localeCompare(b.end||'')||a.code.localeCompare(b.code));
  return result;
}

async function accessToken() {
  const {client_email,private_key}=JSON.parse(process.env.DASHBOARD_SHEETS_CREDENTIALS);
  const now=Math.floor(Date.now()/1000), endpoint='https://oauth2.googleapis.com/token';
  const encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const data=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:client_email,scope:'https://www.googleapis.com/auth/spreadsheets.readonly',aud:endpoint,iat:now,exp:now+600});
  const assertion=data+'.'+sign('RSA-SHA256',Buffer.from(data),private_key).toString('base64url');
  const r=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),body:new URLSearchParams({assertion,grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer'})});
  requireValue(r.ok);const body=await r.json();requireValue(body.access_token);return body.access_token;
}
export async function readSheets(snapshot){
  const verified=[],failed=[],updated={...snapshot};
  const sources=['bot','accountPull','contracts'];
  let token;
  try{token=await accessToken()}catch{return {updated,verified,failed:sources}}
  const read=async(id,range)=>{
    requireValue(id && /^[\w-]+$/.test(id));
    const url='https://sheets.googleapis.com/v4/spreadsheets/'+id+'/values/'+encodeURIComponent(range)+'?valueRenderOption=FORMATTED_VALUE';
    const r=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
    requireValue(r.ok);const body=await r.json();requireValue(Array.isArray(body.values));return body.values;
  };
  const reports=process.env.DASHBOARD_REPORT_SHEET, bot=process.env.DASHBOARD_BOT_SHEET;
  await Promise.all([
    (async()=>{
      try{
        const cols=await Promise.all(['A:A','T:T','X:X'].map(range=>read(bot,'Submissions!'+range)));
        updated.bot=botMetrics(snapshot.bot,...cols,clock.format(new Date()));verified.push('bot');
      }catch{failed.push('bot')}
    })(),
    (async()=>{
      let log,pull;
      try{
        log=await read(reports,"'יומן משיכה'!A:D");pull=journal(log);
        requireValue(pull.at<=clock.format(new Date())&&(!snapshot.accountPull?.at||pull.at>=snapshot.accountPull.at));
        updated.accountPull={...snapshot.accountPull,...pull};verified.push('accountPull');
      }catch{failed.push('accountPull','contracts');return}
      try{
        const cols=await Promise.all(['A:B','G:G','K:K'].map(range=>read(reports,"'דירות'!"+range)));
        const after=await read(reports,"'יומן משיכה'!A:D");
        requireValue(JSON.stringify(log)===JSON.stringify(after)&&text(after.findLast(r=>r.some(v=>text(v)))?.[1])==='תקין');
        updated.contracts=contracts(snapshot.contracts,...cols,pull,clock.format(new Date()).slice(0,10));verified.push('contracts');
      }catch{failed.push('contracts')}
    })()
  ]);
  return {updated,verified,failed};
}
