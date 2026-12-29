import { Miniflare } from 'miniflare';
import http from 'node:http';
import assert from 'node:assert/strict';
import { nextSlot } from './worker.js';
// --- vaqt: 2026-12-29 seshanba
const at=(s)=>Date.parse(s+':00+05:00'), S='12:30, 19:30', D='2,3,4,5';
assert.equal(nextSlot(S,D,at('2026-12-29T10:00')),at('2026-12-29T12:30'));
assert.equal(nextSlot(S,D,at('2026-12-29T10:00'),[at('2026-12-29T12:30')]),at('2026-12-29T19:30'));
assert.equal(nextSlot(S,D,at('2027-01-01T20:00')),at('2027-01-05T12:30'),'juma kechdan seshanbaga');
assert.equal(nextSlot(S,D,at('2027-01-02T01:00')),at('2027-01-05T12:30'),'shanba');
assert.equal(nextSlot(S,D,at('2027-01-04T23:50')),at('2027-01-05T12:30'),'dushanba');
const sha='a'.repeat(40), RAW='https://raw.githubusercontent.com/tohirxon02-lab/si-reels';
const Q=(id,x={})=>({id,video:`${RAW}/${sha}/videos/${id}.mp4`,caption:`Matn ${id} #ai`,link:'https://t.me/shoolimxonovSI/9',keywords:'skill',topic:'Mavzu '+id,...x});
const W={token:'EAA1',queue:[],calls:[],containers:{},media:[],pub:0,status:'IN_PROGRESS',insErr:null,rivErr:null,mediaErr:null};
const iso=(ms)=>new Date(ms).toISOString().replace(/\.\d+Z/,'+0000');
const srv=http.createServer(async(q,r)=>{let b='';for await(const c of q)b+=c;const u=new URL(q.url,'http://x'),p=u.pathname,f=u.searchParams.get('fields')||'';
  const j=(d,s=200)=>{r.writeHead(s,{'content-type':'application/json'});r.end(JSON.stringify(d))};
  if(p==='/raw/main/queue.json')return W.queue==='bad'?(r.writeHead(200),r.end('<html>')):j(W.queue);
  if(p.startsWith('/raw/')){const buf=Buffer.alloc(1000,7);const m=/bytes=(\d+)-(\d*)/.exec(q.headers.range||'');if(m){const e=m[2]?+m[2]:999;r.writeHead(206,{'content-range':`bytes ${m[1]}-${e}/1000`,'content-length':e-m[1]+1});return r.end(buf.subarray(+m[1],e+1))}r.writeHead(200,{'content-length':1000,'content-type':'application/octet-stream'});return r.end(buf)}
  W.calls.push(q.method+' '+p);
  if((q.headers.authorization||'')!=='Bearer '+W.token)return j({error:{code:190,message:'token'}},401);
  if(p.endsWith('/me/assigned_instagram_accounts'))return j({data:[{id:'999',username:'si.shoolimxonov'}]});
  if(p.endsWith('/999/media')&&q.method==='POST'){if(W.mediaErr){const e=W.mediaErr;W.mediaErr=null;return j({error:e},400)}const d=JSON.parse(b);const id='5'+Object.keys(W.containers).length;W.containers[id]=d;return j({id})}
  if(p.endsWith('/999/media_publish')){W.pub++;const d=JSON.parse(b);const id='7'+W.pub;W.media.unshift({id,caption:W.containers[d.creation_id].caption,media_product_type:'REELS',permalink:'https://instagram.com/reel/'+id,timestamp:iso(Date.now())});return j({id})}
  if(p.endsWith('/999/media'))return j({data:W.media.map(m=>({...m,comments_count:0}))});
  if(/\/5\d+$/.test(p))return j({status_code:W.status,status:W.status==='ERROR'?'Error: format':''});
  if(p.endsWith('/999/content_publishing_limit'))return W.permErr?j({error:W.permErr},400):j({data:[{quota_usage:0}]});
  if(p.endsWith('/insights'))return W.insErr?j({error:W.insErr},400):j({data:[['views',120],['reach',90],['likes',9],['comments',3],['saved',4],['shares',5],['ig_reels_avg_watch_time',6400]].map(([name,value])=>({name,values:[{value}]}))});
  if(p.endsWith('/999')&&f.startsWith('business_discovery')){if(W.rivErr)return j({error:W.rivErr},400);const n=/username\(([^)]+)\)/.exec(f)[1];if(n==='yoq')return j({error:{code:110,message:'not found'}},400);return j({business_discovery:{followers_count:1000,media_count:9,media:{data:[{caption:'a',like_count:5,comments_count:1,timestamp:iso(Date.now()),permalink:'x'},{caption:'b',like_count:50,comments_count:9,timestamp:iso(Date.now()),permalink:'y'}]}}})}
  if(p.endsWith('/999'))return j({followers_count:33,media_count:2});
  if(p.endsWith('/comments'))return j({data:[]});
  j({error:{code:100,message:'nf '+p}},404)}).listen(0);
