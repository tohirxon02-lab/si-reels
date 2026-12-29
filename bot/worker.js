/**
 * SI | SHOOLIMXONOV: Instagram comment -> DM bot
 * Cloudflare Worker (bitta fayl, tashqi kutubxonasiz)
 *
 * Kerakli sozlamalar (Worker > Settings):
 *   DB              D1 bazaga binding
 *   IG_TOKEN        Secret: Meta App Dashboard'dagi "Generate token" bergan token
 *                   (Unified login "EAA..." yoki eski Instagram login "IG...")
 *   ADMIN_PASSWORD  Secret: panel paroli (kamida 10 belgi)
 *   Cron trigger    * * * * *   (har daqiqa)
 */

const ACCOUNT = 'si.shoolimxonov';
const API_IG = 'https://graph.instagram.com'; // eski Instagram login tokeni
const API_FB = 'https://graph.facebook.com';  // Unified login tokeni
const VER = 'v27.0';
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const REPLY_WINDOW = 7 * DAY - 30 * MIN; // Instagram 7 kundan eski commentga DM yubortirmaydi
const MAX_SEND_PER_RUN = 12;             // 12 x 60 = 720/soat (Instagram limiti 750/soat)
const MAX_SCAN_CALLS = 18;               // Cloudflare bepul tarifida bitta ishga 50 ta so'rov
const MAX_ATTEMPTS = 5;

const DEFAULTS = {
  paused: '0',
  channel: 'https://t.me/shoolimxonovSI',
  keywords: 'link, линк',
  dm: "Salom! Mana siz so'ragan link:\n{link}\n\nSI vositalari va promptlar kanalim:\n{kanal}",
  reply_on: '1',
  replies: "Linkni DM'ga yubordim ✅\nYubordim, DM'ni tekshiring 📩\nLink DM'da. Ko'rinmasa, \"So'rovlar\" bo'limiga qarang 🙌",
  slots: '12:30, 19:30',
  days: '2,3,4,5', // seshanba–juma
  pub_paused: '0',
  rivals: 'bekhzod.yusupoff, ozodbekmaxmudov48, ertangifikr, dizayner_joziba, asadcoder, hopex.ui, ai.dilmurad, ortikov.ai, axirbu.ai, hammasinianglaymiz, aqlx.uz, mansur_donayev, davron.ai, olimov_ai',
};

/* ───────────── Baza ───────────── */

let schemaReady = false;
async function initDb(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY, caption TEXT, thumb TEXT, permalink TEXT, ts INTEGER,
      cnt INTEGER DEFAULT -1, scanned_at INTEGER DEFAULT 0, swept_at INTEGER DEFAULT 0, updated_at INTEGER DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS rules (
      media_id TEXT PRIMARY KEY, link TEXT DEFAULT '', keywords TEXT DEFAULT '', dm TEXT DEFAULT '', enabled INTEGER DEFAULT 1)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS events (
      comment_id TEXT PRIMARY KEY, media_id TEXT, username TEXT, text TEXT, commented_at INTEGER,
      status TEXT, attempts INTEGER DEFAULT 0, error TEXT, replied INTEGER DEFAULT 0, updated_at INTEGER)`),
    db.prepare('CREATE INDEX IF NOT EXISTS ev_status ON events(status, commented_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ev_user ON events(media_id, username)'),
    db.prepare('CREATE INDEX IF NOT EXISTS ev_time ON events(updated_at)'),
    db.prepare('CREATE TABLE IF NOT EXISTS logins (ip TEXT PRIMARY KEY, n INTEGER, ts INTEGER)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, video TEXT, caption TEXT, link TEXT, keywords TEXT, dm TEXT, topic TEXT, slot INTEGER, status TEXT,
      note TEXT DEFAULT '', error TEXT DEFAULT '', tries INTEGER DEFAULT 0, container_id TEXT DEFAULT '', media_id TEXT DEFAULT '', created_at INTEGER, updated_at INTEGER)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS stats (media_id TEXT, day TEXT, views INTEGER, reach INTEGER, likes INTEGER, comments INTEGER,
      saved INTEGER, shares INTEGER, watch_ms INTEGER, updated_at INTEGER, PRIMARY KEY (media_id, day))`),
    db.prepare('CREATE TABLE IF NOT EXISTS acct (day TEXT PRIMARY KEY, followers INTEGER, media_count INTEGER, updated_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS rivals (username TEXT, day TEXT, followers INTEGER, media_count INTEGER, top TEXT, PRIMARY KEY (username, day))'),
    db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('report_key', lower(hex(randomblob(16))))"),
  ]);
  schemaReady = true;
}

async function getSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULTS };
  for (const r of results) s[r.key] = r.value;
  return s;
}

async function setSettings(db, obj) {
  const entries = Object.entries(obj);
  if (!entries.length) return;
  await db.batch(entries.map(([k, v]) =>
    db.prepare('INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(k, String(v))));
}

/* ───────────── Instagram API ───────────── */

class IgError extends Error {
  constructor(status, body) {
    const e = (body && body.error) || {};
    super(e.message || `Instagram HTTP ${status}`);
    this.status = status;
    this.code = e.code || 0;
    this.token = e.code === 190 || e.code === 102;
    this.limit = [4, 17, 32, 613, 80002, 80006].includes(e.code) || status === 429;
    this.transient = !this.token && (this.limit || e.is_transient === true || status >= 500 || status === 0 || [1, 2].includes(e.code));
  }
}

const isIgToken = (t) => t.startsWith('IG');
export const apiBase = (t) => (isIgToken(t) ? API_IG : API_FB);

async function ig(env, token, method, path, { query = {}, body, version = true } = {}) {
  const url = new URL(`${env.IG_API_BASE || apiBase(token)}${version ? '/' + VER : ''}/${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const init = { method, headers: { Authorization: `Bearer ${token}` } };
  if (method === 'GET') url.searchParams.set('access_token', token);
  if (body) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new IgError(0, { error: { message: "Instagram bilan aloqa bo'lmadi" } });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || (data && data.error)) throw new IgError(res.status, data);
  return data || {};
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

/** "IG..." tokeni 60 kun yashaydi, shuning uchun haftada bir yangilanadi. Unified login tokeni muddatsiz. */
async function getToken(env, s) {
  const seed = (env.IG_TOKEN || '').trim();
  if (!seed) throw new Error('IG_TOKEN kiritilmagan');
  const seedHash = await sha(seed);
  if (s.token_seed !== seedHash) {
    // Yangi token kiritildi: eskisini unutamiz
    Object.assign(s, { token_seed: seedHash, token: seed, token_at: String(Date.now()), me_id: '', me_name: '' });
    await setSettings(env.DB, { token_seed: s.token_seed, token: s.token, token_at: s.token_at, me_id: '', me_name: '' });
  }
  if (isIgToken(s.token) && Date.now() - Number(s.token_at) > 7 * DAY && Date.now() - Number(s.token_try || 0) > 60 * MIN) {
    await setSettings(env.DB, { token_try: Date.now() });
    try {
      const r = await ig(env, s.token, 'GET', 'refresh_access_token', { query: { grant_type: 'ig_refresh_token' }, version: false });
      if (r.access_token) {
        s.token = r.access_token;
        s.token_at = String(Date.now());
        await setSettings(env.DB, { token: s.token, token_at: s.token_at });
      }
    } catch (e) {
      console.log('token refresh failed:', e.message);
    }
  }
  return s.token;
}

async function getAccount(env, token) {
  if (isIgToken(token)) {
    const me = await ig(env, token, 'GET', 'me', { query: { fields: 'user_id,username' } });
    return { id: String(me.user_id || me.id), username: me.username || '' };
  }
  const r = await ig(env, token, 'GET', 'me/assigned_instagram_accounts', { query: { fields: 'id,username' } });
  const want = (env.IG_USERNAME || ACCOUNT).toLowerCase();
  const acc = (r.data || []).find((a) => (a.username || '').toLowerCase() === want);
  if (!acc) throw new Error(`Token @${want} akkauntiga ulanmagan. Token olishda shu akkauntni tanlang.`);
  return { id: String(acc.id), username: acc.username };
}

/* ───────────── Matn ───────────── */

function norm(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’‘ʻʼ`´]/g, '')
    .replace(/[^\p{L}\p{N}+]+/gu, ' ')
    .trim();
}

/** "link" kalit so'zi "LINK", "linkni bering", "Link!!!" ga mos keladi, "blink" ga esa yo'q. */
export function matches(text, keywords) {
  const t = ` ${norm(text)} `;
  return String(keywords || '')
    .split(/[,\n]/)
    .map(norm)
    .filter(Boolean)
    .some((k) => (k.length <= 2 || /^\d+$/.test(k) ? t.includes(` ${k} `) : t.includes(` ${k}`)));
}

export function buildDm(template, link, channel) {
  const target = link || channel;
  const same = !channel || target === channel;
  return String(template)
    .split(/\n\s*\n/)
    .filter((p) => !(same && p.includes('{kanal}') && !p.includes('{link}')))
    .join('\n\n')
    .replaceAll('{link}', target)
    .replaceAll('{kanal}', channel)
    .trim();
}

const bytes = (s) => new TextEncoder().encode(s).length;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function cleanUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.hostname.includes('.') ? u.toString().replace(/\/$/, s.endsWith('/') ? '/' : '') : null;
  } catch {
    return null;
  }
}

