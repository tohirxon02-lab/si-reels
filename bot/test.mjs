import { Miniflare } from 'miniflare';
import http from 'node:http';
import assert from 'node:assert/strict';
import { matches, buildDm, apiBase } from './worker.js';
// --- unit
for (const [t,k,e] of [['LINK','link',1],['linkni bering','link',1],['Link!!!','link, линк',1],['ЛИНК','link, линк',1],['blink','link',0],['zo‘r video','link',0],["so'rov",'soʻrov',1],['ai','ai',1],['aim','ai',0],['+','+',1],['11','1',0],['menga link kerak','link',1],['','link',0]])
  assert.equal(matches(t,k),!!e,`${t}|${k}`);
const T="Salom:\n{link}\n\nKanal:\n{kanal}";
assert.equal(buildDm(T,'','https://t.me/a'),'Salom:\nhttps://t.me/a');
assert.equal(buildDm(T,'https://x.y','https://t.me/a'),'Salom:\nhttps://x.y\n\nKanal:\nhttps://t.me/a');
assert.equal(apiBase('IGAAx'),'https://graph.instagram.com');assert.equal(apiBase('EAAx'),'https://graph.facebook.com');
// --- mock IG
const iso=(ms)=>new Date(ms).toISOString().replace(/\.\d+Z/,'+0000');
const W={ token:'IGT1', media:[], comments:{}, dms:[], replies:[], failDm:{}, calls:0, refreshed:0 };
const srv=http.createServer(async(q,r)=>{ W.calls++; let b='';for await(const c of q)b+=c; const u=new URL(q.url,'http://x');const p=u.pathname;
  const j=(d,s=200)=>{r.writeHead(s,{'content-type':'application/json'});r.end(JSON.stringify(d))};
  if((q.headers.authorization||'')!=='Bearer '+W.token) return j({error:{code:190,message:'Invalid OAuth access token'}},401);
  if(p==='/refresh_access_token'){W.refreshed++;W.token='IGT2';return j({access_token:'IGT2'})}
  if(p.endsWith('/me/assigned_instagram_accounts'))return j({data:W.assigned||[]});
  if(p.endsWith('/me'))return j({user_id:'999',username:'si.shoolimxonov'});
  if(p.endsWith('/999/media'))return j({data:W.media.map(m=>({...m,comments_count:(W.comments[m.id]||[]).length+W.replies.filter(x=>x.m===m.id).length}))});
  let m=/\/(\d+)\/comments$/.exec(p); if(m){ if(W.badMedia===m[1])return j({error:{code:100,message:'bad media'}},400);
    const all=[...(W.comments[m[1]]||[])].sort((a,b)=>b.at-a.at); const o=Number(u.searchParams.get('after')||0); const pg=all.slice(o,o+50);
    return j({data:pg.map(c=>({id:c.id,text:c.text,username:c.username,timestamp:iso(c.at)})),paging:o+50<all.length?{cursors:{after:String(o+50)},next:'x'}:{}})}
  if(p.endsWith('/999/messages')){const d=JSON.parse(b),id=d.recipient.comment_id;const f=W.failDm[id]; if(f&&f.n-->0)return j({error:f.e},f.s||400);
    if(W.dms.some(x=>x.id===id))return j({error:{code:100,message:'already replied'}},400); W.dms.push({id,text:d.message.text});return j({recipient_id:'1',message_id:'m'})}
  m=/\/(\w+)\/replies$/.exec(p); if(m){const mid=Object.keys(W.comments).find(k=>W.comments[k].some(c=>c.id===m[1]));W.replies.push({id:m[1],m:mid,text:JSON.parse(b).message});return j({id:'r'})}
  j({error:{code:100,message:'nf '+p}},404)}).listen(0);
