import {readSheets} from './sheets-refresh.mjs';
import {createReader} from './planfix-refresh.mjs';
import http from 'node:http';
import {createHash, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const decode = key => gunzipSync(Buffer.from(process.env[key] || '', 'base64')).toString('utf8');
const baseTemplate = decode('CRM_BOARD_TEMPLATE').replaceAll('תיק הלקוחות של יוסף', 'תיק לקוחות');
// Add the service-call hierarchy to the existing template without replacing its PWA or access controls.
const drilldownCss = "/* service-call-drilldown-v1 */\n.call-drilldown{margin:14px 0 18px;padding:14px;border:1px solid var(--line,#d4e0e4);border-radius:12px;background:#f5f9fa;color:#163443}\n.call-drilldown h4{margin:0 0 8px;font-size:15px;color:#163443}\n.call-drilldown .call-drill-lead{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px}\n.call-drilldown .call-drill-count{font-size:24px;font-weight:800;color:#123e4e}\n.call-drilldown .call-drill-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px}\n.call-drilldown .call-drill-card{appearance:none;border:1px solid #cbdde0;border-radius:10px;background:#fff;color:#163443;min-height:86px;padding:10px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:8px;text-align:start;font:inherit;cursor:pointer;overflow-wrap:anywhere}\n.call-drilldown .call-drill-card:hover{border-color:#267b88;background:#eaf5f6}\n.call-drilldown .call-drill-card[aria-pressed=\"true\"]{border:2px solid #176b79;background:#d6eef0;padding:9px}\n.call-drilldown .call-drill-card:focus-visible{outline:3px solid #328c99;outline-offset:2px}\n.call-drilldown .call-drill-value{font-size:23px;font-weight:800;line-height:1.1;font-variant-numeric:tabular-nums;color:#175566}\n.call-drilldown .call-drill-sub{margin-top:12px;padding-top:12px;border-top:1px solid #d4e0e4}\n.call-drilldown .call-drill-small{margin:9px 0 0;color:#4a6670;font-size:12px}\n.call-drilldown .call-drill-selected{margin:12px 0 0;font-weight:700;color:#175566}\n@media(max-width:740px){.call-drilldown .call-drill-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}\n@media(max-width:350px){.call-drilldown .call-drill-grid{grid-template-columns:1fr}}\n";
const drilldownJs = "// service-call-drilldown-v1\n(()=>{\n const groups=[\n  {label:'לקוח',subs:['תקלות, תחזוקה ותשתיות','חוזים, קליטה ועזיבת דירה','כספים וחשבונות','שירות כללי ובירורים']},\n  {label:'בעל דירה',subs:['שכירות ותשלומים','חשבונות והחלפת משלמים','חוזים, חידושים וסיום שכירות','תחזוקה, ליקויים ובירורים כלליים']},\n  {label:'ספק',subs:['תשלומים וחשבוניות','ביצוע עבודות ותיאום שירות','תיווך והצעות עסקיות','בירורים כלליים']},\n  {label:'אחר',subs:['כספים','תפעול ותקלות','הצעות והתקשרויות','פנייה לא מזוהה']}\n ];\n let selectedGroup=null,selectedSub=null;\n const originalRender=renderTrendDetail,originalFilters=setupTrendFilters;\n const isService=()=>trendMetric==='service'&&data===seed;\n renderTrendDetail=function(){\n  if(!isService()){selectedGroup=null;selectedSub=null;}\n  return originalRender.apply(this,arguments);\n };\n setupTrendFilters=function(detail){\n  if(isService())build(detail);\n  return originalFilters.apply(this,arguments);\n };\n function node(tag,cls,content){\n  const el=document.createElement(tag);\n  if(cls)el.className=cls;\n  if(content!==undefined)el.textContent=content;\n  return el;\n }\n function build(detail){\n  const point=trendSeries('service')[trendIndex];\n  if(!point||point.value==null||!Array.isArray(point.rows))return;\n  const hourly=JSON.parse(by('hourly-source-data').textContent);\n  const history=new Map((hourly.bot?.history||[]).map(([at,id])=>[String(id),at]));\n  const classified=hourly.callClassification?.version===1?hourly.callClassification.byTask||{}:{};\n  const rows=point.rows.map(row=>{\n   const id=String(row.taskId||'');\n   const c=classified[id];\n   return Array.isArray(c)&&c[0]===history.get(id)&&Number.isInteger(c[1])&&groups[c[1]]&&Number.isInteger(c[2])&&groups[c[1]].subs[c[2]]?{group:c[1],sub:c[2]}:null;\n  });\n  const counts=groups.map(()=>[0,0,0,0]);\n  let pending=0;\n  for(const c of rows){if(c)counts[c.group][c.sub]++;else pending++;}\n  const sum=a=>a.reduce((x,y)=>x+y,0);\n  const section=node('section','call-drilldown');section.setAttribute('aria-label','חלוקת קריאות לפי סוג פונה ונושא');\n  const lead=node('div','call-drill-lead');\n  const total=node('div');total.append(node('h4','', 'סך קריאות בתקופה שנבחרה'),node('div','call-drill-count',count(point.value)));\n  lead.append(total);\n  if(selectedGroup!==null){\n   const clear=node('button','button','כל הקריאות');clear.type='button';\n   clear.addEventListener('click',()=>{selectedGroup=null;selectedSub=null;renderTrendDetail();});\n   lead.append(clear);\n  }\n  section.append(lead,node('h4','','סוג הפונה'));\n  function choose(g,s){selectedGroup=g;selectedSub=s;renderTrendDetail();\n   const focus=document.querySelector('.call-drilldown .call-drill-card[aria-pressed=\"true\"]:last-of-type');\n   if(focus)focus.focus({preventScroll:true});\n  }\n  function card(label,n,active,action){\n   const b=node('button','call-drill-card');b.type='button';b.setAttribute('aria-pressed',String(active));\n   b.append(node('span','',label),node('span','call-drill-value',count(n)));b.addEventListener('click',action);return b;\n  }\n  const grid=node('div','call-drill-grid');\n  groups.forEach((g,i)=>grid.append(card(g.label,sum(counts[i]),selectedGroup===i,()=>choose(selectedGroup===i?null:i,null))));\n  section.append(grid);\n  if(selectedGroup!==null){\n   const sec=node('div','call-drill-sub'),g=groups[selectedGroup],subgrid=node('div','call-drill-grid');\n   sec.append(node('h4','',g.label+' · נושא הקריאה'));\n   g.subs.forEach((label,i)=>subgrid.append(card(label,counts[selectedGroup][i],selectedSub===i,()=>choose(selectedGroup,selectedSub===i?null:i))));\n   sec.append(subgrid);section.append(sec);\n  }\n  const matches=c=>selectedGroup===null||(c&&c.group===selectedGroup&&(selectedSub===null||c.sub===selectedSub));\n  const n=rows.filter(matches).length;\n  const selection=selectedGroup===null?'כל הקריאות':groups[selectedGroup].label+(selectedSub===null?'':' · '+groups[selectedGroup].subs[selectedSub]);\n  section.append(node('p','call-drill-selected',selection+' — '+count(n)+' קריאות'));\n  section.append(node('p','call-drill-small','סיווג אוטומטי לפי מקור הפנייה ונושא הפנייה בבוט WhatsApp.'+(pending?' טרם סווגו '+count(pending)+' קריאות; הן נכללות בסך הכול.':'') ));\n  const header=detail.querySelector('.spread');if(header)header.after(section);else detail.prepend(section);\n  const bodyRows=Array.from(detail.querySelectorAll('tr[data-trend-row]'));\n  if(bodyRows.length!==rows.length){\n   if(rows.length>0)section.append(node('p','call-drill-small','לא ניתן להתאים את הפירוט לסינון; הרשימה לא שונתה.'));\n   return;\n  }\n  const table=bodyRows[0]?.closest('table');\n  if(table){\n   const th=node('th','','תת־סוג');th.scope='col';table.tHead.rows[0].append(th);\n   bodyRows.forEach((tr,i)=>{\n    const c=rows[i];if(!matches(c)){tr.remove();return;}\n    tr.append(node('td','',c?groups[c.group].subs[c.sub]:'טרם סווגה'));\n   });\n   if(!n){table.closest('.table').hidden=true;const toolbar=detail.querySelector('.toolbar');if(toolbar)toolbar.hidden=true;section.append(node('p','call-drill-small','אין קריאות בקטגוריה שנבחרה בתקופה זו.'));}\n  }\n }\n})();\n";
function withServiceDrilldown(source){
  if(source.includes('// service-call-drilldown-v1'))return source;
  const scriptAnchor='\nrefresh();\n</script>';
  if(!source.includes('</style>')||source.split(scriptAnchor).length!==2)throw Error('Unrecognized dashboard template for service drilldown');
  return source.replace('</style>',()=>drilldownCss+'\n</style>').replace(scriptAnchor,()=> '\n'+drilldownJs+scriptAnchor);
}
const readPlanfix = process.env.PLANFIXCRM_READ_TOKEN && createReader({
  token:process.env.PLANFIXCRM_READ_TOKEN,
  origin:process.env.PLANFIXCRM_ORIGIN,
  filters:JSON.parse(process.env.PLANFIXCRM_BOARD_FILTERS)
});
const template = withServiceDrilldown(baseTemplate);
const blocks = {
  'hourly-source-data': JSON.parse(decode('CRM_BOARD_HOURLY')),
  'call-fields': JSON.parse(decode('CRM_BOARD_CALLS')),
  'crm-data': JSON.parse(decode('CRM_BOARD_HISTORY')),
};
let hourly = blocks['hourly-source-data'];
if (!hourly.bot?.checkedAt || !Array.isArray(hourly.bot.history) || !hourly.contracts?.sourceAt) throw Error('Incomplete CRM snapshot');
const replacement = /@@(hourly-source-data|call-fields|crm-data)@@/g;
let document, revision;
function renderSnapshot() {
  blocks['hourly-source-data'] = hourly;
  document = template.replace(replacement, (_, k) => JSON.stringify(blocks[k]).replace(/</g, '\\u003c'));
  if (readPlanfix) document = document.replace('id="syncNow"', 'data-live-refresh="1" id="syncNow"');
  revision = createHash('sha256').update(document).digest('hex');
}
renderSnapshot();
let pending, lastAttempt = 0;
async function refreshPlanfix() {
  if (pending) return pending;
  if (Date.now() < lastAttempt + 30000) return 429;
  lastAttempt = Date.now();
  pending = (async () => {
    try {
      const sheets = await readSheets(hourly);
      let next;
      try {
        next = await readPlanfix(sheets.updated);
      } catch {
        if (!sheets.verified.length) throw Error('No verified sources');
        next = sheets.updated;
        next.manualRefresh = {at:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',dateStyle:'short',timeStyle:'medium'}).format(new Date()),boards:0,statuses:0,failed:['planfix']};
      }
      next.manualRefresh.sheets = sheets.verified;
      next.manualRefresh.failed.push(...sheets.failed);
      hourly = next;
      renderSnapshot();
      return 200;
    } catch { return 502; }
    finally { pending = undefined; }
  })();
  return pending;
}
const grants = Object.entries(process.env).filter(([k,v]) => k.startsWith('BOARD_VIEW_HASH_') && /^[a-f0-9]{64}$/.test(v)).map(([,v])=>Buffer.from(v,'hex'));
if (!grants.length) throw Error('At least one viewer grant is required');
function valid(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(value)) return false;
  const digest=createHash('sha256').update(value).digest();
  return grants.some(grant=>timingSafeEqual(digest,grant));
}
const assets = new Map(['icon-180.png','icon-192.png','icon-512.png','manifest.webmanifest','app.js','sw.js'].map(name => {
  const type=name.endsWith('.png')?'image/png':name.endsWith('.js')?'text/javascript':'application/manifest+json';
  return ['/'+name,[type,readFileSync(new URL('./assets/'+name,import.meta.url))]];
}));
const entry=readFileSync(new URL('./entry.html',import.meta.url));
const server=http.createServer(async (req,res)=>{
  const path=(req.url||'/').split('?')[0];
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  function send(status,type,body){res.writeHead(status,{'Content-Type':type});res.end(body);}
  if(req.method==='GET' && path==='/healthz') return send(200,'text/plain','ok');
  if(req.method==='GET' && assets.has(path)){const [type,body]=assets.get(path);return send(200,type,body);}
  if(req.method==='POST' && path==='/session'){
    if(req.headers['content-type']!=='text/plain' || (req.headers.origin && req.headers.origin!=='https://'+req.headers.host))return send(403,'text/plain','Denied');
    let key='';for await(const part of req){key+=part;if(key.length>128)return send(400,'text/plain','Invalid');}
    if(!valid(key))return send(403,'text/plain','Invalid');
    res.setHeader('Set-Cookie','crm_view='+key+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000');
    return send(204,'text/plain','');
  }
  const key=req.headers.cookie?.match(/(?:^|;\s*)crm_view=([\w-]+)(?:;|$)/)?.[1];
  if(req.method==='POST' && path==='/refresh'){
    if(!valid(key) || req.headers.origin !== 'https://'+req.headers.host ||
      req.headers['x-dashboard-refresh'] !== '1')return send(403,'text/plain','Denied');
    if(!readPlanfix)return send(503,'text/plain','Unavailable');
    const code=await refreshPlanfix();
    return send(code,'application/json',JSON.stringify(code===200?hourly.manualRefresh:{ok:false}));
  }
  if(req.method!=='GET')return send(405,'text/plain','');
  if(path==='/open' || (path==='/' && !valid(key)))return send(200,'text/html; charset=utf-8',entry);
  if(!valid(key))return send(403,'text/plain','Access required');
  if(path==='/revision')return send(200,'application/json',JSON.stringify({revision,checkedAt:hourly.bot.checkedAt}));
  if(path==='/')return send(200,'text/html; charset=utf-8',document.replace('@@BOARD_REVISION@@',revision));
  return send(404,'text/plain','');
});
server.listen(process.env.PORT||8080,'0.0.0.0');