/* ───────────── Asosiy ish: har daqiqa ───────────── */

export async function run(env) {
  const db = env.DB;
  await initDb(db);
  const s = await getSettings(db);
  const now = Date.now();
  const out = { scanned: 0, queued: 0, sent: 0, failed: 0 };
  try {
    const token = await getToken(env, s);
    if (!s.me_id || !s.me_name) {
      const me = await getAccount(env, token);
      s.me_id = me.id;
      s.me_name = me.username;
      await setSettings(db, { me_id: s.me_id, me_name: s.me_name });
    }
    if (!s.started_at) {
      s.started_at = String(now);
      await setSettings(db, { started_at: s.started_at });
    }
    const used = await reelsJobs(env, token, s, now);
    await syncAndScan(env, token, s, now, out, Math.max(5, MAX_SCAN_CALLS - used));
    if (s.paused !== '1') await sendQueue(env, token, s, out);
    await setSettings(db, { last_run: now, last_error: out.warn || '' });
  } catch (e) {
    out.error = e.token ? "Instagram token eskirgan yoki noto'g'ri. Meta'dan yangi token olib, IG_TOKEN'ni almashtiring." : e.message;
    await setSettings(db, { last_run: now, last_error: out.error });
  }
  return out;
}

async function syncAndScan(env, token, s, now, out, maxCalls) {
  const db = env.DB;
  const list = await ig(env, token, 'GET', `${s.me_id}/media`, {
    query: { fields: 'id,caption,media_product_type,permalink,thumbnail_url,timestamp,comments_count', limit: '100' },
  });
  const reels = (list.data || []).filter((m) => m.media_product_type === 'REELS');
  const known = new Map((await db.prepare('SELECT * FROM media').all()).results.map((m) => [m.id, m]));
  const rules = new Map((await db.prepare('SELECT * FROM rules').all()).results.map((r) => [r.media_id, r]));

  const writes = [];
  for (const m of reels) {
    const k = known.get(m.id);
    if (!k || now - k.updated_at > 12 * 60 * MIN) {
      writes.push(db.prepare(`INSERT INTO media (id, caption, thumb, permalink, ts, updated_at) VALUES (?1,?2,?3,?4,?5,?6)
        ON CONFLICT(id) DO UPDATE SET caption=?2, thumb=?3, permalink=?4, updated_at=?6`)
        .bind(m.id, (m.caption || '').slice(0, 300), m.thumbnail_url || '', m.permalink || '', Date.parse(m.timestamp) || 0, now));
    }
  }
  if (writes.length) await db.batch(writes);
  if (s.paused === '1') return;

  // Avval comment soni o'zgargan Reels, keyin eng uzoq tekshirilmaganlari (zaxira tekshiruv)
  const cutoff = Math.max(Number(s.started_at), now - REPLY_WINDOW);
  const todo = reels
    .filter((m) => (rules.get(m.id)?.enabled ?? 1) === 1)
    .map((m) => {
      const k = known.get(m.id) || { cnt: -1, scanned_at: 0, swept_at: 0 };
      return { m, k, changed: m.comments_count === undefined || m.comments_count !== k.cnt };
    })
    .filter((x) => x.changed || now - x.k.swept_at > 10 * MIN)
    .sort((a, b) => Number(b.changed) - Number(a.changed) || a.k.swept_at - b.k.swept_at);

  let calls = maxCalls;
  let sweeps = 4;
  for (const { m, k, changed } of todo) {
    if (calls <= 0) break;
    if (!changed && sweeps-- <= 0) break;
    const keywords = rules.get(m.id)?.keywords || s.keywords;
    const until = Math.max(cutoff, k.scanned_at - 10 * MIN);
    let after = '';
    let complete = false;
    while (calls > 0) {
      calls--;
      let page;
      try {
        page = await ig(env, token, 'GET', `${m.id}/comments`, {
          query: { fields: 'id,text,timestamp,username', limit: '50', ...(after ? { after } : {}) },
        });
      } catch (err) {
        if (err.token || err.limit) throw err;
        out.warn = `Commentlarni o'qib bo'lmadi: ${err.message}`; // bitta Reels xatosi qolganini to'xtatmasin
        break;
      }
      out.scanned++;
      const data = (page.data || []).map((c) => ({ ...c, at: Date.parse(c.timestamp) || 0 }));
      const hits = data.filter((c) => c.at >= cutoff && matches(c.text, keywords)
        && (c.username || '').toLowerCase() !== s.me_name.toLowerCase());
      if (hits.length) {
        const r = await db.batch(hits.map((c) => db.prepare(`INSERT OR IGNORE INTO events
          (comment_id, media_id, username, text, commented_at, status, updated_at) VALUES (?1,?2,?3,?4,?5,'queued',?6)`)
          .bind(c.id, m.id, c.username || '', (c.text || '').slice(0, 200), c.at, now)));
        out.queued += r.reduce((n, x) => n + (x.meta?.changes || 0), 0);
      }
      after = page.paging?.cursors?.after || '';
      const more = after && page.paging?.next;
      if (!more || !data.length || data.some((c) => c.at < until)) { complete = true; break; }
    }
    await db.prepare('UPDATE media SET cnt=?2, scanned_at=?3, swept_at=?4 WHERE id=?1')
      .bind(m.id, complete ? (m.comments_count ?? -1) : -1, complete ? now : k.scanned_at, now).run();
  }
}