await new Promise(r=>srv.once('listening',r));const base='http://127.0.0.1:'+srv.address().port;
const mf=new Miniflare({modules:true,scriptPath:'worker.js',compatibilityDate:'2026-01-01',d1Databases:['DB'],bindings:{IG_TOKEN:'EAA1',ADMIN_PASSWORD:'juda-uzun-parol',IG_API_BASE:base,QUEUE_BASE:base+'/raw',FORCE_JOBS:'1'},port:8799});await mf.ready;
const db=await mf.getD1Database('DB'),O='http://localhost:8799';
const ck=(await fetch(O+'/login',{method:'POST',body:new URLSearchParams({password:'juda-uzun-parol'}),redirect:'manual'})).headers.get('set-cookie').split(';')[0];
const A=(p,b)=>fetch(O+p,{method:b?'POST':'GET',headers:{cookie:ck,'content-type':'application/json'},body:b&&JSON.stringify(b)}).then(async x=>({s:x.status,d:await x.json()}));
const run=async()=>(await A('/api/run',{})).d, st=async()=>(await A('/api/state')).d, post=async(id)=>(await st()).posts.find(x=>x.id===id);
const V=(id,h={})=>fetch(`${O}/v/${id}.mp4`,{headers:h});
W.media=[{id:'60',caption:'eski',media_product_type:'REELS',permalink:'https://instagram.com/reel/60',timestamp:iso(Date.now()-864e5)}];
// import: begona manzil, main'dagi (o'zgaruvchan) video, noto'g'ri id qabul qilinmaydi
W.queue=[Q('reel-1'),Q('begona',{video:'https://evil.com/a.mp4'}),Q('ozgaruvchan',{video:`${RAW}/main/videos/x.mp4`}),Q('YOMON ID'),Q('nuqta',{video:`${RAW}/${sha}/../../../boshqa/x/${sha}/a.mp4`}),null];
let o=await run();assert.equal(o.error,undefined,JSON.stringify(o));let s=await st();assert.deepEqual(s.posts.map(x=>x.id),['reel-1']);assert.equal(s.posts[0].status,'draft');
// tasdiqlanmaguncha hech narsa chiqmaydi va video yopiq
await run();await run();assert.equal(Object.keys(W.containers).length,0);assert.equal((await V('reel-1')).status,404);assert.equal((await V('reel-1',{cookie:ck})).status,200);
// kiritish tekshiruvi
assert.equal((await A('/api/post',{id:'reel-1',action:'approve',caption:'#a #b #c #d #e #f'})).s,400);assert.equal((await A('/api/post',{id:'reel-1',action:'approve',caption:''})).s,400);
assert.equal((await A('/api/post',{id:'reel-1',action:'approve',slot:'2020-01-01T10:00'})).s,400);assert.equal((await A('/api/post',{id:'yoq',action:'approve'})).s,404);
assert.equal((await fetch(O+'/api/post',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
// qoralama matni yangilanadi, videosi almashmaydi; linksiz DM qabul qilinmaydi
W.queue=[Q('reel-1',{dm:'Yangi: {link}'})];await run();assert.equal((await post('reel-1')).dm,'Yangi: {link}');
W.queue=[Q('reel-1',{dm:'Boshqa {link}',video:`${RAW}/${'b'.repeat(40)}/videos/reel-1.mp4`})];await run();assert.equal((await post('reel-1')).dm,'Yangi: {link}');
assert.equal((await A('/api/post',{id:'reel-1',action:'approve',dm:'linksiz'})).s,400);
let r=await A('/api/post',{id:'reel-1',action:'approve',caption:'Yangi matn #ai',link:'t.me/shoolimxonovSI/10',keywords:'skill',dm:'Mana: {link}'});assert.equal(r.s,200,JSON.stringify(r.d));W.queue=[Q('reel-1',{caption:'KECH #x'})];await run();assert.equal((await post('reel-1')).caption,'Yangi matn #ai','tasdiqlangan matn o\'zgarmasin');assert.ok(r.d.slot>Date.now());
assert.equal((await A('/api/post',{id:'reel-1',action:'approve'})).s,400,'ikki marta tasdiqlash');
await run();assert.equal(Object.keys(W.containers).length,0,'vaqti kelmagan');
// ochiq video + Range
let v=await V('reel-1',{Range:'bytes=0-99'});assert.equal(v.status,206);assert.equal((await v.arrayBuffer()).byteLength,100);assert.equal(v.headers.get('content-type'),'video/mp4');
// bekor qilish
assert.equal((await A('/api/post',{id:'reel-1',action:'cancel'})).s,200);assert.equal((await V('reel-1')).status,404);await A('/api/post',{id:'reel-1',action:'approve',caption:'Yangi matn #ai',link:'t.me/shoolimxonovSI/10',keywords:'skill'});
const setSlot=(id,ms)=>db.prepare('UPDATE posts SET slot=?2 WHERE id=?1').bind(id,ms).run();
await setSlot('reel-1',Date.now()+5*6e4);await Promise.all([run(),run(),run()]);assert.equal(Object.keys(W.containers).length,1,'bitta konteyner');
const c=W.containers['50'];assert.equal(c.media_type,'REELS');assert.equal(c.video_url,'https://si-comment-dm.shoolimxonov.workers.dev/v/reel-1.mp4');assert.equal(c.caption,'Yangi matn #ai');
await run();assert.equal(W.pub,0);W.status='FINISHED';await run();assert.equal(W.pub,0,'vaqtidan oldin chiqmasin');
await setSlot('reel-1',Date.now()-1000);await Promise.all([run(),run(),run()]);await run();assert.equal(W.pub,1,'bir marta');
const stt=async(id)=>(await db.prepare('SELECT status FROM posts WHERE id=?1').bind(id).first()).status;assert.equal(await stt('reel-1'),'published');assert.ok(!(await post('reel-1')));let rule=await db.prepare("SELECT * FROM rules WHERE media_id='71'").first();assert.equal(rule.link,'https://t.me/shoolimxonovSI/10');assert.equal(rule.keywords,'skill');assert.equal(rule.enabled,1);assert.equal(rule.dm,'Mana: {link}');
assert.equal((await A('/api/post',{id:'reel-1',action:'cancel'})).s,400);
// xatolar: vaqtinchalik, doimiy, ERROR, token
const go=async(id)=>{W.queue=[...W.queue,Q(id)];await run();await A('/api/post',{id,action:'approve'});await setSlot(id,Date.now()-1000)};
W.status='FINISHED';await go('reel-2');W.mediaErr={code:2,message:'tmp',is_transient:true};await run();assert.equal((await post('reel-2')).status,'approved');await run();await run();assert.equal(await stt('reel-2'),'published');
await go('reel-3');W.mediaErr={code:10,message:'no permission'};await run();let p=await post('reel-3');assert.equal(p.status,'failed');assert.ok(p.error);
await A('/api/post',{id:'reel-3',action:'approve'});await setSlot('reel-3',Date.now()-1000);W.status='ERROR';await run();await run();p=await post('reel-3');assert.equal(p.status,'failed');assert.match(p.error,/qabul qilmadi/);
await go('reel-4');W.status='PUBLISHED';await run();W.media.unshift({id:'79',caption:'Matn reel-4 #ai',media_product_type:'REELS',permalink:'https://instagram.com/reel/79',timestamp:iso(Date.now())});const n=W.pub;await run();assert.equal(W.pub,n,'qayta joylamaslik');assert.equal((await db.prepare("SELECT media_id FROM posts WHERE id='reel-4'").first()).media_id,'79');
await go('reel-5');W.status='FINISHED';W.token='X';o=await run();assert.match(o.error,/token/);W.token='EAA1';await run();await run();assert.equal(await stt('reel-5'),'published');
W.queue=[...W.queue,Q('reel-6')];await run();await A('/api/post',{id:'reel-6',action:'reject',note:'ovoz past'});assert.ok(!(await post('reel-6')));
W.queue='bad';o=await run();assert.equal(o.error,undefined);
// statistika va raqobatchilar
await A('/api/settings',{rivals:'@bir, yoq',slots:'9:00'});await db.prepare('DELETE FROM rivals').run();await run();await run();await run();
s=await st();assert.equal(s.followers[0].followers,33);assert.equal(s.perf.find(x=>x.id==='60').views,120);
const key=new URL(s.report).pathname;let rep=await (await fetch(O+key)).json();assert.equal((await fetch(O+'/r/'+'0'.repeat(32))).status,404);
assert.equal(rep.rivals.find(x=>x.username==='bir').top[0].l,50);assert.equal(rep.queue.find(x=>x.id==='reel-6').note,'ovoz past');assert.equal(rep.reels.find(x=>x.caption==='eski').watch_ms,6400);
assert.ok(!JSON.stringify(rep).includes('EAA1'));assert.equal((await A('/api/settings',{slots:'25:00'})).s,400);
W.rivErr={code:10,message:'perm'};await db.prepare('DELETE FROM rivals').run();o=await run();assert.equal(o.error,undefined);const k=W.calls.length;await run();assert.ok((await st()).warn.some(x=>/Raqobatchilar/.test(x)));
W.insErr={code:10,message:'perm'};await db.prepare('UPDATE stats SET updated_at=0').run();o=await run();assert.equal(o.error,undefined);assert.ok((await st()).warn.some(x=>/Statistika/.test(x)));
W.calls=[];await run();assert.ok(W.calls.length<=40,'calls '+W.calls.length);
console.log("REELS TESTLARI OK, joylandi:",W.pub);
{ // yangi token: raqobatchilar kuzatuvi kutmaydi, joylash ruxsati qayta tekshiriladi
  const lim=()=>W.calls.filter(x=>x.endsWith('/content_publishing_limit')).length, riv=async()=>(await db.prepare('SELECT COUNT(*) n FROM rivals').first()).n;
  W.insErr=W.rivErr=null;const l0=lim();await run();assert.equal(await riv(),0,'eski token: bir kun kutadi');assert.equal(lim(),l0,'ruxsat bir marta tekshiriladi');
  await db.prepare("UPDATE settings SET value='eski' WHERE key IN ('rivals_seed','pub_seed')").run();
  W.permErr={code:10,message:'perm'};o=await run();assert.equal(o.error,undefined);assert.equal(await riv(),1);assert.ok((await st()).warn.some(x=>/Joylash ruxsati/.test(x)));
  W.permErr=null;await run();assert.ok(!(await st()).warn.some(x=>/Joylash ruxsati|Raqobatchilar/.test(x)));assert.equal(lim(),l0+2);await run();assert.equal(lim(),l0+2);
}
if(process.env.HOLD){W.insErr=W.rivErr=null;W.queue=[Q('claude-skill-5',{topic:"Claude uchun 5 ta bepul skill",caption:"Claude'ga shu 5 ta skillni qo'shing.\n\nIzohga SKILL deb yozing, ro'yxatni DM'ga yuboraman.\n\n#suniyintellekt #claude #ai #texnologiya #uzbekistan"}),Q('reel-8')];await db.prepare("UPDATE settings SET value='' WHERE key LIKE '%error' OR key='rivals_off'").run();await run();await A('/api/post',{id:'reel-8',action:'approve'});await run();setTimeout(()=>{},9e6)}else{await mf.dispose();srv.close()}