await new Promise(r=>srv.once('listening',r)); const base='http://127.0.0.1:'+srv.address().port;
const opts=(tok='IGT1')=>({modules:true,scriptPath:'worker.js',compatibilityDate:'2026-01-01',d1Databases:['DB'],bindings:{IG_TOKEN:tok,ADMIN_PASSWORD:'juda-uzun-parol',IG_API_BASE:base},port:8799});
const mf=new Miniflare(opts()); await mf.ready; const db=await mf.getD1Database('DB'); const O='http://localhost:8799';
let r=await fetch(O+'/api/state');assert.equal(r.status,401);
r=await fetch(O+'/login',{method:'POST',body:new URLSearchParams({password:'x'}),redirect:'manual'});assert.equal(r.status,401);
r=await fetch(O+'/login',{method:'POST',body:new URLSearchParams({password:'juda-uzun-parol'}),redirect:'manual'});assert.equal(r.status,303);
const ck=r.headers.get('set-cookie').split(';')[0]; const A=(p,b)=>fetch(O+p,{method:b?'POST':'GET',headers:{cookie:ck,'content-type':'application/json'},body:b&&JSON.stringify(b)}).then(async x=>({s:x.status,d:await x.json()}));
assert.equal((await fetch(O+'/api/state',{headers:{cookie:ck.slice(0,-1)+(ck.endsWith('0')?'1':'0')}})).status,401);
const now=Date.now(); W.media=[{id:'101',caption:'Reel 1 <b>x</b>',media_product_type:'REELS',permalink:'https://instagram.com/reel/a',thumbnail_url:'https://evil.com/a.jpg',timestamp:iso(now-9e8)},{id:'102',caption:'Reel 2',media_product_type:'REELS',permalink:'https://instagram.com/reel/b',timestamp:iso(now-1e8)},{id:'103',caption:'post',media_product_type:'FEED',timestamp:iso(now)}];
W.comments={'101':[{id:'c0',text:'link',username:'old',at:now-3600e3}],'102':[],'103':[{id:'p1',text:'link',username:'z',at:now+1000}]};
const run=async()=>(await A('/api/run',{})).d;
let o=await run();assert.equal(o.error,undefined);assert.equal(W.dms.length,0,'o\'rnatishdan oldingi comment');
assert.equal((await A('/api/rule',{media_id:'102',link:'example.com/fayl',enabled:true})).d.link,'https://example.com/fayl');
assert.equal((await A('/api/rule',{media_id:'102',link:'yo q',enabled:true})).s,400);
const t=Date.now()+1500;
W.comments['101'].push({id:'c1',text:'LINK',username:'ali',at:t},{id:'c2',text:'zo\'r',username:'vali',at:t},{id:'c3',text:'link deb yozing',username:'SI.shoolimxonov',at:t},{id:'c4',text:'linkni bering',username:'ali',at:t+1000});
W.comments['102'].push({id:'d1',text:'Линк',username:'ali',at:t});
o=await run();assert.deepEqual(W.dms.map(x=>x.id).sort(),['c1','d1']);
assert.ok(W.dms.find(x=>x.id==='c1').text.includes('t.me/shoolimxonovSI')&&!W.dms.find(x=>x.id==='c1').text.includes('kanalim'));
assert.ok(W.dms.find(x=>x.id==='d1').text.includes('https://example.com/fayl')&&W.dms.find(x=>x.id==='d1').text.includes('kanalim'));
assert.equal(W.replies.length,2);
await run();await run();assert.equal(W.dms.length,2);assert.equal(W.replies.length,2);
// parallel ishlar
W.comments['101'].push(...Array.from({length:30},(_,i)=>({id:'v'+i,text:'link',username:'u'+i,at:t+2000+i})));
await Promise.all([run(),run(),run()]);assert.equal(new Set(W.dms.map(x=>x.id)).size,W.dms.length);assert.equal(W.replies.length,W.dms.length);
await run();await run();await run();assert.equal(W.dms.length,32);assert.equal(W.replies.length,32);
// vaqtinchalik, doimiy, limit xatolar
W.failDm={e1:{n:2,e:{code:2,message:'tmp'},s:500},e2:{n:99,e:{code:10,message:'no permission'}}};
W.comments['102'].push({id:'e1',text:'link',username:'e1',at:t+5000},{id:'e2',text:'link',username:'e2',at:t+5000});
await run();await run();await run();assert.ok(W.dms.some(x=>x.id==='e1'));
let st=(await A('/api/state')).d;assert.equal(st.log.find(x=>x.comment_id==='e2').status,'failed');
W.failDm={g1:{n:8,e:{code:613,message:'limit'}}};W.comments['102'].push({id:'g1',text:'link',username:'g1',at:t+6000});
for(let i=0;i<8;i++)o=await run();assert.ok(o.error);o=await run();assert.ok(!o.error&&W.dms.some(x=>x.id==='g1'));
// bitta reels xatosi
W.badMedia='101';W.comments['101'].push({id:'h0',text:'link',username:'h0',at:t+7000});W.comments['102'].push({id:'h1',text:'link',username:'h1',at:t+7000});
o=await run();assert.ok(o.warn&&W.dms.some(x=>x.id==='h1'));W.badMedia='';await run();assert.ok(W.dms.some(x=>x.id==='h0'));
// xatolarni qayta yuborish
await A('/api/retry',{});assert.ok(W.dms.some(x=>x.id==='e2'));
// kalit so'z almashtirish, reels o'chirish, pauza
await A('/api/rule',{media_id:'102',link:'',keywords:'prompt',enabled:true});W.comments['102'].push({id:'k1',text:'link',username:'k1',at:t+8000},{id:'k2',text:'PROMPT',username:'k2',at:t+8000});
await run();assert.ok(W.dms.some(x=>x.id==='k2')&&!W.dms.some(x=>x.id==='k1'));
await A('/api/settings',{paused:true});W.comments['101'].push({id:'q1',text:'link',username:'q1',at:t+9000});await run();assert.ok(!W.dms.some(x=>x.id==='q1'));
await A('/api/settings',{paused:false});await run();assert.ok(W.dms.some(x=>x.id==='q1'));
assert.equal((await A('/api/settings',{dm:'linksiz'})).s,400);assert.equal((await A('/api/settings',{keywords:' , '})).s,400);
// token yangilash
await db.prepare("UPDATE settings SET value=?1 WHERE key='token_at'").bind(String(Date.now()-8*864e5)).run();o=await run();assert.equal(W.refreshed,1);assert.ok(!o.error);await run();assert.equal(W.refreshed,1);
W.token='XX';W.comments['101'].push({id:'z1',text:'link',username:'z1',at:t+9900});o=await run();assert.match(o.error,/token/);W.token='IGT2';await run();assert.ok(W.dms.some(x=>x.id==='z1'));
assert.equal((await fetch(O+'/thumb/101',{headers:{cookie:ck}})).status,404);
// bitta ishdagi so'rovlar soni
W.comments['101'].push(...Array.from({length:700},(_,i)=>({id:'w'+i,text:'link',username:'w'+i,at:t+10000+i})));W.calls=0;await run();assert.ok(W.calls<=46,'calls '+W.calls);
st=JSON.stringify((await A('/api/state')).d);assert.ok(!st.includes('IGT2"')&&!st.includes('"token'));
// cron
const w=await mf.getWorker();const n=W.dms.length;await w.scheduled({cron:'* * * * *'});await new Promise(r=>setTimeout(r,1500));assert.ok(W.dms.length>n,'cron');
for(let i=0;i<5;i++)await fetch(O+'/login',{method:'POST',body:new URLSearchParams({password:'x'})});assert.equal((await fetch(O+'/login',{method:'POST',body:new URLSearchParams({password:'juda-uzun-parol'}),redirect:'manual'})).status,429);
// Unified login
if(!process.env.HOLD){await mf.dispose();Object.assign(W,{token:'EAA1',assigned:[{id:'111',username:'boshqa'}],dms:[],replies:[],failDm:{},comments:{'101':[],'102':[]},refreshed:0});
const m2=new Miniflare({...opts('EAA1'),port:8798});await m2.ready;const O2='http://localhost:8798';const c2=(await fetch(O2+'/login',{method:'POST',body:new URLSearchParams({password:'juda-uzun-parol'}),redirect:'manual'})).headers.get('set-cookie').split(';')[0];
const R=()=>fetch(O2+'/api/run',{method:'POST',headers:{cookie:c2,'content-type':'application/json'},body:'{}'}).then(x=>x.json());
o=await R();assert.match(o.error,/ulanmagan/);W.assigned.push({id:'999',username:'si.shoolimxonov'});o=await R();assert.equal(o.error,undefined);
W.failDm={n1:{n:1,e:{code:200,message:'denied'}}};W.comments['101'].push({id:'n1',text:'link',username:'n1',at:Date.now()+2000});o=await R();assert.match(o.warn,/Allow access/);
W.comments['101'].push({id:'n2',text:'link',username:'n2',at:Date.now()+2000});await R();assert.deepEqual(W.dms.map(x=>x.id),['n2']);
const d2=await m2.getD1Database('DB');await d2.prepare("UPDATE settings SET value='1' WHERE key='token_at'").run();await R();assert.equal(W.refreshed,0);await m2.dispose();}
console.log('HAMMASI OK, DM:',W.dms.length,'max calls ok');
if(process.env.HOLD){await db.prepare('DELETE FROM logins').run();await db.prepare("UPDATE settings SET value='' WHERE key='last_error'").run();console.log('ck',ck);setTimeout(()=>{},9e6)}else{srv.close()}