async function sendQueue(env, token, s, out) {
  const db = env.DB;
  const now = Date.now();
  // Worker o'rtada uzilib qolgan bo'lsa, qayta navbatga qo'yamiz
  await db.prepare("UPDATE events SET status='queued' WHERE status='sending' AND updated_at < ?1").bind(now - 5 * MIN).run();
  const { results } = await db.prepare(`SELECT e.*, r.link, r.dm, COALESCE(r.enabled, 1) AS enabled FROM events e
    LEFT JOIN rules r ON r.media_id = e.media_id WHERE e.status='queued' ORDER BY e.commented_at LIMIT ?1`).bind(MAX_SEND_PER_RUN).all();
  const replies = s.replies.split('\n').map((x) => x.trim()).filter(Boolean);
  const mark = (id, status, error = '', attempts = 0) =>
    db.prepare('UPDATE events SET status=?2, error=?3, attempts=attempts+?4, updated_at=?5 WHERE comment_id=?1')
      .bind(id, status, error, attempts, Date.now()).run();

  for (const e of results) {
    if (now - e.commented_at > REPLY_WINDOW) { await mark(e.comment_id, 'failed', '7 kundan eski comment'); continue; }
    if (!e.enabled) { await mark(e.comment_id, 'skipped', "Bu Reels uchun bot o'chirilgan"); continue; }
    if (!e.link && !s.channel) { await mark(e.comment_id, 'failed', 'Link kiritilmagan'); continue; }
    if (e.username) {
      const dup = await db.prepare("SELECT 1 FROM events WHERE media_id=?1 AND username=?2 AND comment_id<>?3 AND status IN ('sent','sending') LIMIT 1")
        .bind(e.media_id, e.username, e.comment_id).first();
      if (dup) { await mark(e.comment_id, 'skipped', 'Bu odamga link allaqachon yuborilgan'); continue; }
    }
    // Bitta commentni ikki parallel ish yubormasligi uchun band qilamiz
    const claim = await db.prepare("UPDATE events SET status='sending', updated_at=?2 WHERE comment_id=?1 AND status='queued'")
      .bind(e.comment_id, Date.now()).run();
    if (!claim.meta.changes) continue;

    try {
      await ig(env, token, 'POST', `${s.me_id}/messages`, {
        body: { recipient: { comment_id: e.comment_id }, message: { text: buildDm(e.dm || s.dm, e.link, s.channel) } },
      });
      await mark(e.comment_id, 'sent', '', 1);
      out.sent++;
    } catch (err) {
      const hold = err.token || err.limit; // bizga bog'liq emas: urinish hisoblanmaydi
      const again = hold || (err.transient && e.attempts + 1 < MAX_ATTEMPTS);
      const denied = err.code === 10 || err.code === 200;
      if (denied) out.warn = `DM yuborishga ruxsat yo'q. Instagram ilovasida "Allow access to messages" yoqilganini va token ruxsatlarini tekshiring. (${err.message})`;
      await mark(e.comment_id, again ? 'queued' : 'failed', err.message, hold ? 0 : 1);
      if (hold) throw err; // token yoki limit: qolganini keyingi daqiqada davom ettiramiz
      if (!again) out.failed++;
      continue;
    }
    if (s.reply_on === '1' && replies.length) {
      try {
        await ig(env, token, 'POST', `${e.comment_id}/replies`, { body: { message: pick(replies) } });
        await db.prepare('UPDATE events SET replied=1 WHERE comment_id=?1').bind(e.comment_id).run();
      } catch (err) {
        await db.prepare('UPDATE events SET error=?2 WHERE comment_id=?1').bind(e.comment_id, `Ochiq javob yozilmadi: ${err.message}`).run();
      }
    }
  }
}

/* ───────────── Reels: navbat, joylash, statistika ───────────── */

const REPO = 'tohirxon02-lab/si-reels';
const RAW = `https://raw.githubusercontent.com/${REPO}`;
const ASSET = new RegExp(`^${RAW.replace(/\./g, '\\.')}/[0-9a-f]{40}/(?:[\\w-]+/)*[\\w-]+\\.mp4$`); // aniq commit: tasdiqlangan video keyin almashib qolmaydi
const ORIGIN = 'https://si-comment-dm.shoolimxonov.workers.dev';
const TZ = 5 * 60 * MIN; // Toshkent, UTC+5
const LEAD = 10 * MIN;   // Instagram videoni qayta ishlashi uchun oldindan yuklaymiz
const LIVE = ['approved', 'creating', 'processing', 'publishing', 'published'];
const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);

async function importQueue(env, now) {
  const r = await fetch(`${env.QUEUE_BASE || RAW}/main/queue.json?t=${Math.floor(now / (5 * MIN))}`);
  if (!r.ok) return;
  const items = await r.json().catch(() => []);
  if (!Array.isArray(items)) return;
  const ok = items.slice(-20).filter((x) => x && /^[a-z0-9-]{3,60}$/.test(x.id) && ASSET.test(x.video) && typeof x.caption === 'string');
  if (!ok.length) return;
  await env.DB.batch(ok.map((x) => env.DB.prepare(`INSERT INTO posts
    (id, video, caption, link, keywords, dm, topic, slot, status, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'draft',?9,?9)
    ON CONFLICT(id) DO UPDATE SET caption=?3, link=?4, keywords=?5, dm=?6, topic=?7, updated_at=?9
    WHERE status='draft' AND video=?2 AND (caption<>?3 OR link<>?4 OR keywords<>?5 OR dm<>?6 OR topic<>?7)`)
    .bind(x.id, x.video, x.caption.slice(0, 2200), cleanUrl(x.link) || '', String(x.keywords || '').slice(0, 300), String(x.dm || '').slice(0, 900),
      String(x.topic || '').slice(0, 120), Date.parse(x.slot) || 0, now)));
}

/** Keyingi bo'sh joylash vaqti (faqat ish kunlari: seshanba–juma). */
export function nextSlot(slots, days, from, taken = []) {
  const times = String(slots).split(',').map((x) => /^\s*(\d{1,2}):(\d{2})\s*$/.exec(x)).filter(Boolean).map((m) => (Number(m[1]) * 60 + Number(m[2])) * MIN).sort((a, b) => a - b);
  const ok = String(days).split(',').map(Number);
  const start = Math.floor((from + TZ) / DAY) * DAY;
  for (let d = 0; d < 21; d++) {
    const day = start + d * DAY;
    if (!ok.includes(new Date(day).getUTCDay())) continue;
    for (const t of times) {
      const ms = day + t - TZ;
      if (ms >= from + 15 * MIN && !taken.some((x) => Math.abs(x - ms) < 60 * MIN)) return ms;
    }
  }
  return from + DAY;
}

const setPost = (db, id, f) => {
  const k = Object.keys(f);
  return db.prepare(`UPDATE posts SET ${k.map((x, i) => `${x}=?${i + 2}`).join(', ')}, updated_at=?${k.length + 2} WHERE id=?1`).bind(id, ...k.map((x) => f[x]), Date.now()).run();
};

async function publishStep(env, token, s, now) {
  const db = env.DB;
  let calls = 0;
  await db.batch([
    db.prepare("UPDATE posts SET status='approved' WHERE status='creating' AND updated_at < ?1").bind(now - 10 * MIN),
    db.prepare("UPDATE posts SET status='processing' WHERE status='publishing' AND updated_at < ?1").bind(now - 5 * MIN),
  ]);
  const { results } = await db.prepare("SELECT * FROM posts WHERE status IN ('approved','processing') AND slot <= ?1 ORDER BY slot LIMIT 2").bind(now + LEAD).all();
  for (const p of results) {
    const claim = async (from, to) => (await db.prepare('UPDATE posts SET status=?3, updated_at=?4 WHERE id=?1 AND status=?2').bind(p.id, from, to, Date.now()).run()).meta.changes === 1;
    const fail = async (err, back) => {
      const again = err.token || err.limit || (err.transient && p.tries < MAX_ATTEMPTS);
      await setPost(db, p.id, { status: again ? back : 'failed', error: err.message, tries: p.tries + 1 });
      if (err.token) throw err;
    };
    if (p.status === 'approved') {
      if (!await claim('approved', 'creating')) continue;
      const body = { media_type: 'REELS', video_url: `${ORIGIN}/v/${p.id}.mp4`, caption: p.caption, share_to_feed: true, is_ai_generated: true };
      try {
        calls++;
        const c = await ig(env, token, 'POST', `${s.me_id}/media`, { body });
        await setPost(db, p.id, { status: 'processing', container_id: String(c.id), error: '', tries: 0 });
      } catch (err) { await fail(err, 'approved'); }
      continue;
    }
    try {
      calls++;
      const c = await ig(env, token, 'GET', p.container_id, { query: { fields: 'status_code,status' } });
      if (c.status_code === 'ERROR' || c.status_code === 'EXPIRED') { await setPost(db, p.id, { status: 'failed', error: `Instagram videoni qabul qilmadi: ${c.status || c.status_code}` }); continue; }
      let mediaId = '';
      if (c.status_code === 'PUBLISHED') {
        calls++;
        const l = await ig(env, token, 'GET', `${s.me_id}/media`, { query: { fields: 'id,caption', limit: '5' } });
        mediaId = (l.data || []).find((m) => (m.caption || '').trim() === p.caption.trim())?.id || '';
      } else if (c.status_code === 'FINISHED' && now >= p.slot) {
        if (!await claim('processing', 'publishing')) continue;
        calls++;
        mediaId = String((await ig(env, token, 'POST', `${s.me_id}/media_publish`, { body: { creation_id: p.container_id } })).id);
      } else {
        if (now - p.slot > 45 * MIN) await setPost(db, p.id, { status: 'failed', error: "Instagram videoni 45 daqiqada tayyorlab bo'lmadi" });
        continue;
      }
      await db.batch([
        db.prepare("UPDATE posts SET status='published', media_id=?2, error='', updated_at=?3 WHERE id=?1").bind(p.id, mediaId, Date.now()),
        ...(mediaId ? [db.prepare(`INSERT INTO rules (media_id, link, keywords, dm, enabled) VALUES (?1,?2,?3,?4,1)
          ON CONFLICT(media_id) DO UPDATE SET link=?2, keywords=?3, dm=?4, enabled=1`).bind(mediaId, p.link, p.keywords, p.dm)] : []),
      ]);
    } catch (err) { await fail(err, 'processing'); }
  }
  return calls;
}

