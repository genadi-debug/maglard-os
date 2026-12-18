import http from 'node:http';
import {createHash, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';

const decode = key => gunzipSync(Buffer.from(process.env[key] || '', 'base64')).toString('utf8');
const template = decode('CRM_BOARD_TEMPLATE').replaceAll('תיק הלקוחות של יוסף', 'תיק לקוחות');
const blocks = {
  'hourly-source-data': JSON.parse(decode('CRM_BOARD_HOURLY')),
  'call-fields': JSON.parse(decode('CRM_BOARD_CALLS')),
  'crm-data': JSON.parse(decode('CRM_BOARD_HISTORY')),
};
const hourly = blocks['hourly-source-data'];
if (!hourly.bot?.checkedAt || !Array.isArray(hourly.bot.history) || !hourly.contracts?.sourceAt) throw Error('Incomplete CRM snapshot');
const replacement = /@@(hourly-source-data|call-fields|crm-data)@@/g;
const document = template.replace(replacement, (_, k) => JSON.stringify(blocks[k]).replace(/</g, '\\u003c'));
const revision = createHash('sha256').update(document).digest('hex');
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
  if(req.method!=='GET')return send(405,'text/plain','');
  const key=req.headers.cookie?.match(/(?:^|;\s*)crm_view=([\w-]+)(?:;|$)/)?.[1];
  if(path==='/open' || (path==='/' && !valid(key)))return send(200,'text/html; charset=utf-8',entry);
  if(!valid(key))return send(403,'text/plain','Access required');
  if(path==='/revision')return send(200,'application/json',JSON.stringify({revision,checkedAt:hourly.bot.checkedAt}));
  if(path==='/')return send(200,'text/html; charset=utf-8',document.replace('@@BOARD_REVISION@@',revision));
  return send(404,'text/plain','');
});
server.listen(process.env.PORT||8080,'0.0.0.0');