const num = (x) => (typeof x === 'number' ? x : null);
async function statsStep(env, token, s, now) {
  const db = env.DB;
  const today = dayOf(now);
  let calls = 0;
  const acct = await db.prepare('SELECT updated_at FROM acct WHERE day=?1').bind(today).first();
  if (!acct || now - acct.updated_at > 6 * 60 * MIN) {
    calls++;
    const a = await ig(env, token, 'GET', s.me_id, { query: { fields: 'followers_count,media_count' } });
    await db.prepare('INSERT INTO acct (day, followers, media_count, updated_at) VALUES (?1,?2,?3,?4) ON CONFLICT(day) DO UPDATE SET followers=?2, media_count=?3, updated_at=?4')
      .bind(today, num(a.followers_count), num(a.media_count), now).run();
  }
  const { results } = await db.prepare(`SELECT m.id, m.ts, COALESCE(MAX(t.updated_at),0) last FROM media m LEFT JOIN stats t ON t.media_id=m.id
    WHERE m.ts > ?1 GROUP BY m.id HAVING last < CASE WHEN m.ts > ?2 THEN ?3 ELSE ?4 END ORDER BY last LIMIT 5`)
    .bind(now - 60 * DAY, now - 7 * DAY, now - 3 * 60 * MIN, now - DAY).all();
  for (const m of results) {
    calls++;
    const r = await ig(env, token, 'GET', `${m.id}/insights`, { query: { metric: 'views,reach,likes,comments,saved,shares,ig_reels_avg_watch_time' } });
    const v = Object.fromEntries((r.data || []).map((x) => [x.name, num(x.values?.[0]?.value ?? x.total_value?.value)]));
    await db.prepare(`INSERT INTO stats (media_id, day, views, reach, likes, comments, saved, shares, watch_ms, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
      ON CONFLICT(media_id, day) DO UPDATE SET views=?3, reach=?4, likes=?5, comments=?6, saved=?7, shares=?8, watch_ms=?9, updated_at=?10`)
      .bind(m.id, today, v.views ?? null, v.reach ?? null, v.likes ?? null, v.comments ?? null, v.saved ?? null, v.shares ?? null, v.ig_reels_avg_watch_time ?? null, now).run();
  }
  return calls;
}

/** Har yangi tokenda bir marta: Reels joylash ruxsati bormi? Yo'q bo'lsa, panel joylash vaqtidan oldin ogohlantiradi. */
async function permStep(env, token, s) {
  if (s.pub_seed === s.token_seed) return 0;
  await ig(env, token, 'GET', `${s.me_id}/content_publishing_limit`, { query: { fields: 'quota_usage' } });
  await setSettings(env.DB, { pub_seed: s.token_seed });
  return 1;
}

async function rivalStep(env, token, s, now) {
  const db = env.DB;
  const list = String(s.rivals).split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[a-z0-9._]{1,30}$/.test(x)).slice(0, 25);
  if (!list.length || (now < Number(s.rivals_off || 0) && s.rivals_seed === s.token_seed)) return 0; // yangi token kelsa, kutmaymiz
  const done = new Set((await db.prepare('SELECT username FROM rivals WHERE day=?1').bind(dayOf(now)).all()).results.map((r) => r.username));
  const u = list.find((x) => !done.has(x));
  if (!u) return 0;
  let d = {};
  try {
    const r = await ig(env, token, 'GET', s.me_id, { query: { fields: `business_discovery.username(${u}){followers_count,media_count,media.limit(12){caption,like_count,comments_count,view_count,timestamp,permalink,media_product_type}}` } });
    d = r.business_discovery || {};
    if (s.rivals_error) await setSettings(db, { rivals_error: '' });
  } catch (err) {
    if (err.code !== 110) { // 110: akkaunt topilmadi. Boshqasi: ruxsat yo'q, bir kun kutamiz
      await setSettings(db, { rivals_off: now + DAY, rivals_seed: s.token_seed, rivals_error: err.message });
      return 1;
    }
  }
  const top = (d.media?.data || []).map((m) => ({ c: (m.caption || '').replace(/\s+/g, ' ').slice(0, 160), l: m.like_count ?? null, k: m.comments_count ?? null, v: m.view_count ?? null, t: (m.timestamp || '').slice(0, 10), u: m.permalink }))
    .sort((a, b) => (b.l || 0) + (b.k || 0) * 2 - (a.l || 0) - (a.k || 0) * 2).slice(0, 5);
  await db.prepare('INSERT OR REPLACE INTO rivals (username, day, followers, media_count, top) VALUES (?1,?2,?3,?4,?5)')
    .bind(u, dayOf(now), d.followers_count ?? null, d.media_count ?? null, JSON.stringify(top)).run();
  return 1;
}

/** Reels ishlari. Xatosi comment → DM botini to'xtatmaydi. Sarflangan so'rovlar sonini qaytaradi. */
async function reelsJobs(env, token, s, now) {
  let calls = 0;
  const minute = Math.floor(now / MIN) % 60;
  const step = async (key, fn) => {
    try {
      calls += (await fn()) || 0;
      if (s[key]) await setSettings(env.DB, { [key]: '' });
    } catch (e) {
      if (e.token) throw e;
      calls += 2;
      await setSettings(env.DB, { [key]: e.message });
    }
  };
  if (minute % 5 === 0 || env.FORCE_JOBS) { calls++; await step('queue_error', () => importQueue(env, now)); }
  if (minute % 5 === 2 || env.FORCE_JOBS) await step('perm_error', () => permStep(env, token, s));
  if (s.pub_paused !== '1') await step('pub_error', () => publishStep(env, token, s, now));
  if (minute % 10 === 4 || env.FORCE_JOBS) await step('stats_error', () => statsStep(env, token, s, now));
  else if (minute % 2 === 1) await step('rival_step_error', () => rivalStep(env, token, s, now));
  if (env.FORCE_JOBS) await step('rival_step_error', () => rivalStep(env, token, s, now));
  return calls;
}

const LAST = '(SELECT MAX(day) FROM stats z WHERE z.media_id=t.media_id)';
async function reelStats(db) {
  return (await db.prepare(`SELECT m.id, m.caption, m.permalink, m.ts, t.views, t.reach, t.likes, t.comments, t.saved, t.shares, t.watch_ms, p.topic,
    (SELECT COUNT(*) FROM events e WHERE e.media_id=m.id AND e.status='sent') dm
    FROM media m LEFT JOIN stats t ON t.media_id=m.id AND t.day=${LAST} LEFT JOIN posts p ON p.media_id=m.id ORDER BY m.ts DESC LIMIT 30`).all()).results;
}

/** Claude haftalik tahlil uchun o'qiydigan hisobot. Commentchilarning ismi bu yerga chiqmaydi. */
async function report(env) {
  const db = env.DB;
  const s = await getSettings(db);
  const [acct, posts, rivals] = await db.batch([
    db.prepare('SELECT day, followers, media_count FROM acct ORDER BY day DESC LIMIT 35'),
    db.prepare('SELECT id, topic, status, slot, note, error, substr(caption,1,120) caption FROM posts ORDER BY created_at DESC LIMIT 20'),
    db.prepare(`SELECT username, day, followers, media_count, top, (SELECT followers FROM rivals b WHERE b.username=a.username AND b.day<=date(a.day,'-7 days') ORDER BY b.day DESC LIMIT 1) week_ago
      FROM rivals a WHERE day=(SELECT MAX(day) FROM rivals c WHERE c.username=a.username)`),
  ]);
  return {
    account: s.me_name, now: new Date(Date.now() + TZ).toISOString().replace('Z', '+05:00'), slots: s.slots, days: s.days,
    errors: { bot: s.last_error || '', queue: s.queue_error || '', publish: s.pub_error || s.perm_error || '', stats: s.stats_error || '', rivals: s.rivals_error || '' },
    followers: acct.results, reels: (await reelStats(db)).map(({ id, ...r }) => ({ ...r, ts: new Date(r.ts + TZ).toISOString().slice(0, 16) })),
    queue: posts.results.map((p) => ({ ...p, slot: p.slot ? new Date(p.slot + TZ).toISOString().slice(0, 16) : '' })),
    rivals: rivals.results.map((r) => ({ ...r, top: JSON.parse(r.top || '[]') })),
  };
}

async function postAction(env, b) {
  const db = env.DB;
  const p = await db.prepare('SELECT * FROM posts WHERE id=?1').bind(String(b.id || '')).first();
  if (!p) return json({ error: 'Reels topilmadi.' }, 404);
  const s = await getSettings(db);
  if (b.action === 'reject') { if (!['draft', 'failed'].includes(p.status)) return json({ error: 'Bu Reels allaqachon navbatda.' }, 400); await setPost(db, p.id, { status: 'rejected', note: String(b.note || '').slice(0, 500) }); return json({ ok: true }); }
  if (b.action === 'cancel') {
    const r = await db.prepare("UPDATE posts SET status='draft', updated_at=?2 WHERE id=?1 AND status IN ('approved','processing')").bind(p.id, Date.now()).run();
    return r.meta.changes ? json({ ok: true }) : json({ error: "Endi to'xtatib bo'lmaydi: Reels joylanmoqda." }, 400);
  }
  if (b.action !== 'approve' || !['draft', 'failed'].includes(p.status)) return json({ error: "Bu amalni bajarib bo'lmaydi." }, 400);
  const caption = String(b.caption ?? p.caption).replace(/\r/g, '').trim();
  if (!caption || caption.length > 2200) return json({ error: "Caption 1–2200 belgi bo'lishi kerak." }, 400);
  if ((caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 5) return json({ error: "Instagram'da ko'pi bilan 5 ta heshteg." }, 400);
  const link = cleanUrl(b.link ?? p.link);
  if (link === null) return json({ error: "Link noto'g'ri." }, 400);
  const keywords = String(b.keywords ?? p.keywords).trim().slice(0, 300);
  const dm = String(b.dm ?? p.dm).replace(/\r/g, '').trim();
  const err = checkDm(dm || s.dm, link, s.channel);
  if (err) return json({ error: err }, 400);
  const now = Date.now();
  let slot = b.slot ? Date.parse(`${b.slot}:00+05:00`) : p.slot;
  if (b.slot && !(slot >= now + 12 * MIN)) return json({ error: "Joylash vaqti kamida 12 daqiqa keyin bo'lsin." }, 400);
  if (!(slot >= now + 12 * MIN)) {
    const taken = (await db.prepare("SELECT slot FROM posts WHERE status IN ('approved','creating','processing','publishing')").all()).results.map((x) => x.slot);
    slot = nextSlot(s.slots, s.days, now, taken);
  }
  await setPost(db, p.id, { status: 'approved', caption, link, keywords, dm, slot, error: '', tries: 0, container_id: '' });
  return json({ ok: true, slot });
}

async function video(env, req, id) {
  const p = await env.DB.prepare('SELECT video, status FROM posts WHERE id=?1').bind(id).first();
  if (!p || !ASSET.test(p.video) || (!LIVE.includes(p.status) && !await isAdmin(env, req))) return new Response(null, { status: 404 });
  const range = req.headers.get('Range');
  const r = await fetch(env.QUEUE_BASE ? p.video.replace(RAW, env.QUEUE_BASE) : p.video, { headers: range ? { Range: range } : {} });
  if (!r.ok) return new Response(null, { status: 502 });
  const h = new Headers({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600' });
  for (const k of ['Content-Length', 'Content-Range']) if (r.headers.get(k)) h.set(k, r.headers.get(k));
  return new Response(req.method === 'HEAD' ? null : r.body, { status: r.status, headers: h });
}

/* ───────────── Panel: kirish ───────────── */

async function sign(env, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('si-panel:' + env.ADMIN_PASSWORD),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function isAdmin(env, req) {
  const m = /(?:^|;\s*)si=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('Cookie') || '');
  return !!m && Number(m[1]) > Date.now() && same(m[2], await sign(env, m[1]));
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

function page(html, status = 200) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(12)));
  return new Response(html.replaceAll('__NONCE__', nonce), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
      'Content-Security-Policy': `default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}

async function login(env, req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const now = Date.now();
  const f = await env.DB.prepare('SELECT n, ts FROM logins WHERE ip=?1').bind(ip).first();
  if (f && f.n >= 5 && now - f.ts < 15 * MIN) return page(loginHtml("Ko'p marta xato kiritildi. 15 daqiqadan keyin urinib ko'ring."), 429);
  const pass = String((await req.formData()).get('password') || '');
  if (!same(await sha(pass), await sha(env.ADMIN_PASSWORD))) {
    const n = f && now - f.ts < 15 * MIN ? f.n + 1 : 1;
    await env.DB.prepare('INSERT INTO logins (ip,n,ts) VALUES (?1,?2,?3) ON CONFLICT(ip) DO UPDATE SET n=?2, ts=?3').bind(ip, n, now).run();
    return page(loginHtml("Parol noto'g'ri."), 401);
  }
  await env.DB.prepare('DELETE FROM logins WHERE ip=?1').bind(ip).run();
  const exp = String(now + 30 * DAY);
  return new Response(null, {
    status: 303,
    headers: { Location: '/', 'Set-Cookie': `si=${exp}.${await sign(env, exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${30 * 86400}` },
  });
}

/* ───────────── Panel: API ───────────── */

async function state(env) {
  const db = env.DB;
  const s = await getSettings(db);
  const [reels, log, stats] = await db.batch([
    db.prepare(`SELECT m.id, m.caption, m.permalink, m.ts, m.cnt, COALESCE(r.link,'') link, COALESCE(r.keywords,'') keywords,
      COALESCE(r.dm,'') dm, COALESCE(r.enabled,1) enabled,
      (SELECT COUNT(*) FROM events e WHERE e.media_id=m.id AND e.status='sent') sent
      FROM media m LEFT JOIN rules r ON r.media_id=m.id ORDER BY m.ts DESC LIMIT 100`),
    db.prepare('SELECT comment_id, media_id, username, text, status, error, replied, updated_at FROM events ORDER BY updated_at DESC LIMIT 30'),
    db.prepare("SELECT SUM(status='sent') sent, SUM(status='queued') queued, SUM(status='failed') failed, SUM(status='sent' AND updated_at > ?1) today FROM events").bind(Date.now() - DAY),
  ]);
  return {
    settings: Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k]])),
    account: s.me_name || '', last_run: Number(s.last_run || 0), last_error: s.last_error || '',
    reels: reels.results, log: log.results, stats: stats.results[0],
    posts: (await db.prepare("SELECT id, caption, link, keywords, dm, topic, slot, status, error FROM posts WHERE status NOT IN ('rejected','published') ORDER BY slot").all()).results,
    perf: await reelStats(db), followers: (await db.prepare('SELECT day, followers FROM acct ORDER BY day DESC LIMIT 8').all()).results,
    report: `${ORIGIN}/r/${s.report_key}`, warn: [s.queue_error && 'Navbat: ' + s.queue_error, s.perm_error && "Joylash ruxsati yo'q: " + s.perm_error, s.pub_error && 'Joylash: ' + s.pub_error, s.stats_error && 'Statistika: ' + s.stats_error, s.rivals_error && 'Raqobatchilar: ' + s.rivals_error].filter(Boolean),
  };
}

function checkDm(template, link, channel) {
  if (!template.includes('{link}')) return "DM matnida {link} bo'lishi shart.";
  if (bytes(buildDm(template, link, channel)) > 1000) return 'DM matni juda uzun (Instagram limiti 1000 bayt). Qisqartiring.';
  return '';
}

async function saveSettings(env, b) {
  const cur = await getSettings(env.DB);
  const upd = {};
  if ('paused' in b) upd.paused = b.paused ? '1' : '0';
  if ('channel' in b) {
    const u = cleanUrl(b.channel);
    if (!u) return json({ error: "Kanal linki noto'g'ri." }, 400);
    upd.channel = u;
  }
  if ('keywords' in b) {
    const k = String(b.keywords).trim().slice(0, 300);
    if (!k.split(/[,\n]/).some((x) => norm(x))) return json({ error: "Kamida bitta kalit so'z kiriting." }, 400);
    upd.keywords = k;
  }
  if ('dm' in b) {
    upd.dm = String(b.dm).replace(/\r/g, '').trim();
    const err = checkDm(upd.dm, '', upd.channel || cur.channel);
    if (err) return json({ error: err }, 400);
  }
  if ('slots' in b) {
    if (!/^\s*([01]?\d|2[0-3]):[0-5]\d(\s*,\s*([01]?\d|2[0-3]):[0-5]\d)*\s*$/.test(String(b.slots))) return json({ error: 'Vaqtlarni 12:30, 19:30 kabi yozing.' }, 400);
    upd.slots = String(b.slots).trim();
  }
  if ('rivals' in b) upd.rivals = String(b.rivals).replace(/@/g, '').trim().slice(0, 1000);
  if ('reply_on' in b) upd.reply_on = b.reply_on ? '1' : '0';
  if ('replies' in b) upd.replies = String(b.replies).replace(/\r/g, '').trim().slice(0, 1500);
  await setSettings(env.DB, upd);
  if (upd.keywords && upd.keywords !== cur.keywords) await env.DB.prepare('UPDATE media SET scanned_at=0, cnt=-1').run();
  return json({ ok: true });
}

async function saveRule(env, b) {
  const id = String(b.media_id || '');
  if (!/^\d+$/.test(id)) return json({ error: "Reels topilmadi." }, 400);
  const link = cleanUrl(b.link);
  if (link === null) return json({ error: "Link noto'g'ri." }, 400);
  const dm = String(b.dm || '').replace(/\r/g, '').trim();
  const s = await getSettings(env.DB);
  const err = checkDm(dm || s.dm, link, s.channel);
  if (err) return json({ error: err }, 400);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO rules (media_id, link, keywords, dm, enabled) VALUES (?1,?2,?3,?4,?5)
      ON CONFLICT(media_id) DO UPDATE SET link=?2, keywords=?3, dm=?4, enabled=?5`)
      .bind(id, link, String(b.keywords || '').trim().slice(0, 300), dm, b.enabled ? 1 : 0),
    env.DB.prepare('UPDATE media SET scanned_at=0, cnt=-1 WHERE id=?1').bind(id),
  ]);
  return json({ ok: true, link });
}

async function thumb(env, id) {
  const m = await env.DB.prepare('SELECT thumb FROM media WHERE id=?1').bind(id).first();
  let u;
  try { u = new URL(m.thumb); } catch { return new Response(null, { status: 404 }); }
  if (u.protocol !== 'https:' || !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname)) return new Response(null, { status: 404 });
  const r = await fetch(u);
  if (!r.ok || !(r.headers.get('Content-Type') || '').startsWith('image/')) return new Response(null, { status: 404 });
  return new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type'), 'Cache-Control': 'private, max-age=21600' } });
}

/* ───────────── Yo'naltirish ───────────── */

export default {
  async scheduled(_event, env, ctx) {
    if (env.DB) ctx.waitUntil(run(env));
  },

  async fetch(req, env) {
    const url = new URL(req.url);
    const missing = [];
    if (!env.DB) missing.push('DB (D1 baza binding)');
    if ((env.ADMIN_PASSWORD || '').length < 10) missing.push('ADMIN_PASSWORD (kamida 10 belgi)');
    if (missing.length) return page(setupHtml(missing), 503);
    try {
      await initDb(env.DB);
      const v = /^\/v\/([a-z0-9-]{3,60})\.mp4$/.exec(url.pathname);
      if (v) return await video(env, req, v[1]);
      const rk = /^\/r\/([0-9a-f]{32})$/.exec(url.pathname);
      if (rk) return same(rk[1], (await getSettings(env.DB)).report_key) ? json(await report(env)) : json({ error: 'Topilmadi' }, 404);
      if (url.pathname === '/login' && req.method === 'POST') return await login(env, req);
      const admin = await isAdmin(env, req);
      if (url.pathname === '/') return page(admin ? PANEL : loginHtml());
      if (!admin) return json({ error: 'Qayta kiring' }, 401);
      if (url.pathname === '/logout') return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': 'si=; Path=/; Max-Age=0' } });
      if (url.pathname === '/api/state') return json(await state(env));
      const t = /^\/thumb\/(\d+)$/.exec(url.pathname);
      if (t) return await thumb(env, t[1]);
      if (req.method === 'POST' && (req.headers.get('Content-Type') || '').startsWith('application/json')) {
        const b = await req.json();
        if (url.pathname === '/api/settings') return await saveSettings(env, b);
        if (url.pathname === '/api/post') return await postAction(env, b);
        if (url.pathname === '/api/rule') return await saveRule(env, b);
        if (url.pathname === '/api/run') return json(await run(env));
        if (url.pathname === '/api/retry') {
          await env.DB.prepare("UPDATE events SET status='queued', attempts=0, error='' WHERE status='failed' AND commented_at > ?1").bind(Date.now() - REPLY_WINDOW).run();
          return json(await run(env));
        }
      }
      return json({ error: 'Topilmadi' }, 404);
    } catch (e) {
      console.log('fetch error:', e.message);
      return json({ error: "Ichki xato. Qayta urinib ko'ring." }, 500);
    }
  },
};

/* ───────────── Panel: ko'rinish ───────────── */

const CSS = `
:root{color-scheme:dark;--bg:#070b16;--card:#0e1526;--line:#1e2a44;--in:#0a1020;--tx:#e8eefc;--mut:#93a1bf;--acc:#3b7bff;--ok:#3ecf8e;--bad:#ff6b6b;--warn:#f5b84b}
*{box-sizing:border-box;margin:0}
body{background:var(--bg);color:var(--tx);font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:20px 16px 60px}
main{max-width:760px;margin:0 auto;display:grid;gap:16px}
h1{font-size:18px;letter-spacing:.04em}h2{font-size:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;display:grid;gap:14px;min-width:0}
.row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
.mut{color:var(--mut);font-size:13px}
label{display:grid;gap:6px;font-weight:600;font-size:14px}label .mut{font-weight:400}
input,textarea{width:100%;background:var(--in);color:var(--tx);border:1px solid var(--line);border-radius:10px;padding:11px 12px;font:inherit;font-size:16px;font-weight:400}
textarea{resize:vertical;min-height:96px}
input:focus-visible,textarea:focus-visible,button:focus-visible,summary:focus-visible,a:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
button{font:inherit;font-weight:600;border:1px solid var(--line);background:transparent;color:var(--tx);border-radius:10px;padding:10px 16px;min-height:44px;cursor:pointer}
button.p{background:var(--acc);border-color:var(--acc);color:#fff}button:disabled{opacity:.55;cursor:default}
.check{display:flex;gap:10px;align-items:center;font-weight:600;min-height:32px}.check input{width:20px;height:20px;accent-color:var(--acc);flex:none}
.pill{display:inline-flex;gap:8px;align-items:center;font-weight:600}.pill:before{content:"";width:9px;height:9px;border-radius:50%;background:var(--ok)}
.pill.off:before{background:var(--warn)}.pill.bad:before{background:var(--bad)}
.nums{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.nums b{display:block;font-size:22px;font-variant-numeric:tabular-nums}
.err{color:var(--bad);font-size:14px;overflow-wrap:anywhere}.okm{color:var(--ok);font-size:14px}
.pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--in);border-radius:12px;padding:12px;font-size:14px}
.reel{border-top:1px solid var(--line);padding-top:14px;display:grid;grid-template-columns:72px minmax(0,1fr);gap:14px}
.reel:first-child{border:0;padding-top:0}
.reel img{width:72px;height:104px;object-fit:cover;border-radius:10px;background:var(--in);display:block}
.reel .b{display:grid;gap:10px;min-width:0}
.cap{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
summary{cursor:pointer;color:var(--mut);font-size:14px;padding:4px 0}details>div{display:grid;gap:12px;padding-top:10px}
a{color:#8fb4ff}
.log{display:grid;gap:10px}.log div{border-top:1px solid var(--line);padding-top:10px;font-size:14px;overflow-wrap:anywhere}.log div:first-child{border:0;padding:0}
[hidden]{display:none!important}.post{border-top:1px solid var(--line);padding-top:14px;display:grid;grid-template-columns:200px minmax(0,1fr);gap:16px}.post:first-child{border:0;padding-top:0}
.post video{width:100%;aspect-ratio:9/16;border-radius:12px;background:#000;display:block}.post .b{display:grid;gap:10px;min-width:0;align-content:start}
.tw{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{padding:8px 10px;text-align:right;border-top:1px solid var(--line);font-variant-numeric:tabular-nums;white-space:nowrap}
th{color:var(--mut);font-weight:600;border:0;font-size:13px}th:first-child,td:first-child{text-align:left;white-space:normal;min-width:150px;padding-left:0}
@media(max-width:560px){.post{grid-template-columns:1fr}.post video{max-width:240px}}
@media(max-width:480px){.nums{grid-template-columns:repeat(2,1fr)}}
`;

const shell = (body) => `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SI | SHOOLIMXONOV: Comment → DM</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`;

const loginHtml = (err = '') => shell(`<h1>SI | SHOOLIMXONOV</h1><form class="card" method="post" action="/login">
<h2>Comment → DM boti</h2><label>Parol<input type="password" name="password" autocomplete="current-password" required autofocus></label>
${err ? `<p class="err" role="alert">${err}</p>` : ''}<button class="p">Kirish</button></form>`);

const setupHtml = (list) => shell(`<h1>SI | SHOOLIMXONOV</h1><div class="card"><h2>Sozlash tugallanmagan</h2>
<p>Cloudflare'dagi Worker sozlamalariga quyidagilarni qo'shing:</p><ul style="padding-left:20px">${list.map((x) => `<li>${x}</li>`).join('')}</ul></div>`);

const PANEL = shell(`
<div class="row"><h1>SI | SHOOLIMXONOV</h1><a href="/logout" class="mut">Chiqish</a></div>
<section class="card">
  <div class="row"><span class="pill" id="st">Yuklanmoqda</span>
    <div class="row"><button id="run">Hozir tekshirish</button><button id="pause">To'xtatish</button></div></div>
  <p class="mut" id="sub"></p><p class="err" id="err" hidden></p>
  <div class="nums"><div><b id="n1">0</b><span class="mut">24 soatda</span></div><div><b id="n2">0</b><span class="mut">Jami yuborildi</span></div>
  <div><b id="n3">0</b><span class="mut">Navbatda</span></div><div><b id="n4">0</b><span class="mut">Xato</span></div></div>
  <button id="retry" hidden>Xato bo'lganlarni qayta yuborish</button>
</section>
<section class="card" id="postsec" hidden>
  <h2>Reels navbati</h2>
  <p class="mut">Tasdiqlamaguningizcha hech narsa Instagram'ga chiqmaydi.</p>
  <div id="posts" style="display:grid;gap:14px"></div>
</section>
<section class="card">
  <h2>Statistika</h2>
  <p class="mut" id="fol"></p><p class="err" id="warn" hidden></p>
  <div class="tw"><table id="perf"></table></div>
</section>
<section class="card">
  <h2>Reels linklari</h2>
  <p class="mut">Link kiritilmagan Reels'da kanal linki yuboriladi. Yangi Reels bu yerda 1 daqiqada o'zi paydo bo'ladi.</p>
  <div id="reels" style="display:grid;gap:14px"></div>
</section>
<form class="card" id="gen">
  <h2>Umumiy sozlamalar</h2>
  <label>Kanal linki<input name="channel" inputmode="url" autocomplete="off"></label>
  <label>Kalit so'zlar<input name="keywords" autocomplete="off"><span class="mut">Vergul bilan ajrating. "link" yozilsa, "LINK", "linkni bering" ham ishlaydi.</span></label>
  <label>DM matni<textarea name="dm" rows="6"></textarea><span class="mut">{link}: Reels linki. {kanal}: kanal linki. Reels'ga link kiritilmagan bo'lsa, {kanal} qismi takrorlanmaydi.</span></label>
  <label class="check"><input type="checkbox" name="reply_on">Commentga ochiq javob ham yozilsin</label>
  <label>Ochiq javob variantlari<textarea name="replies" rows="4"></textarea><span class="mut">Har qatorda bitta variant. Bot tasodifiy tanlaydi.</span></label>
  <label>Joylash vaqtlari<input name="slots" autocomplete="off"><span class="mut">Toshkent vaqti, seshanba–juma. Masalan: 12:30, 19:30</span></label>
  <label>Kuzatiladigan raqobatchilar<textarea name="rivals" rows="3"></textarea><span class="mut">Instagram nomlari, vergul bilan.</span></label>
  <div class="row"><button class="p">Saqlash</button><span id="genm" role="status"></span></div>
</form>
<section class="card"><h2>So'nggi commentlar</h2><div class="log" id="log"></div></section>
<script nonce="__NONCE__">
(function(){
  var S=null, $=function(i){return document.getElementById(i)};
  function el(t,p,k){var e=document.createElement(t);for(var a in (p||{})){if(a==='text')e.textContent=p[a];else if(a==='class')e.className=p[a];else if(a in e)e[a]=p[a];else e.setAttribute(a,p[a])}(k||[]).forEach(function(c){e.append(c)});return e}
  function api(u,b){return fetch(u,b===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){if(r.status===401){location.reload()}return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'Xato');return d})})}
  function note(e,ok,t){e.className=ok?'okm':'err';e.textContent=t;if(ok)setTimeout(function(){e.textContent=''},3000)}
  function ago(t){if(!t)return 'hali tekshirilmagan';var m=Math.round((Date.now()-t)/60000);return m<1?'hozirgina':m<60?m+' daqiqa oldin':m<1440?Math.round(m/60)+' soat oldin':Math.round(m/1440)+' kun oldin'}
  function status(){
    var p=S.settings.paused==='1', bad=!!S.last_error, stale=!p&&!bad&&(!S.last_run||Date.now()-S.last_run>5*60000);
    $('st').className='pill'+(bad?' bad':p||stale?' off':'');
    $('st').textContent=bad?'Xato bor':p?"To'xtatilgan":stale?'Cron ishlamayapti':'Ishlayapti';
    $('sub').textContent=(S.account?'@'+S.account+'. ':'')+'Oxirgi tekshiruv: '+ago(S.last_run);
    $('err').hidden=!bad;$('err').textContent=S.last_error;
    $('pause').textContent=p?'Davom ettirish':"To'xtatish";
    $('n1').textContent=S.stats.today||0;$('n2').textContent=S.stats.sent||0;$('n3').textContent=S.stats.queued||0;$('n4').textContent=S.stats.failed||0;$('retry').hidden=!S.stats.failed;
    var L=$('log');L.replaceChildren();
    if(!S.log.length)L.append(el('p',{class:'mut',text:"Hali kalit so'zli comment yo'q."}));
    var N={sent:'Yuborildi',queued:'Navbatda',sending:'Yuborilmoqda',failed:'Xato',skipped:"O'tkazib yuborildi"};
    S.log.forEach(function(e){L.append(el('div',{},[el('b',{text:(e.username?'@'+e.username:'Foydalanuvchi')+' '}),document.createTextNode('"'+e.text+'" '),
      el('p',{class:e.status==='failed'?'err':'mut',text:N[e.status]+', '+ago(e.updated_at)+(e.replied?', ochiq javob yozildi':'')+(e.error?'. '+e.error:'')})]))});
  }
  function reels(){
    var R=$('reels');R.replaceChildren();
    if(!S.reels.length){R.append(el('p',{class:'mut',text:"Reels hali yuklanmadi. \\"Hozir tekshirish\\"ni bosing."}));return}
    S.reels.forEach(function(r){
      var link=el('input',{value:r.link,placeholder:S.settings.channel,inputMode:'url',autocomplete:'off'}),
        kw=el('input',{value:r.keywords,placeholder:S.settings.keywords,autocomplete:'off'}),
        dm=el('textarea',{value:r.dm,placeholder:S.settings.dm,rows:5}),
        on=el('input',{type:'checkbox',checked:!!r.enabled}), msg=el('span',{role:'status'}), btn=el('button',{class:'p',type:'submit',text:'Saqlash'});
      var img=el('img',{src:'/thumb/'+r.id,alt:'',loading:'lazy',width:72,height:104,onerror:function(){this.removeAttribute('src')}});
      var f=el('form',{class:'b'},[
        el('div',{},[el('p',{class:'cap',text:r.caption||'Matnsiz Reels'}),
          el('p',{class:'mut'},[el('a',{href:r.permalink,target:'_blank',rel:'noopener',text:"Instagram'da ochish"}),document.createTextNode('. Yuborildi: '+r.sent)])]),
        el('label',{},[document.createTextNode('Link'),link]),
        el('details',{open:!!(r.keywords||r.dm||!r.enabled)},[el('summary',{text:"Shu Reels uchun alohida kalit so'z va matn"}),el('div',{},[
          el('label',{},[document.createTextNode("Kalit so'zlar"),kw]),el('label',{},[document.createTextNode('DM matni'),dm]),
          el('label',{class:'check'},[on,document.createTextNode('Bu Reels uchun bot yoqilgan')])])]),
        el('div',{class:'row'},[btn,msg])]);
      f.addEventListener('submit',function(ev){ev.preventDefault();btn.disabled=true;
        api('/api/rule',{media_id:r.id,link:link.value,keywords:kw.value,dm:dm.value,enabled:on.checked}).then(function(d){link.value=d.link;note(msg,1,'Saqlandi')},function(e){note(msg,0,e.message)}).then(function(){btn.disabled=false})});
      R.append(el('div',{class:'reel'},[img,f]));
    });
  }
  function when(ms){var d=new Date(ms+5*36e5),x=d.toISOString();return Number(x.slice(8,10))+'-'+['yanvar','fevral','mart','aprel','may','iyun','iyul','avgust','sentabr','oktabr','noyabr','dekabr'][d.getUTCMonth()]+', '+['yakshanba','dushanba','seshanba','chorshanba','payshanba','juma','shanba'][d.getUTCDay()]+' '+x.slice(11,16)}
  function loc(ms){return ms>Date.now()?new Date(ms+5*36e5).toISOString().slice(0,16):''}
  function posts(){
    var P=$('posts');$('postsec').hidden=!S.posts.length;P.replaceChildren();
    S.posts.forEach(function(p){
      var edit=p.status==='draft'||p.status==='failed', msg=el('span',{role:'status'}),
        cap=el('textarea',{value:p.caption,rows:8,disabled:!edit}), link=el('input',{value:p.link,placeholder:S.settings.channel,disabled:!edit}),
        kw=el('input',{value:p.keywords,placeholder:S.settings.keywords,disabled:!edit}), dm=el('textarea',{value:p.dm,rows:8,placeholder:S.settings.dm,disabled:!edit}), slot=el('input',{type:'datetime-local',value:loc(p.slot),disabled:!edit}), btns=el('div',{class:'row'});
      function go(a,x){x=x||{};x.id=p.id;x.action=a;btns.querySelectorAll('button').forEach(function(b){b.disabled=true});
        api('/api/post',x).then(function(){return load(false,true)}).catch(function(e){note(msg,0,e.message);btns.querySelectorAll('button').forEach(function(b){b.disabled=false})})}
      if(edit){
        var ok=el('button',{class:'p',type:'button',text:'Tasdiqlash'}), no=el('button',{type:'button',text:'Rad etish'}), why=el('input',{placeholder:"Nimasi yoqmadi? (ixtiyoriy)"});
        ok.onclick=function(){go('approve',{caption:cap.value,link:link.value,keywords:kw.value,dm:dm.value,slot:slot.value})};
        no.onclick=function(){if(!why.isConnected){btns.before(why);why.focus();no.textContent='Rad etishni tasdiqlash';return}go('reject',{note:why.value})};
        btns.append(ok,no);
      }else if(p.status==='approved'||p.status==='processing'){var c=el('button',{type:'button',text:'Bekor qilish'});c.onclick=function(){go('cancel')};btns.append(c)}
      var st={draft:'Tasdig\u2018ingiz kutilmoqda',failed:'Joylanmadi: '+p.error,approved:'Tasdiqlandi. Joylanadi: '+when(p.slot),creating:'Instagram\u2018ga yuklanmoqda',processing:'Tayyorlanmoqda. Joylanadi: '+when(p.slot),publishing:'Joylanmoqda',published:'Joylandi'}[p.status];
      P.append(el('div',{class:'post'},[el('video',{src:'/v/'+p.id+'.mp4',controls:true,preload:'metadata',playsInline:true}),el('div',{class:'b'},[
        el('p',{text:p.topic||p.id}),el('p',{class:p.status==='failed'?'err':'mut',text:st}),
        el('label',{},[document.createTextNode('Caption'),cap]),el('label',{},[document.createTextNode('DM linki'),link]),el('label',{},[document.createTextNode("Kalit so'zlar"),kw]),el('label',{},[document.createTextNode('DM matni'),dm,el('span',{class:'mut',text:"{link} o'rniga DM linki qo'yiladi."})]),
        el('label',{},[document.createTextNode("Joylash vaqti (bo'sh bo'lsa, eng yaqin bo'sh vaqt)"),slot]),btns,msg])]));
    });
  }
  function perf(){
    var f=S.followers, T=$('perf');T.replaceChildren();
    $('fol').textContent=f.length?'Obunachilar: '+f[0].followers+(f.length>1?' ('+(f[0].followers-f[f.length-1].followers>=0?'+':'')+(f[0].followers-f[f.length-1].followers)+', '+(f.length-1)+' kunda)':''):"Statistika ruxsati qo'shilgach shu yerda chiqadi.";
    $('warn').hidden=!S.warn.length;$('warn').textContent=S.warn.join(' | ');
    T.append(el('tr',{},['Reels',"Ko'rish",'Qamrov','Ulashish','Saqlash','Comment',"O'rt. ko'rish",'DM'].map(function(x){return el('th',{text:x})})));
    var n=function(x){return x===null||x===undefined?'\u2013':String(x)};
    S.perf.slice(0,12).forEach(function(r){T.append(el('tr',{},[(r.topic||r.caption||'Reels').slice(0,60),n(r.views),n(r.reach),n(r.shares),n(r.saved),n(r.comments),r.watch_ms?(r.watch_ms/1000).toFixed(1)+' s':'\u2013',n(r.dm)].map(function(x){return el('td',{text:x})})))});
  }
  function form(){var f=$('gen').elements,s=S.settings;['channel','keywords','dm','replies','slots','rivals'].forEach(function(k){f[k].value=s[k]});f.reply_on.checked=s.reply_on==='1'}
  function sig(d){return d.posts.map(function(p){return p.id+p.status+p.caption+p.link+p.keywords+p.dm}).join()}
  function load(full,force){return api('/api/state').then(function(d){var n=S&&S.reels.length,q=S&&sig(S);S=d;status();perf();if(full||force||q!==sig(d))posts();if(full||n!==d.reels.length)reels();if(full)form()})}
  $('gen').addEventListener('submit',function(ev){ev.preventDefault();var f=this.elements;
    api('/api/settings',{channel:f.channel.value,keywords:f.keywords.value,dm:f.dm.value,replies:f.replies.value,slots:f.slots.value,rivals:f.rivals.value,reply_on:f.reply_on.checked}).then(function(){note($('genm'),1,'Saqlandi');return load()},function(e){note($('genm'),0,e.message)})});
  $('pause').onclick=function(){api('/api/settings',{paused:S.settings.paused!=='1'}).then(function(){load()})};
  function act(id,url){$(id).onclick=function(){var b=this,t=b.textContent;b.disabled=true;b.textContent='Tekshirilmoqda';api(url,{}).then(function(){return load()}).catch(function(e){$('err').hidden=false;$('err').textContent=e.message}).then(function(){b.disabled=false;b.textContent=t})}}
  act('run','/api/run');act('retry','/api/retry');
  load(true);setInterval(function(){if(!document.hidden)load()},30000);
})();
</script>`);
