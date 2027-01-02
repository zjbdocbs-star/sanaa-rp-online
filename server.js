// خادم لمحة — برنامج خادم إنترنت مستقل من تصميمنا: منصة لمحة والشكاوى
// والإدارة ولعبة «الحياة الواقعية» على خادم واحد، بحفظ خارجي مجاني اختياري.
// خادم WebSocket بلا أي مكتبات خارجية (Node.js فقط). الصوت نفسه WebRTC بين
// المتصفحات؛ الخادم يمرّر إشارات الاتصال فقط بين اللاعبين القريبين.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// روز كيدز مدمجة في خادم اللعبة بقرار محمد «اربطه با خادم العبه»:
// وحدة منفصلة ببياناتها تحت /rose-kids/، لا تلمس حسابات اللعبة.
const roseKids = require('./rose-kids');

const PORT = process.env.PORT || 8765;
const HOST = process.env.HOST || '0.0.0.0';
const WORLD = { w: 1600, h: 1000 };
// 1.124.0 Mohammed: "خلي العبه تكون علميه" (عالمية) — players
// from every country join Sanaa online; country + language are
// chosen at entry, saved on the account, and shown with the name
// above every real player's head. No fake players.
const COUNTRIES = [
  ['YE','اليمن','Yemen','🇾🇪'],['SA','السعودية','Saudi Arabia','🇸🇦'],['EG','مصر','Egypt','🇪🇬'],
  ['JO','الأردن','Jordan','🇯🇴'],['IQ','العراق','Iraq','🇮🇶'],['SY','سوريا','Syria','🇸🇾'],
  ['PS','فلسطين','Palestine','🇵🇸'],['LB','لبنان','Lebanon','🇱🇧'],['KW','الكويت','Kuwait','🇰🇼'],
  ['QA','قطر','Qatar','🇶🇦'],['AE','الإمارات','UAE','🇦🇪'],['OM','عُمان','Oman','🇴🇲'],
  ['BH','البحرين','Bahrain','🇧🇭'],['MA','المغرب','Morocco','🇲🇦'],['DZ','الجزائر','Algeria','🇩🇿'],
  ['TN','تونس','Tunisia','🇹🇳'],['LY','ليبيا','Libya','🇱🇾'],['SD','السودان','Sudan','🇸🇩'],
  ['TR','تركيا','Turkey','🇹🇷'],['US','أمريكا','USA','🇺🇸'],['GB','بريطانيا','UK','🇬🇧'],
  ['DE','ألمانيا','Germany','🇩🇪'],['FR','فرنسا','France','🇫🇷'],['IN','الهند','India','🇮🇳'],
  ['PK','باكستان','Pakistan','🇵🇰'],['ID','إندونيسيا','Indonesia','🇮🇩'],['MY','ماليزيا','Malaysia','🇲🇾'],
  ['CN','الصين','China','🇨🇳'],['JP','اليابان','Japan','🇯🇵'],['BR','البرازيل','Brazil','🇧🇷'],
  ['XX','أخرى','Other','🌍']];
function countryOf(code) { return COUNTRIES.find(c => c[0] === String(code || '').toUpperCase()) || COUNTRIES[0]; }
function cleanLang(v) { return v === 'en' ? 'en' : 'ar'; }
const FACTIONS = ['مدني', 'شرطة', 'مرور', 'جيش', 'قوات خاصة', 'عصابة', 'وزارة الداخلية', 'ديوان الحاكم', 'سائقين', 'مستشفى', 'تمريض', 'ميكانيكي'];
// 1.114.0 Mohammed: "لا أحد يقدر ينضم ال أي فصيله لزم ارتبه
// العليا تضيفه" (online only) + ranks to جنرال/قائد. Server-
// authoritative: joining a faction is a REQUEST; only a high
// rank (rank >= 3) of that faction can approve it, and a high
// rank promotes those below. Founder seed: if FOUNDER_USERNAME
// is set, only that account can found a faction as its جنرال;
// otherwise the first requester founds an leaderless faction.
const RANK_XP = [0, 200, 500, 1000, 1800, 2800, 4200];
const RANK_NAMES = {
  'شرطة': ['جندي شرطة','عريف شرطة','رقيب شرطة','ملازم شرطة','نقيب شرطة','عقيد شرطة','جنرال الشرطة'],
  'جيش': ['جندي','عريف','رقيب','ملازم','نقيب','عقيد','جنرال الجيش'],
  'قوات خاصة': ['جندي قوات خاصة','عريف قوات خاصة','رقيب قوات خاصة','ملازم قوات خاصة','نقيب قوات خاصة','عقيد قوات خاصة','جنرال القوات الخاصة'],
  'مرور': ['جندي مرور','عريف مرور','رقيب مرور','ملازم مرور','نقيب مرور','عقيد مرور','جنرال المرور'],
  'عصابة': ['عضو عصابة','عضو موثوق','مسؤول حي','نائب زعيم','زعيم عصابة','زعيم كبير','قائد العصابة'],
  'وزارة الداخلية': ['موظف','موظف أول','مشرف','رئيس قسم','مدير إدارة','وكيل وزارة','وزير الداخلية'],
  'ديوان الحاكم': ['موظف ديوان','موظف أول','مشرف ديوان','رئيس قسم','مدير ديوان','مستشار الحاكم','قائد الديوان'],
  'سائقين': ['سائق','سائق خبرة','سائق أول','مشرف خط','مدير نقل','رئيس السائقين','قائد النقل'],
  'مستشفى': ['طبيب متدرب','طبيب','طبيب أول','أخصائي','استشاري','نائب رئيس الأطباء','رئيس الأطباء'],
  // 1.116.0 Mohammed: "وا أي أي ممرض يقدر يبيع علج" + "وا في
  // داره يستلم منه الدويه كل 5ثواني" — nurse faction, ranks to
  // رئيس تمريض; in his hospital department he receives medicine
  // stock +1 every 5s and sells treatment to a nearby REAL
  // player, server-authoritative. Roleplay: live your role.
  'تمريض': ['ممرض متدرب','ممرض','ممرض أول','مشرف تمريض','نائب رئيس تمريض','رئيس تمريض','رئيس تمريض'],
  // 1.121.0 Mohammed: mechanic repairs any car; every car pays
  // money + account XP; account level MAX 50.
  'ميكانيكي': ['ميكانيكي متدرب','ميكانيكي','ميكانيكي أول','فني صيانة','مشرف ورشة','رئيس ميكانيكيين','قائد الورشة'],
};
const MAX_ACCOUNT_LEVEL = 50;
function xpNeed(level) { return 400 + (level - 1) * 200; }
function xpForMaxLevel() { let t = 0; for (let l = 1; l < MAX_ACCOUNT_LEVEL; l++) t += xpNeed(l); return t; }
function accountLevel(a) {
  let level = 1, rem = Math.max(0, Number(a && a.xp) || 0);
  while (level < MAX_ACCOUNT_LEVEL && rem >= xpNeed(level)) { rem -= xpNeed(level); level++; }
  return Math.min(level, MAX_ACCOUNT_LEVEL);
}
function gainAccountXp(a, amount) {
  if (!a) return 0;
  a.xp = Math.min(Math.max(0, Number(a.xp) || 0) + amount, xpForMaxLevel());
  return accountLevel(a);
}
const FOUNDER_USERNAME = String(process.env.FOUNDER_USERNAME || '').trim().toLowerCase();
function rankXpOf(account, faction) {
  return Math.max(0, Number(account && account.rankXp && account.rankXp[faction]) || 0);
}
function rankOf(account, faction) {
  if (!RANK_NAMES[faction]) return 0;
  const xp = rankXpOf(account, faction); let r = 0;
  RANK_XP.forEach((need, i) => { if (xp >= need) r = i; });
  return Math.min(r, RANK_NAMES[faction].length - 1);
}
function rankName(account, faction) {
  return RANK_NAMES[faction] ? RANK_NAMES[faction][rankOf(account, faction)] : '';
}
// قدرات الرتب: مكافأة مهام أكبر مع الرتبة، والرتبة العليا (>=3)
// تقبل طلبات الانضمام وترقّي من تحتها، والطبيب يعالج القريبين
// وعلاجُه أقوى كلما علت رتبته.
function rankAbilities(account, faction) {
  const r = rankOf(account, faction);
  if (!RANK_NAMES[faction]) return [];
  const out = ['مكافأة مهام +' + (r * 10) + '%'];
  if (r >= 3) out.push('قبول طلبات الانضمام للفصيلة', 'ترقية من هو أدنى منك');
  if (faction === 'مستشفى') out.push('علاج لاعب حقيقي قريب (+' + (20 + r * 10) + ' صحة)');
  if (faction === 'تمريض') out.push('بيع علاج للاعب حقيقي قريب بـ ' + (500 + r * 100) + ' ريال، مخزون يستلمه في قسمه كل 5 ثوانٍ حتى ' + (10 + r * 5));
  if (faction === 'ميكانيكي') out.push('تصليح سيارة لاعب حقيقي قريب إلى 100٪ — على كل سيارة فلوس وXP يرفع مستوى حسابك لحد ' + MAX_ACCOUNT_LEVEL);
  if (r >= 6) out.push('قائد الفصيلة');
  return out;
}
function factionHasLeader(faction) {
  return Object.values(accounts).some(a => a.faction === faction && rankOf(a, faction) >= 3);
}
const JAIL_MS = Math.max(1000, Number(process.env.JAIL_MS) || 120000);
// Mohammed: "الغي السجن علا اسرعه" + "تعدي سرعت80سوي مخلفه مو سجن"
// — over 80 كم/س is a MONEY fine only, never jail.
const SPEED_LIMIT_KMH = 80;
function isSpeedingCase(msg) {
  const kmh = Number(msg && msg.speedKmh);
  const reason = String((msg && msg.reason) || '');
  return (Number.isFinite(kmh) && kmh > SPEED_LIMIT_KMH)
    || /سرعة|speed/i.test(reason);
}
function speedingFine(msg) {
  const kmh = Number(msg && msg.speedKmh);
  if (Number.isFinite(kmh) && kmh > SPEED_LIMIT_KMH)
    return 300 + Math.round(kmh - SPEED_LIMIT_KMH) * 20;
  return Math.round(clamp(msg && msg.amount, 100, 50000)) || 5000;
}
const JAIL = { x: 230, y: 700 };
const HOSPITAL = { x: 1120, y: 300 };
// Mohammed: "إدا شخص قتلني سوي مده 10ثوني وا انطقل ال المشفا"
// + "الطبا يقدر يعالج وا ينعش": dead 10s, then hospital; a doctor
// can revive a nearby dead player before the 10s end. Jail rule
// stays: a prisoner who dies wakes in his cell, sentence intact.
const DEATH_MS = Math.max(1000, Number(process.env.DEATH_MS) || 10000);
const MEDICINE_MS = Math.max(250, Number(process.env.MEDICINE_MS) || 5000); // nurse stock every 5s in his department
const MEDICINE_RANGE = 260; // nurse sells to a nearby real player
function medicineCap(account) { return 10 + rankOf(account, 'تمريض') * 5; }
function medicinePrice(account) { return 500 + rankOf(account, 'تمريض') * 100; }
const MAX_PAYLOAD = 65536; // يكفي لرسائل إشارة WebRTC (SDP/ICE)
const COLORS = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6', '#1abc9c', '#e67e22', '#fd79a8'];
const CHAT_RANGE = 84;   // 1.126.0 ~60 game metres (APK scale 1.4)   // دردشة «قريب» تصل من حولك فقط
const VOICE_RANGE = 63;  // 1.126.0 ~45 game metres  // الميكروفون القرباني: من يسمعك ومن تسمعه
const MISSION_POINTS = [
  { label: 'باب اليمن', x: 800, y: 470 }, { label: 'مقر الشرطة', x: 260, y: 640 },
  { label: 'الميناء', x: 1350, y: 660 }, { label: 'المطار', x: 1350, y: 320 },
  { label: 'ديوان الحاكم', x: 260, y: 320 }, { label: 'السوق', x: 800, y: 210 },
  { label: 'حي حدة', x: 480, y: 830 }, { label: 'شارع الستين', x: 1120, y: 830 },
];
// Mohammed removed the delivery mission: online work is done IN
// PLACE at its point (service/cleaning/guard duty), never a parcel.
const MISSION_TITLES = ['خدمة مواطنين', 'تنظيف الساحة', 'حراسة الموقع',
  'صيانة وترتيب', 'تنظيم المرور', 'مساعدة الزوار', 'وردية عمل', 'ترتيب الرفوف'];
const SERVER_STARTED_AT = Date.now();
const MAX_PLAYERS = 200; // efficient cap for the free 512MB host

const players = new Map(); // id -> {id,name,faction,x,y,dir,color,ws}
let nextId = 1;

/* ===== خادم لمحة — الحفظ الخارجي المجاني =====
   Mohammed chose: stay free and move data outside Render, then asked
   for our own internet server program ("خادم لمحة") that Lamha,
   complaints, admin and the game all run on. Render's free disk is
   ephemeral, so when these env vars are set the whole server state
   (game accounts + sessions, faction state, Lamha users/posts/
   messages/support/complaints/moderation/bans/sessions/owner claims)
   is snapshotted to S3-compatible object storage outside Render and
   video files are uploaded there too; a redeploy then restores from
   outside instead of starting empty. Works with Neon Object Storage
   (free 5GB/project, no card) or Backblaze B2 (first 10GB free, no
   card for a private bucket). Cloudflare R2 also works technically
   but needs a payment method to activate, so it is not the guide's
   recommendation. Secrets live ONLY in Render env vars — never in
   code, APKs or GitHub. Without the vars the server runs exactly as
   before on local files. */
const EXTERNAL_TEST_DIR = String(process.env.LAMHA_EXTERNAL_STORAGE_TEST_DIR || '').trim();
const EXTERNAL_ENDPOINT = String(process.env.LAMHA_EXTERNAL_STORAGE_ENDPOINT || '').trim().replace(/\/+$/, '');
const EXTERNAL_REGION = String(process.env.LAMHA_EXTERNAL_STORAGE_REGION || 'us-east-1').trim() || 'us-east-1';
const EXTERNAL_BUCKET = String(process.env.LAMHA_EXTERNAL_STORAGE_BUCKET || '').trim();
const EXTERNAL_ACCESS_KEY = String(process.env.LAMHA_EXTERNAL_STORAGE_ACCESS_KEY_ID || '').trim();
const EXTERNAL_SECRET_KEY = String(process.env.LAMHA_EXTERNAL_STORAGE_SECRET_ACCESS_KEY || '').trim();
const EXTERNAL_PREFIX = (String(process.env.LAMHA_EXTERNAL_STORAGE_PREFIX || 'lamha-server').trim() || 'lamha-server').replace(/^\/+|\/+$/g, '');
const EXTERNAL_RESTORE_KEY = String(process.env.LAMHA_EXTERNAL_RESTORE_KEY || '').trim();
const EXTERNAL_STATE_MAX_BYTES = Math.max(1024 * 1024, Number(process.env.LAMHA_EXTERNAL_STATE_MAX_BYTES) || 64 * 1024 * 1024);
const externalConfigured = !!EXTERNAL_TEST_DIR
  || !!(EXTERNAL_ENDPOINT && EXTERNAL_BUCKET && EXTERNAL_ACCESS_KEY && EXTERNAL_SECRET_KEY);
const externalStatus = {
  configured: externalConfigured,
  ready: false,
  blocked: false,
  pending: false,
  revision: 0,
  savedAt: null,
  loadedAt: null,
  lastError: null,
  lastBackupDate: null,
};
let externalDirty = false;
let externalFlushing = null;
let externalTimer = null;
let externalRetryTimer = null;

function externalKey(name) { return EXTERNAL_PREFIX + '/' + name; }
function externalSafeError(e) {
  const msg = String((e && e.message) || e || 'external storage error')
    .replace(/https?:\/\/[^\s]+/g, '[endpoint]').slice(0, 240);
  return msg;
}
function externalTestPath(key) {
  const p = path.normalize(path.join(EXTERNAL_TEST_DIR, key));
  if (!p.startsWith(path.normalize(EXTERNAL_TEST_DIR))) throw new Error('bad external key');
  return p;
}
function s3EncodeSegment(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}
function externalS3Request(method, key, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(EXTERNAL_ENDPOINT + '/' + s3EncodeSegment(EXTERNAL_BUCKET) + '/'
      + key.split('/').map(s3EncodeSegment).join('/')); }
    catch (e) { return reject(new Error('رابط التخزين الخارجي غير صحيح')); }
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = opts.body ? crypto.createHash('sha256').update(opts.body).digest('hex')
      : 'UNSIGNED-PAYLOAD';
    const headers = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    if (opts.range) headers.range = opts.range;
    const signedHeaders = Object.keys(headers).sort().join(';');
    const canonicalHeaders = Object.keys(headers).sort()
      .map(k => k + ':' + String(headers[k]).trim() + '\n').join('');
    const canonicalRequest = [method, url.pathname, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const scope = dateStamp + '/' + EXTERNAL_REGION + '/s3/aws4_request';
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope,
      crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
    const hmac = (k, v) => crypto.createHmac('sha256', k).update(v).digest();
    const signingKey = hmac(hmac(hmac(hmac('AWS4' + EXTERNAL_SECRET_KEY, dateStamp), EXTERNAL_REGION), 's3'), 'aws4_request');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
    headers.Authorization = 'AWS4-HMAC-SHA256 Credential=' + EXTERNAL_ACCESS_KEY + '/' + scope
      + ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
    if (opts.contentType) headers['Content-Type'] = opts.contentType;
    if (opts.contentLength != null) headers['Content-Length'] = opts.contentLength;
    const lib = url.protocol === 'http:' ? http : https;
    const req = lib.request(url, { method, headers, timeout: opts.timeout || 120000 }, res => {
      if (opts.stream) return resolve({ status: res.statusCode, headers: res.headers, stream: res });
      const chunks = []; let size = 0;
      res.on('data', c => { size += c.length; if (size <= EXTERNAL_STATE_MAX_BYTES + 1024 * 1024) chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('انتهت مهلة التخزين الخارجي')));
    req.on('error', reject);
    if (opts.bodyFile) {
      const rs = fs.createReadStream(opts.bodyFile);
      rs.on('error', e => { req.destroy(); reject(e); });
      rs.pipe(req);
    } else req.end(opts.body || undefined);
  });
}
async function externalPutBuffer(key, buf, contentType) {
  if (EXTERNAL_TEST_DIR) {
    const p = externalTestPath(key);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, buf, { mode: 0o600 });
    fs.renameSync(tmp, p);
    return;
  }
  const r = await externalS3Request('PUT', key, { body: buf, contentType: contentType || 'application/octet-stream', contentLength: buf.length });
  if (r.status < 200 || r.status >= 300) throw new Error('external PUT failed HTTP ' + r.status);
}
async function externalPutFile(key, file, contentType, size) {
  if (EXTERNAL_TEST_DIR) {
    const p = externalTestPath(key);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = p + '.tmp-' + process.pid;
    fs.copyFileSync(file, tmp);
    fs.renameSync(tmp, p);
    return;
  }
  const r = await externalS3Request('PUT', key, { bodyFile: file, contentType: contentType || 'application/octet-stream', contentLength: size, timeout: 600000 });
  if (r.status < 200 || r.status >= 300) throw new Error('external media PUT failed HTTP ' + r.status);
}
async function externalGetBuffer(key) {
  if (EXTERNAL_TEST_DIR) {
    try { return fs.readFileSync(externalTestPath(key)); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  const r = await externalS3Request('GET', key, {});
  if (r.status === 404) return null;
  if (r.status < 200 || r.status >= 300) throw new Error('external GET failed HTTP ' + r.status);
  return r.body;
}
async function externalDelete(key) {
  if (!externalConfigured || !key) return;
  if (EXTERNAL_TEST_DIR) {
    try { fs.unlinkSync(externalTestPath(key)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    return;
  }
  const r = await externalS3Request('DELETE', key, {});
  if (r.status >= 400 && r.status !== 404) throw new Error('external DELETE failed HTTP ' + r.status);
}
function externalDeleteLater(key) {
  if (!externalConfigured || !key) return;
  externalDelete(key).catch(e => {
    externalStatus.lastError = externalSafeError(e);
    console.error('[external] delete failed:', externalStatus.lastError);
  });
}
async function externalGetStream(key, range) {
  if (EXTERNAL_TEST_DIR) {
    const p = externalTestPath(key);
    let stat; try { stat = fs.statSync(p); } catch (e) { return { status: 404, headers: {}, stream: null }; }
    let start = 0, end = stat.size - 1, status = 200;
    const m = String(range || '').match(/^bytes=(\d*)-(\d*)$/);
    if (m && (m[1] || m[2])) {
      start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
      end = m[1] && m[2] ? Number(m[2]) : stat.size - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size)
        return { status: 416, headers: { 'content-range': 'bytes */' + stat.size }, stream: null };
      end = Math.min(end, stat.size - 1); status = 206;
    }
    return { status, headers: { 'content-length': String(end - start + 1),
      ...(status === 206 ? { 'content-range': `bytes ${start}-${end}/${stat.size}` } : {}) },
      stream: fs.createReadStream(p, { start, end }) };
  }
  return externalS3Request('GET', key, { stream: true, range: range || undefined, timeout: 600000 });
}
function externalSnapshotPayload() {
  return {
    format: 'lamha-server-state', version: 1,
    revision: externalStatus.revision + 1,
    savedAt: new Date().toISOString(),
    accounts, factionState,
    gameSessions: [...sessions.entries()],
    lamha,
    // محمد: «لزم يكون مسح أطلب ال من اشخص مو طلقاي» — منتجات
    // وطلبات روز كيدز في الحفظ الخارجي نفسه، فإعادة نشر الخادم
    // المجاني لا تمسحها؛ المسح بيد محمد أو صاحب الطلب بس.
    roseKids: roseKids.snapshot(),
  };
}
async function flushExternalState() {
  if (!externalConfigured || externalStatus.blocked) return false;
  if (externalFlushing) return externalFlushing;
  externalFlushing = (async () => {
    while (externalDirty) {
      externalDirty = false;
      externalStatus.pending = true;
      try {
        const payload = externalSnapshotPayload();
        const data = JSON.stringify(payload);
        const wrapper = JSON.stringify({
          checksum: crypto.createHash('sha256').update(data).digest('hex'), data: payload,
        });
        const buf = Buffer.from(wrapper, 'utf8');
        if (buf.length > EXTERNAL_STATE_MAX_BYTES)
          throw new Error('حالة الخادم أكبر من حد الحفظ الخارجي الآمن (' + Math.round(EXTERNAL_STATE_MAX_BYTES / 1048576) + 'MB)، ما انحفظت خارجيًا');
        const today = new Date().toISOString().slice(0, 10);
        if (externalStatus.lastBackupDate !== today) {
          await externalPutBuffer(externalKey('backups/state-' + today + '.json'), buf, 'application/json');
          externalStatus.lastBackupDate = today;
        }
        await externalPutBuffer(externalKey('state/current.json'), buf, 'application/json');
        externalStatus.revision = payload.revision;
        externalStatus.savedAt = payload.savedAt;
        externalStatus.ready = true;
        externalStatus.lastError = null;
      } catch (e) {
        externalDirty = true;
        externalStatus.lastError = externalSafeError(e);
        console.error('[external] state save failed (local copy kept, will retry):', externalStatus.lastError);
        if (externalRetryTimer) clearTimeout(externalRetryTimer);
        externalRetryTimer = setTimeout(() => { flushExternalState().catch(() => {}); }, 30000);
        externalRetryTimer.unref?.();
        break;
      } finally {
        externalStatus.pending = externalDirty;
      }
    }
    return !externalDirty;
  })();
  try { return await externalFlushing; }
  finally { externalFlushing = null; externalStatus.pending = externalDirty; }
}
function scheduleExternalSave() {
  if (!externalConfigured || externalStatus.blocked) return;
  externalDirty = true;
  externalStatus.pending = true;
  if (externalTimer) clearTimeout(externalTimer);
  externalTimer = setTimeout(() => { flushExternalState().catch(() => {}); }, 300);
  externalTimer.unref?.();
}
roseKids.setOnChange(scheduleExternalSave);
function externalStateCounts(s) {
  if (!s) return 0;
  return Object.keys(s.accounts || {}).length
    + Object.keys((s.lamha && s.lamha.users) || {}).length
    + (((s.lamha && s.lamha.posts) || []).length)
    + (((s.lamha && s.lamha.supportTickets) || []).length)
    + (((s.roseKids && s.roseKids.products) || []).length)
    + (((s.roseKids && s.roseKids.orders) || []).length)
    + (((s.roseKids && s.roseKids.conversations) || []).length);
}
function applyExternalState(s) {
  accounts = (s.accounts && typeof s.accounts === 'object') ? s.accounts : {};
  factionState = (s.factionState && s.factionState.factions) ? s.factionState : { factions: {} };
  sessions.clear();
  for (const [k, v] of (Array.isArray(s.gameSessions) ? s.gameSessions : []))
    if (v && v.expiresAt > Date.now()) sessions.set(k, v);
  lamha = (s.lamha && s.lamha.users && Array.isArray(s.lamha.posts)) ? s.lamha
    : { users: {}, posts: [], messages: [], supportTickets: [], supportOwnerHash: '', adminOwnerHash: '', moderationLog: [], moderationSettings: { enabled: true, autoBan: true }, sessions: {} };
  if (!Array.isArray(lamha.messages)) lamha.messages = [];
  if (!Array.isArray(lamha.supportTickets)) lamha.supportTickets = [];
  if (!Array.isArray(lamha.moderationLog)) lamha.moderationLog = [];
if (!Array.isArray(lamha.liveHistory)) lamha.liveHistory = [];
if (!Array.isArray(lamha.liveHistory)) lamha.liveHistory = [];
  if (s.roseKids) roseKids.restore(s.roseKids);
  if (!lamha.sessions || typeof lamha.sessions !== 'object') lamha.sessions = {};
  lamhaSessions.clear();
  for (const [k, v] of Object.entries(lamha.sessions)) lamhaSessions.set(k, v);
  externalStatus.revision = Number(s.revision) || 0;
}
async function migrateLocalMediaToExternal() {
  if (!externalConfigured || externalStatus.blocked) return;
  let changed = false;
  for (const p of lamha.posts) {
    if (!p.mediaFile || p.mediaKey) continue;
    const file = path.join(LAMHA_MEDIA_DIR, path.basename(p.mediaFile));
    if (!fs.existsSync(file)) continue;
    try {
      const key = externalKey('media/' + path.basename(p.mediaFile));
      await externalPutFile(key, file, p.mediaType || 'video/mp4', fs.statSync(file).size);
      p.mediaKey = key; changed = true;
    } catch (e) {
      externalStatus.lastError = externalSafeError(e);
      console.error('[external] media migration failed:', externalStatus.lastError);
    }
  }
  if (changed) { saveLamha(); await flushExternalState(); }
}
async function externalInit() {
  if (!externalConfigured) return;
  try {
    const key = EXTERNAL_RESTORE_KEY || externalKey('state/current.json');
    const buf = await externalGetBuffer(key);
    if (!buf) {
      // First setup: migrate whatever the current Render disk holds.
      externalStatus.ready = true;
      externalDirty = true;
      await migrateLocalMediaToExternal();
      await flushExternalState();
      console.log('[external] migrated current local state to external storage');
      return;
    }
    const wrapper = JSON.parse(buf.toString('utf8'));
    const dataText = JSON.stringify(wrapper.data);
    const checksum = crypto.createHash('sha256').update(dataText).digest('hex');
    if (!wrapper.data || wrapper.data.format !== 'lamha-server-state' || checksum !== wrapper.checksum)
      throw new Error('النسخة الخارجية غير سليمة، ما استبدلنا البيانات الحالية');
    const localSnapshot = { accounts, lamha, roseKids: roseKids.snapshot() };
    if (externalStateCounts(localSnapshot) > 0 && externalStateCounts(wrapper.data) === 0) {
      externalStatus.ready = true;
      externalDirty = true;
      await migrateLocalMediaToExternal();
      await flushExternalState();
      console.log('[external] external state was empty; migrated local state instead');
      return;
    }
    if (externalStateCounts(localSnapshot) > 0) {
      // Never silently discard a differing local disk: keep a copy outside.
      try {
        const localPayload = externalSnapshotPayload();
        const localData = JSON.stringify(localPayload);
        await externalPutBuffer(externalKey('backups/local-before-restore-' + Date.now() + '.json'),
          Buffer.from(JSON.stringify({ checksum: crypto.createHash('sha256').update(localData).digest('hex'), data: localPayload }), 'utf8'),
          'application/json');
      } catch (e) { console.error('[external] local backup before restore failed:', externalSafeError(e)); }
    }
    applyExternalState(wrapper.data);
    externalStatus.ready = true;
    externalStatus.loadedAt = new Date().toISOString();
    externalStatus.savedAt = wrapper.data.savedAt || null;
    externalStatus.lastError = null;
    saveAccounts(); saveFactionState(); saveLamha();
    await migrateLocalMediaToExternal();
    await flushExternalState();
    console.log('[external] restored server state from external storage, revision ' + externalStatus.revision);
  } catch (e) {
    // Honest failure: run on local files, do NOT overwrite the outside
    // copy we could not read. Fix env vars and restart to retry.
    externalStatus.blocked = true;
    externalStatus.ready = false;
    externalStatus.lastError = externalSafeError(e);
    console.error('[external] init failed; running on local disk only, external copy untouched:', externalStatus.lastError);
  }
}
function externalHealth() {
  return {
    lamhaServer: 'خادم لمحة', lamhaServerVersion: '1.0.0',
    externalStorageConfigured: externalStatus.configured,
    externalStorageReady: externalStatus.ready,
    externalStorageBlocked: externalStatus.blocked,
    externalStoragePending: externalStatus.pending,
    externalStateRevision: externalStatus.revision,
    externalStateSavedAt: externalStatus.savedAt,
    externalStateLoadedAt: externalStatus.loadedAt,
    externalStorageError: externalStatus.lastError,
    lamhaExternalPersistence: externalStatus.configured && externalStatus.ready && !externalStatus.blocked,
    roseKidsExternalPersistence: externalStatus.configured && externalStatus.ready && !externalStatus.blocked,
    roseKidsNoAutoDelete: true,
  };
}


// --- Accounts (required: no entry without an account) ---
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || path.join(__dirname, 'data', 'accounts.json');
const SESSION_COOKIE = 'sanaa_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const sessions = new Map(); // sha256(token) -> {usernameKey, expiresAt}
const authAttempts = new Map(); // ip -> {count, resetAt}
let accounts = {};
try { accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) || {}; } catch (e) { accounts = {}; }
function saveAccounts() {
  fs.mkdirSync(path.dirname(ACCOUNTS_FILE), { recursive: true });
  const tmp = ACCOUNTS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(accounts, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, ACCOUNTS_FILE);
  try { fs.chmodSync(ACCOUNTS_FILE, 0o600); } catch (e) {}
  scheduleExternalSave();
}
// Mohammed: "وا كل ثلات أشهر يتم اختيار قائد أي فصيله من انضم
// تلقاي" — every 3 months the server automatically chooses each
// faction's leader FROM ITS JOINED MEMBERS: highest rank, then most
// rank XP, then earliest joined. The winner takes the top rank
// (جنرال/قائد/رئيس الأطباء); any previous top-rank member drops one
// rank so each faction has exactly one leader. Last/next election
// dates persist per faction in data/faction-state.json beside the
// accounts file. Checked on startup (catches up after sleep/reboot)
// and hourly after that. LEADER_TERM_MS overrides the 3-month term
// for tests only.
const LEADER_TERM_MS = Number(process.env.LEADER_TERM_MS) || 0;
const LEADER_CHECK_MS = Math.max(250, Number(process.env.LEADER_CHECK_MS) || 3600000);
const FACTION_STATE_FILE = process.env.FACTION_STATE_FILE
  || path.join(path.dirname(ACCOUNTS_FILE), 'faction-state.json');
let factionState = { factions: {} };
try {
  const parsed = JSON.parse(fs.readFileSync(FACTION_STATE_FILE, 'utf8'));
  if (parsed && parsed.factions) factionState = parsed;
} catch (e) { factionState = { factions: {} }; }
function saveFactionState() {
  fs.mkdirSync(path.dirname(FACTION_STATE_FILE), { recursive: true });
  const tmp = FACTION_STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(factionState, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FACTION_STATE_FILE);
  try { fs.chmodSync(FACTION_STATE_FILE, 0o600); } catch (e) {}
  scheduleExternalSave();
}
function addLeaderTerm(date) {
  if (LEADER_TERM_MS > 0) return new Date(date.getTime() + LEADER_TERM_MS);
  const d = new Date(date); d.setMonth(d.getMonth() + 3); return d;
}
function factionMembers(faction) {
  return Object.values(accounts).filter(a => a && a.faction === faction);
}
function joinedAtMs(a) {
  const t = Date.parse((a && (a.factionJoinedAt || a.createdAt)) || '');
  return isNaN(t) ? 0 : t;
}
function chooseFactionLeader(faction) {
  const members = factionMembers(faction);
  if (!members.length) return null;
  return members.slice().sort((x, y) =>
    rankOf(y, faction) - rankOf(x, faction)
    || rankXpOf(y, faction) - rankXpOf(x, faction)
    || joinedAtMs(x) - joinedAtMs(y)
    || String(x.username).localeCompare(String(y.username)))[0];
}
function runFactionElection(faction, now) {
  now = now || new Date();
  const winner = chooseFactionLeader(faction);
  if (!winner) return null;
  for (const m of factionMembers(faction)) {
    m.rankXp = m.rankXp || {};
    if (m !== winner && rankOf(m, faction) >= 6) m.rankXp[faction] = RANK_XP[5];
  }
  winner.rankXp = winner.rankXp || {};
  winner.rankXp[faction] = Math.max(rankXpOf(winner, faction), RANK_XP[6]);
  const next = addLeaderTerm(now);
  factionState.factions[faction] = { leader: winner.username,
    lastElectionAt: now.toISOString(), nextElectionAt: next.toISOString() };
  saveAccounts(); saveFactionState();
  const ev = { type: 'factionLeader', faction, leader: winner.username,
    rank: rankName(winner, faction), lastElectionAt: now.toISOString(),
    nextElectionAt: next.toISOString() };
  broadcast(ev); broadcastPlayers();
  console.log(`[*] قائد ${faction} الجديد تلقائيًا: ${winner.username} (${ev.rank}) — الاختيار التالي ${ev.nextElectionAt}`);
  return ev;
}
function checkFactionElections(now) {
  now = now || new Date();
  let changed = false;
  for (const faction of Object.keys(RANK_NAMES)) {
    if (!factionMembers(faction).length) continue;
    const st = factionState.factions[faction];
    if (!st || !st.lastElectionAt) {
      // First sight of this faction: current top member is leader and
      // his 3-month term starts now.
      const leader = chooseFactionLeader(faction);
      factionState.factions[faction] = { leader: leader ? leader.username : null,
        lastElectionAt: now.toISOString(), nextElectionAt: addLeaderTerm(now).toISOString() };
      changed = true; continue;
    }
    const due = st.nextElectionAt ? Date.parse(st.nextElectionAt)
      : addLeaderTerm(new Date(st.lastElectionAt)).getTime();
    if (!isNaN(due) && now.getTime() >= due) runFactionElection(faction, now);
  }
  if (changed) saveFactionState();
}
function factionLeaders() {
  const out = {};
  for (const faction of Object.keys(RANK_NAMES)) {
    const st = factionState.factions[faction];
    if (st && st.leader) out[faction] = { leader: st.leader,
      lastElectionAt: st.lastElectionAt || null, nextElectionAt: st.nextElectionAt || null };
  }
  return out;
}
setInterval(() => checkFactionElections(), LEADER_CHECK_MS).unref?.();
function usernameKey(u) { return String(u || '').trim().toLowerCase(); }
function validEmail(e) { return /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(String(e || '').trim()); }
function accountByEmail(email) {
  const k = usernameKey(email);
  return Object.values(accounts).find(a => a.email && usernameKey(a.email) === k) || null;
}
function validUsername(u) { return /^[\p{L}\p{N}_-]{3,24}$/u.test(String(u || '').trim()); }
function hashPassword(password, salt) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? reject(e) : resolve(k)));
}
async function makePasswordRecord(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await hashPassword(password, salt)).toString('hex');
  return { salt, hash, algo: 'scrypt' };
}
async function verifyPassword(password, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const got = await hashPassword(password, rec.salt);
  const want = Buffer.from(rec.hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function sessionAccount(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const s = sessions.get(key);
  if (!s || s.expiresAt < Date.now()) { sessions.delete(key); return null; }
  return accounts[s.usernameKey] || null;
}
function isHttps(req) {
  return req.socket.encrypted || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
function sessionCookie(req, token, maxAgeSec) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}` +
    (isHttps(req) ? '; Secure' : '');
}
function startSession(req, res, usernameKeyValue) {
  const token = crypto.randomBytes(32).toString('base64url');
  const key = crypto.createHash('sha256').update(token).digest('hex');
  sessions.set(key, { usernameKey: usernameKeyValue, expiresAt: Date.now() + SESSION_MS });
  scheduleExternalSave();
  res.setHeader('Set-Cookie', sessionCookie(req, token, Math.floor(SESSION_MS / 1000)));
}
function publicAccount(a) {
  return { username: a.username, email: a.email || null, faction: a.faction, country: countryOf(a.country)[0], language: cleanLang(a.language),
    rank: rankName(a, a.faction), abilities: rankAbilities(a, a.faction), rankXp: a.rankXp || {}, joinRequest: a.joinRequest || null,
    factionLeader: (factionState.factions[a.faction] || {}).leader || null,
    nextLeaderElectionAt: (factionState.factions[a.faction] || {}).nextElectionAt || null,
    money: a.money, debt: a.debt, fines: a.fines,
    medicineStock: Math.max(0, Number(a.medicineStock) || 0), medicineSold: Math.max(0, Number(a.medicineSold) || 0),
    xp: Math.min(Math.max(0, Number(a.xp) || 0), xpForMaxLevel()), level: accountLevel(a), maxLevel: MAX_ACCOUNT_LEVEL,
    carCondition: Math.max(0, Math.min(100, Number(a.carCondition == null ? 100 : a.carCondition))),
    carsRepaired: Math.max(0, Number(a.carsRepaired) || 0), repairEarned: Math.max(0, Number(a.repairEarned) || 0),
    repairXpEarned: Math.max(0, Number(a.repairXpEarned) || 0) };
}
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(obj));
}
function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > (maxBytes || 4096)) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function authRateLimited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(); let r = authAttempts.get(ip);
  if (!r || r.resetAt < now) { r = { count: 0, resetAt: now + 10 * 60 * 1000 }; authAttempts.set(ip, r); }
  r.count += 1;
  return r.count > 30;
}
async function handleAuth(req, res, pathname) {
  if (pathname === '/api/me' && req.method === 'GET') {
    const a = sessionAccount(req);
    return a ? sendJson(res, 200, { ok: true, account: publicAccount(a) })
             : sendJson(res, 401, { ok: false, error: 'لازم تسجل دخول بحسابك أولًا' });
  }
  if (pathname === '/api/logout' && req.method === 'POST') {
    const token = parseCookies(req)[SESSION_COOKIE];
    if (token) { sessions.delete(crypto.createHash('sha256').update(token).digest('hex')); scheduleExternalSave(); }
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return sendJson(res, 200, { ok: true });
  }
  if ((pathname === '/api/register' || pathname === '/api/login') && req.method === 'POST') {
    if (authRateLimited(req)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة، انتظر شوي وحاول مرة ثانية' });
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const username = String(body.username || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    if (password.length < 6 || password.length > 72) return sendJson(res, 400, { ok: false, error: 'كلمة المرور 6 أحرف على الأقل' });
    if (pathname === '/api/register') {
      // الدخول لازم حساب بالبريد الإلكتروني (طلب محمد): لا حساب عشوائي بلا بريد.
      if (!validEmail(email)) return sendJson(res, 400, { ok: false, error: 'اكتب بريدًا إلكترونيًا صحيحًا' });
      if (!validUsername(username)) return sendJson(res, 400, { ok: false, error: 'اسم اللاعب من 3 إلى 24 حرفًا أو رقمًا' });
      const key = usernameKey(username);
      if (accounts[key]) return sendJson(res, 409, { ok: false, error: 'اسم اللاعب موجود، سجّل دخول أو اختر اسمًا ثانيًا' });
      if (accountByEmail(email)) return sendJson(res, 409, { ok: false, error: 'هذا البريد مسجل أصلًا، سجّل دخول به' });
      accounts[key] = { username, email, country: countryOf(body.country)[0], language: cleanLang(body.language), password: await makePasswordRecord(password),
        faction: 'مدني', rankXp: {}, joinRequest: null,
        money: 20000, debt: 0, fines: 0, medicineStock: 0, medicineSold: 0, xp: 0, carCondition: 100, carsRepaired: 0, repairEarned: 0, repairXpEarned: 0, createdAt: new Date().toISOString() };
      saveAccounts(); startSession(req, res, key);
      return sendJson(res, 201, { ok: true, account: publicAccount(accounts[key]) });
    }
    // تسجيل الدخول بالبريد الإلكتروني (أو اسم اللاعب للحسابات القديمة).
    const identifier = email || username;
    const a = validEmail(identifier) ? accountByEmail(identifier) : accounts[usernameKey(identifier)];
    if (!a || !(await verifyPassword(password, a.password)))
      return sendJson(res, 401, { ok: false, error: 'البريد الإلكتروني أو كلمة المرور خطأ' });
    const key = usernameKey(a.username);
    if (body.country) a.country = countryOf(body.country)[0];
    if (body.language) a.language = cleanLang(body.language);
    saveAccounts();
    startSession(req, res, key);
    return sendJson(res, 200, { ok: true, account: publicAccount(a) });
  }
  return sendJson(res, 404, { ok: false, error: 'not found' });
}
function persistPlayer(p) {
  const a = accounts[usernameKey(p.name)]; if (!a) return;
  a.faction = p.faction; a.country = countryOf(p.country)[0]; a.language = cleanLang(p.language); a.money = p.money; a.debt = p.debt; a.fines = p.fines;
  a.rankXp = a.rankXp || {}; a.joinRequest = a.joinRequest || null;
  a.medicineStock = Math.max(0, Number(p.medicineStock) || 0);
  a.medicineSold = Math.max(0, Number(p.medicineSold) || 0);
  a.xp = Math.min(Math.max(0, Number(p.xp == null ? a.xp : p.xp) || 0), xpForMaxLevel());
  a.carCondition = Math.max(0, Math.min(100, Number(p.carCondition == null ? 100 : p.carCondition)));
  a.carsRepaired = Math.max(0, Number(p.carsRepaired) || 0);
  a.repairEarned = Math.max(0, Number(p.repairEarned) || 0);
  a.repairXpEarned = Math.max(0, Number(p.repairXpEarned) || 0);
  saveAccounts();
}

// --- HTTP polling transport (fallback when a tunnel cannot forward WebSocket upgrades) ---
const pollSessions = new Map(); // pollId -> {id, account, queue, fake, lastSeen}
function removePlayer(id) {
  const p = players.get(id); if (!p) return;
  persistPlayer(p);
  players.delete(id);
  broadcast({ type: 'leave', id, name: p.name });
  broadcastPlayers();
  console.log(`[-] ${p.name} غادر (${players.size} متصل)`);
}
setInterval(() => {
  const now = Date.now();
  for (const [pollId, s] of pollSessions)
    if (now - s.lastSeen > 30000) { pollSessions.delete(pollId); removePlayer(s.id); }
}, 10000).unref?.();
async function handleGameApi(req, res, pathname, url) {
  const account = sessionAccount(req);
  if (!account) return sendJson(res, 401, { ok: false, error: 'لازم تسجل دخول بحسابك أولًا' });
  if (pathname === '/api/game/connect' && req.method === 'POST') {
    let body = {}; try { body = await readJsonBody(req); } catch (e) {}
    const id = nextId++;
    const fake = { isPoll: true, queue: [], destroy() { removePlayer(id); } };
    const pollId = crypto.randomBytes(24).toString('base64url');
    pollSessions.set(pollId, { id, account, queue: fake.queue, fake, lastSeen: Date.now() });
    handleMessage(id, fake, { type: 'join', faction: body.faction }, false, account);
    const messages = fake.queue.splice(0).map(t => JSON.parse(t));
    return sendJson(res, 200, { ok: true, pollId, messages });
  }
  let pollId = url.searchParams.get('pollId') || '';
  let body = null;
  if (req.method === 'POST') {
    try { body = await readJsonBody(req, 200000); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    pollId = body.pollId || pollId;
  }
  const s = pollSessions.get(pollId);
  if (!s || usernameKey(s.account.username) !== usernameKey(account.username))
    return sendJson(res, 404, { ok: false, error: 'جلسة لعب غير موجودة' });
  s.lastSeen = Date.now();
  if (pathname === '/api/game/poll' && req.method === 'GET') {
    const messages = s.queue.splice(0).map(t => JSON.parse(t));
    return sendJson(res, 200, { ok: true, messages });
  }
  if (pathname === '/api/game/send' && req.method === 'POST') {
    if (body.message && typeof body.message === 'object')
      handleMessage(s.id, s.fake, body.message, true, account);
    const messages = s.queue.splice(0).map(t => JSON.parse(t));
    return sendJson(res, 200, { ok: true, messages });
  }
  if (pathname === '/api/game/disconnect' && req.method === 'POST') {
    pollSessions.delete(pollId); removePlayer(s.id);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 404, { ok: false, error: 'not found' });
}

// --- لمحة: منصة فيديوهات قصيرة حقيقية (حسابات + منشورات يراها الناس) ---
// Mohammed: "اريد المنصات حقيقيه يرون منشوراتي" — real accounts and
// real posts on the same free Render service. HONEST LIMITS of the
// free tier: it sleeps after ~15 min idle (first open waits ~1 min),
// 512MB RAM, and its disk is EPHEMERAL — accounts/posts can be wiped
// when Render redeploys/restarts the service. Mohammed asked for the
// largest video the free server can take: video is STREAMED to an
// ephemeral file (never buffered/base64 in RAM or lamha.json) and
// streamed back with HTTP Range, so one video may be 100MiB while
// total stored Lamha media is pruned to 512MiB. Images stay <=3MiB
// and only the newest 200 posts are kept. The free Hobby bandwidth
// allowance is still only ~5GB/month outbound, so a 100MiB video
// watched in full ~50 times can exhaust the month.
const LAMHA_FILE = process.env.LAMHA_FILE || path.join(path.dirname(ACCOUNTS_FILE), 'lamha.json');
const LAMHA_MEDIA_DIR = process.env.LAMHA_MEDIA_DIR || path.join(path.dirname(LAMHA_FILE), 'lamha-media');
const LAMHA_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
const LAMHA_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const LAMHA_MEDIA_BUDGET_BYTES = Number(process.env.LAMHA_EXTERNAL_MEDIA_BUDGET_BYTES) > 0
  ? Number(process.env.LAMHA_EXTERNAL_MEDIA_BUDGET_BYTES)
  : (externalConfigured ? Math.floor(4.5 * 1024 * 1024 * 1024) : 512 * 1024 * 1024);
const LAMHA_VIDEO_TYPES = new Set(['video/mp4','video/webm','video/quicktime','video/3gpp','video/x-m4v','video/mpeg']);
let lamha = { users: {}, posts: [], messages: [], supportTickets: [], supportOwnerHash: '', adminOwnerHash: '', moderationLog: [], moderationSettings: { enabled: true, autoBan: true } };
try { const p = JSON.parse(fs.readFileSync(LAMHA_FILE, 'utf8')); if (p && p.users && Array.isArray(p.posts)) lamha = p; } catch (e) {}
if (!Array.isArray(lamha.messages)) lamha.messages = [];
if (!Array.isArray(lamha.supportTickets)) lamha.supportTickets = [];
if (typeof lamha.supportOwnerHash !== 'string') lamha.supportOwnerHash = '';
if (typeof lamha.adminOwnerHash !== 'string') lamha.adminOwnerHash = '';
if (!Array.isArray(lamha.moderationLog)) lamha.moderationLog = [];
if (!Array.isArray(lamha.liveHistory)) lamha.liveHistory = [];
if (!lamha.moderationSettings || typeof lamha.moderationSettings !== 'object') lamha.moderationSettings = { enabled: true, autoBan: true };
lamha.posts = lamha.posts.filter(p => !p.mediaFile || p.mediaKey || fs.existsSync(path.join(LAMHA_MEDIA_DIR, path.basename(p.mediaFile))));
/* Sessions persist (hashed) in lamha.json so a plain free-server
   restart keeps people logged in; a redeploy still wipes the whole
   ephemeral disk, and then the phone re-creates/logs in the same
   saved account automatically. Mohammed: "حساباتي اختفت". */
if (!lamha.sessions || typeof lamha.sessions !== 'object') lamha.sessions = {};
const lamhaSessions = new Map(Object.entries(lamha.sessions)); // sha256(token) -> handleKey
function lamhaSessionSet(token, hk) {
  const key = crypto.createHash('sha256').update(token).digest('hex');
  lamhaSessions.set(key, hk); lamha.sessions[key] = hk;
  const keys = Object.keys(lamha.sessions);
  if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) { delete lamha.sessions[k]; lamhaSessions.delete(k); }
}
function lamhaSessionRevokeHandle(handle) {
  const hk = usernameKey(handle);
  for (const [k, v] of lamhaSessions) if (v === hk) { lamhaSessions.delete(k); delete lamha.sessions[k]; }
}

/* Mohammed: "شوف ادعم وا المساعده تربطه بك انت وا اي مشكله تقوم
   با تحسينه" + "برسلك وانت ترد عليه وا تقوم با تحسينه". Support is
   linked to Mohammed's assistant (Muse): every problem becomes a real
   ticket with an id, a status and the assistant's reply, shown back to
   the sender inside Lamha. HONEST LIMIT: the app cannot wake Muse by
   itself on the free server; tickets wait in this queue until Muse
   reads them (admin endpoint below, token in Render env only) or
   Mohammed copies/shares the report into his chat with Muse, which
   the app offers in one tap. No fake auto-reply and no AI was added
   back (Mohammed removed it). Free-disk limit: tickets can be wiped
   when Render restarts/redeploys, so the app also keeps the report
   on the phone and can re-send it. */
const LAMHA_SUPPORT_CATEGORIES = ['مشكلة في الحساب','مشكلة في النشر','مشكلة في الفيديو أو الصوت','مشكلة في البث','مشكلة في الرسائل','اقتراح تحسين','مشكلة ثانية'];
const LAMHA_SUPPORT_STATUSES = ['received','reviewing','needs_info','fixed','closed'];
/* Complaints program (Mohammed: "صمم لي برنامج اشكوي وا اربطه با
   ادعم المساعدة"): a complaint is a support ticket with kind
   'complaint' plus type/target/priority/desired action, so it lands
   in the same assistant queue and the sender tracks status + reply
   in support/help. */
const LAMHA_COMPLAINT_TYPES = ['شكوى على حساب','شكوى على منشور أو فيديو','شكوى على تعليق','شكوى على رسالة خاصة','شكوى على بث مباشر','إساءة أو تحرش','انتحال شخصية','محتوى مسيء','مشكلة تقنية','شكوى ثانية'];
const LAMHA_COMPLAINT_PRIORITIES = ['عادية','مهمة','عاجلة'];
const LAMHA_COMPLAINT_DESIRED = ['مراجعة الشكوى','حذف المحتوى','حظر الحساب','التواصل معي','تحسين المشكلة'];
const lamhaSupportAttempts = new Map();
function lamhaSupportRateLimited(req, me) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const key = (me && me.handle) || ip || 'guest';
  const now = Date.now(); let r = lamhaSupportAttempts.get(key);
  if (!r || r.resetAt < now) { r = { count: 0, resetAt: now + 60 * 60 * 1000 }; lamhaSupportAttempts.set(key, r); }
  r.count += 1;
  return r.count > 20;
}
function lamhaSupportAdminConfigured() { return !!String(process.env.LAMHA_SUPPORT_ADMIN_TOKEN || '').trim(); }
/* Mohammed: "اليش ارسله اشكوي ما تجيني مباشر" — his screenshot showed
   the inbox blocked by a support key he was never given (the generated
   Render token), so complaints sat on the server and never reached him.
   Fix: his complaints app generates a long device secret on his phone and
   claims the owner inbox once, automatically, with nothing to type. The
   server stores only its SHA-256 hash. First claim wins; a different
   device is refused unless it presents the Render admin token (reset).
   The free server's disk is ephemeral: after a reset the app re-claims
   with the same phone secret, so new complaints flow again by themselves. */
function lamhaOwnerSecretHash(secret) {
  return crypto.createHash('sha256').update(String(secret || '')).digest('hex');
}
function lamhaSupportOwner(req) {
  const got = String(req.headers['x-lamha-owner-secret'] || '').trim();
  if (!lamha.supportOwnerHash || got.length < 32) return false;
  try { return crypto.timingSafeEqual(Buffer.from(lamha.supportOwnerHash), Buffer.from(lamhaOwnerSecretHash(got))); }
  catch (e) { return false; }
}
/* Mohammed: "أريد رمز تطبيق الإدارة" — he was never given the Render
   token, so the admin app must open with no code for him to type. Same
   device-claim pattern as complaints, but a SEPARATE admin slot so the
   two apps on his phone never fight over one claim: the admin app
   generates a long secret kept on his phone only and claims the admin
   panel automatically on first open; the server stores only its
   SHA-256 hash. First claim wins; moving the panel to another phone
   needs the Render admin token. Free-disk limit: after a reset the
   app re-claims with the same phone secret by itself. */
function lamhaAdminOwner(req) {
  const got = String(req.headers['x-lamha-admin-secret'] || '').trim();
  if (!lamha.adminOwnerHash || got.length < 32) return false;
  try { return crypto.timingSafeEqual(Buffer.from(lamha.adminOwnerHash), Buffer.from(lamhaOwnerSecretHash(got))); }
  catch (e) { return false; }
}
function lamhaModerationAdmin(req) { return lamhaAdminOwner(req) || lamhaSupportAdmin(req); }
function lamhaModerationAdminReady() { return lamhaSupportAdminReady() || !!lamha.adminOwnerHash; }
function lamhaSupportAdmin(req) {
  if (lamhaSupportOwner(req)) return true;
  const expected = String(process.env.LAMHA_SUPPORT_ADMIN_TOKEN || '').trim();
  const got = String(req.headers['x-lamha-support-token'] || '').trim();
  if (!expected || !got || expected.length !== got.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got)); } catch (e) { return false; }
}
function lamhaSupportAdminReady() { return lamhaSupportAdminConfigured() || !!lamha.supportOwnerHash; }
function lamhaCleanDiagnostics(v) {
  if (!v || typeof v !== 'object') return {};
  const out = {};
  for (const k of ['appVersion','page','platform','language','country'])
    if (v[k] !== undefined) out[k] = cleanText(v[k], 60);
  return out;
}
function lamhaPublicTicket(t, admin) {
  return { id: t.id, kind: t.kind || 'support', category: t.category, message: t.message, steps: t.steps || '',
    complaintType: t.complaintType || '', target: t.target || '', priority: t.priority || '',
    desiredAction: t.desiredAction || '',
    status: t.status, reply: t.reply || '', assignee: t.assignee,
    investigation: t.investigation ? (admin ? t.investigation : {
      action: t.investigation.action, targetHandle: t.investigation.targetHandle || '',
      targetName: t.investigation.targetName || '', reason: t.investigation.reason || '',
      days: t.investigation.days || 0, permanent: !!t.investigation.permanent,
      outcome: t.investigation.outcome || '', at: t.investigation.at || 0 }) : undefined,
    handle: admin ? t.handle : undefined, name: admin ? t.name : undefined,
    diagnostics: admin ? (t.diagnostics || {}) : undefined,
    at: t.at, updatedAt: t.updatedAt };
}

/* Mohammed: "صمم لي تطبيق الادارة دكا اصطناعي يرقب من يسب في البث
   البشر وا فيديو مو تمام وفيه مخنثه وا انتهاك خصوصيت الاخرين يقوم
   با حظره تلقاي" + "وا تربطه با تطبيق".
   AI moderation admin, linked to the Lamha app. HONEST LIMITS (free
   server, no paid cloud AI/vision, Mohammed chose free): this is a
   smart on-server Arabic/English moderation engine, not a cloud
   vision model. It reads live chat, comments, DMs, post captions/
   tags, live titles and profiles the moment they are sent, scores
   insults/profanity, sexual/inappropriate content, privacy
   violations (phone/email/ID/address sharing) and threats, blocks
   the content and AUTO-BANS the account (escalating: 24h, 7d, 30d,
   severe 30d, repeat severe permanent), revokes its sessions, ends
   its live and hides its posts. It cannot see inside live video
   frames (WebRTC phone-to-phone, server only signals, no recording)
   or uploaded video frames on the free server; for video it scans
   caption/tags, auto-hides a post at 3 distinct reports pending
   admin review, and the admin app shows the video/live queue so
   Mohammed bans/deletes with one tap. Support/complaint text is
   never auto-banned (people must be able to quote abuse to report
   it) and is the appeal path. Admin actions need the same support
   admin token (Render env only). */
function lamhaModSettings() {
  const d = { enabled: true, autoBan: true };
  return Object.assign(d, lamha.moderationSettings || {});
}
function lamhaModNormalize(v) {
  let t = String(v || '').toLowerCase();
  t = t.replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[@4]/g, 'a').replace(/[0]/g, 'o').replace(/[1!|]/g, 'i')
    .replace(/[3]/g, 'e').replace(/[5$]/g, 's').replace(/[7]/g, 't');
  t = t.replace(/(.)\1{2,}/g, '$1$1');
  return t;
}
const LAMHA_MOD_INSULT = ['كلب','حمار','غبي','احمق','وسخ','قذر','لعين','حقير','تافه','زباله','خنزير','قرد','بهيمه','سافل','منحط','فاشل','كذاب','حرامي','نصاب','ابن الكلب','يا كلب','يلعن','اللعنه عليك','لعنك الله','اخرس','انقلع','تفو عليك','وجهك قبيح','مقرف','نجس','عاهر','فاجر','داعر','مخنث','شاذ','لوطي','قحبه','شرموطه','منيوك','زاني','فاسق','ملعون','ابن الحرام','ولد الحرام','يا حيوان','حيوان','بهيم','جاهل','متخلف','معتوه','مجنون انت','انت غبي','انت حمار','انت كلب'];
const LAMHA_MOD_STRONG = ['كس امك','كس اختك','طيز','زب','نيك','منيك','شرموط','قحب','عاهره','ابن القحبه','يلعن ابوك','يلعن امك','يلعن شكلك','fuck','fucking','motherfucker','bitch','bastard','asshole','shit','dickhead','pussy','whore','slut','faggot','nigger','cunt'];
const LAMHA_MOD_SEXUAL = ['اباحي','اباحيه','جنسي','جنسيه','عاري','عاريه','عري','سكس','porn','porno','xxx','nude','nudes','sex video','فيديو جنسي','صور عاريه','محتوى اباحي','رقص عاري','تعري','اغتصاب','تحرش جنسي','ارسلي صورك','صورك الخاصه','افتحي الكاميرا عاريه'];
const LAMHA_MOD_THREAT = ['اقتلك','ساقتلك','اذبحك','ساذبحك','احرقك','افجرك','اقطع راسك','سانتقم منك','kill you','i will kill','bomb you','ساضربك','اضربك حتى الموت','هددك بالقتل'];
function lamhaModAnalyze(text) {
  const raw = String(text || '');
  const t = lamhaModNormalize(raw);
  const squashed = t.replace(/[^a-z0-9\u0600-\u06ff]/g, '');
  const hits = [];
  const has = (list, cat, score) => {
    for (const w of list) {
      const nw = lamhaModNormalize(w);
      const nq = nw.replace(/[^a-z0-9\u0600-\u06ff]/g, '');
      const boundary = new RegExp('(^|[^a-z0-9\\u0600-\\u06ff])' + nw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9\\u0600-\\u06ff]|$)');
      if (boundary.test(t) || (nq.length >= 4 && squashed.includes(nq))) {
        hits.push({ cat, word: w, score }); return score;
      }
    }
    return 0;
  };
  let score = 0;
  score = Math.max(score, has(LAMHA_MOD_THREAT, 'threat', 100));
  score = Math.max(score, has(LAMHA_MOD_SEXUAL, 'sexual', 90));
  score = Math.max(score, has(LAMHA_MOD_STRONG, 'profanity', 75));
  score = Math.max(score, has(LAMHA_MOD_INSULT, 'insult', 55));
  // Privacy violation: sharing someone's phone / email / ID / address.
  const digits = raw.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const phone = /(?:\+?\d[\s-]?){9,15}\d/.test(digits) && /(?:\+?966|\+?967|05\d|07\d|7\d{8})/.test(digits.replace(/[\s-]/g, ''));
  const email = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(raw);
  const longId = /\b\d{10,16}\b/.test(digits.replace(/[\s-]/g, ' '));
  const privacyWords = /(رقم جواله|رقم هاتفه|رقمها|رقمه الخاص|عنوان بيته|عنوانها|ساكن في|مكان سكنه|بطاقته الشخصيه|رقم هويته|هويته الوطنيه|صوره الخاصه|صورها الخاصه|تسريب|فضح)/.test(t);
  if (phone || (privacyWords && (longId || email)) || (privacyWords && /\d{6,}/.test(digits))) {
    hits.push({ cat: 'privacy', word: phone ? 'phone-number' : 'private-data', score: 95 });
    score = Math.max(score, 95);
  }
  const cats = [...new Set(hits.map(h => h.cat))];
  const labels = { insult: 'سبّ وإهانة', profanity: 'ألفاظ بذيئة', sexual: 'محتوى غير لائق', privacy: 'انتهاك خصوصية الآخرين', threat: 'تهديد' };
  return { score, cats, hits, label: cats.map(c => labels[c] || c).join(' + '),
    severe: score >= 90, violation: score >= 50 };
}
function lamhaModState(u) {
  if (!u.moderation || typeof u.moderation !== 'object')
    u.moderation = { strikes: 0, severeStrikes: 0, bannedUntil: 0, permanent: false, reason: '', history: [] };
  if (!Array.isArray(u.moderation.history)) u.moderation.history = [];
  return u.moderation;
}
function lamhaBanned(u) {
  if (!u) return false;
  const m = u.moderation; if (!m) return false;
  return !!m.permanent || Number(m.bannedUntil || 0) > Date.now();
}
function lamhaBanInfo(u) {
  const m = (u && u.moderation) || {};
  return { banned: lamhaBanned(u), permanent: !!m.permanent,
    bannedUntil: m.bannedUntil || 0, reason: m.reason || '',
    strikes: m.strikes || 0, severeStrikes: m.severeStrikes || 0 };
}
function lamhaModLog(entry) {
  lamha.moderationLog.push(Object.assign({ id: 'MOD-' + crypto.randomBytes(4).toString('hex').toUpperCase(), at: Date.now() }, entry));
}
function lamhaRevokeSessions(handle) { lamhaSessionRevokeHandle(handle); }
function lamhaEndLivesOf(handle) {
  for (const [id, l] of lamhaLives) if (l.host === handle) lamhaLives.delete(id);
}
function lamhaApplyBan(u, reason, days, permanent, source) {
  const m = lamhaModState(u);
  m.permanent = !!permanent;
  m.bannedUntil = permanent ? 0 : Date.now() + days * 24 * 60 * 60 * 1000;
  m.reason = reason || m.reason || 'مخالفة قواعد لمحة';
  m.history.push({ at: Date.now(), action: permanent ? 'permanent-ban' : 'ban', days: permanent ? 0 : days, reason: m.reason, source: source || 'admin' });
  lamhaRevokeSessions(u.handle);
  lamhaEndLivesOf(u.handle);
  return m;
}
/* Returns null when clean/disabled; otherwise blocks + auto-bans and
   returns {status, body} for the caller to send. */
function lamhaModerate(me, text, source) {
  const cfg = lamhaModSettings();
  if (!cfg.enabled || !me) return null;
  const a = lamhaModAnalyze(text);
  if (!a.violation) return null;
  const m = lamhaModState(me);
  m.strikes += 1;
  if (a.severe) m.severeStrikes += 1;
  let days = 0, permanent = false;
  if (cfg.autoBan) {
    if (a.severe && m.severeStrikes >= 2) permanent = true;
    else if (a.severe) days = 30;
    else if (m.strikes >= 3) days = 30;
    else if (m.strikes === 2) days = 7;
    else days = 1;
    lamhaApplyBan(me, a.label, days, permanent, source);
  }
  m.history.push({ at: Date.now(), action: 'auto-block', source, cats: a.cats, score: a.score,
    excerpt: cleanText(text, 140) });
  lamhaModLog({ handle: me.handle, name: me.name, source, cats: a.cats, label: a.label,
    score: a.score, excerpt: cleanText(text, 200), action: cfg.autoBan ? (permanent ? 'permanent-ban' : 'auto-ban') : 'blocked',
    days, permanent, strikes: m.strikes });
  saveLamha();
  const until = permanent ? 'حظر دائم' : ('حظر حتى ' + new Date(Date.now() + days * 86400000).toISOString().slice(0, 10));
  return { status: 403, body: { ok: false, code: 'MODERATION_BAN',
    error: 'إدارة لمحة رصدت ' + a.label + '، فانحذف المحتوى وانحظر حسابك تلقائيًا (' + until + '). إذا تشوفه غلط، قدّم شكوى من الدعم والمساعدة ويراجعها محمد.',
    moderation: { cats: a.cats, label: a.label, score: a.score, days, permanent, strikes: m.strikes } } };
}
function lamhaBannedResponse(u) {
  const b = lamhaBanInfo(u);
  return { ok: false, code: 'ACCOUNT_BANNED',
    error: 'حسابك محظور في لمحة' + (b.reason ? ' بسبب: ' + b.reason : '') +
      (b.permanent ? ' (حظر دائم)' : (' حتى ' + new Date(b.bannedUntil).toISOString().slice(0, 10))) +
      '. إذا تشوفه غلط، قدّم شكوى من الدعم والمساعدة.',
    moderation: b };
}


/* Mohammed: "تربط تطبيق اشكوي في برنامج الادارة اي شكوئ توص في
   تطبيق اشكوي تطبيق الادارة يبحث عن اسم الشخص وبشوف اش اسيب وا
   يحظره تلقاين" — complaints app linked to the admin program: every
   complaint that arrives is investigated by the admin engine at once.
   It searches for the named person (exact @handle first, then display
   name / handle written in the target field or the complaint text),
   looks at the reason (complaint type + text) and at the person's own
   content on the server (posts/captions/tags, their comments, live
   title, profile, prior moderation history, reports and other
   complaints against them), then AUTO-BANS when the complaint is
   about a person and a bannable reason — escalating like the rest of
   moderation (1d, 7d, 30d; severe 7d/30d, repeat severe permanent),
   revoking sessions and ending their live. The investigation (who
   was searched, who was found, the reason, the evidence found, the
   action) is stored on the ticket, shown in the complaints inbox and
   in the admin app's complaints tab, logged in the moderation log,
   and the complainant gets a factual reply. Safeguards: a technical
   complaint never bans anyone, a complaint against yourself never
   bans you, an unidentified name bans nobody (reply asks for the
   exact @handle), one ticket investigates once, and the admin
   switches (moderation / auto-ban) still govern it — with auto-ban
   off the investigation is recorded for Mohammed instead. Appeal is
   the complaints/support path and Mohammed can unban in the admin
   app. HONEST LIMIT: the free server cannot see inside live/video
   frames, so for those the reason is the complaint + caption/tags/
   reports; a ban can be wrong if a complaint is false, which is why
   the first ban is short and fully logged with its reason. */
const LAMHA_COMPLAINT_BANNABLE = ['شكوى على حساب','شكوى على منشور أو فيديو','شكوى على تعليق',
  'شكوى على رسالة خاصة','شكوى على بث مباشر','إساءة أو تحرش','انتحال شخصية','محتوى مسيء'];
const LAMHA_COMPLAINT_SEVERE = ['إساءة أو تحرش','محتوى مسيء','انتحال شخصية'];
function lamhaFindComplaintTarget(ticket) {
  const users = Object.values(lamha.users)
    .filter(u => usernameKey(u.handle) !== usernameKey(ticket.handle || ''));
  const hayTarget = lamhaModNormalize(ticket.target || '');
  const hayAll = lamhaModNormalize((ticket.target || '') + ' ' + (ticket.message || ''));
  // 1) exact @handle written anywhere in target/message
  for (const m of String((ticket.target || '') + ' ' + (ticket.message || '')).matchAll(/@([A-Za-z0-9_.-]{2,40})/g)) {
    const u = lamha.users[usernameKey(m[1])];
    if (u && usernameKey(u.handle) !== usernameKey(ticket.handle || '')) return u;
  }
  // 2) exact handle or display name in the target field
  const bare = hayTarget.replace(/^@/, '').trim();
  if (bare) {
    const exact = users.find(u => lamhaModNormalize(u.handle) === bare || lamhaModNormalize(u.name) === bare);
    if (exact) return exact;
  }
  // 3) longest name/handle contained in target, then in the whole text
  let best = null, bestLen = 0;
  for (const u of users) {
    for (const cand of [u.name, u.handle]) {
      const n = lamhaModNormalize(cand || '').trim();
      if (n.length >= 3 && hayTarget.includes(n) && n.length > bestLen) { best = u; bestLen = n.length; }
    }
  }
  if (best) return best;
  for (const u of users) {
    for (const cand of [u.name, u.handle]) {
      const n = lamhaModNormalize(cand || '').trim();
      if (n.length >= 4 && hayAll.includes(n) && n.length > bestLen) { best = u; bestLen = n.length; }
    }
  }
  return best;
}
function lamhaComplaintEvidence(u) {
  const ev = [];
  const scan = (source, text) => {
    if (!text || ev.length >= 6) return;
    const a = lamhaModAnalyze(text);
    if (a.violation) ev.push({ source, label: a.label, score: a.score, excerpt: cleanText(text, 160) });
  };
  scan('profile', [u.name, u.bio].filter(Boolean).join(' '));
  for (const post of lamha.posts.filter(x => x.handle === u.handle).slice(-30)) {
    scan('post', [post.cap, post.tags].filter(Boolean).join(' '));
    if ((post.reports || []).length >= 3)
      ev.push({ source: 'reports', label: 'منشور عليه ' + post.reports.length + ' بلاغات', score: 60,
        excerpt: cleanText(post.cap || '', 160) });
  }
  for (const post of lamha.posts.slice(-100))
    for (const c of (post.comments || [])) if (c.handle === u.handle) scan('comment', c.text);
  for (const msg of lamha.messages.filter(x => x.from === u.handle).slice(-50)) scan('message', msg.text);
  for (const [, live] of lamhaLives) if (live.host === u.handle) scan('live', [live.title, live.topic].filter(Boolean).join(' '));
  return ev.sort((a, b) => b.score - a.score).slice(0, 6);
}
function lamhaInvestigateComplaint(ticket) {
  if (!ticket || ticket.kind !== 'complaint' || ticket.investigation) return ticket && ticket.investigation;
  const cfg = lamhaModSettings();
  const searched = cleanText(ticket.target || '', 120);
  const reason = ticket.complaintType || ticket.category || 'شكوى';
  const inv = { at: Date.now(), searched, reason, targetHandle: '', targetName: '',
    evidence: [], complaintsAgainst: 0, action: 'none', days: 0, permanent: false, outcome: '' };
  ticket.investigation = inv;
  if (!LAMHA_COMPLAINT_BANNABLE.includes(reason)) {
    inv.action = 'no-ban-technical';
    inv.outcome = 'شكوى تقنية، ما فيها شخص ينحظر؛ وصلت للإدارة للمراجعة والتحسين.';
    return inv;
  }
  const target = lamhaFindComplaintTarget(ticket);
  if (!target) {
    inv.action = 'not-found';
    inv.outcome = 'إدارة لمحة بحثت عن «' + (searched || 'الاسم في الشكوى') + '» وما لقت حسابًا بهذا الاسم، فما انحظر أحد. اكتب معرّف الشخص بالضبط مثل @name في شكوى جديدة وبنحظره تلقائيًا.';
    ticket.status = 'needs_info';
    if (!ticket.reply) ticket.reply = inv.outcome;
    ticket.updatedAt = Date.now();
    lamhaModLog({ handle: '', name: ticket.name || '', source: 'complaint', cats: [], label: 'شكوى: بحث عن الشخص',
      score: 0, excerpt: cleanText((searched + ' — ' + ticket.message), 200), action: 'complaint-not-found',
      days: 0, permanent: false, strikes: 0, ticketId: ticket.id });
    return inv;
  }
  inv.targetHandle = target.handle; inv.targetName = target.name || '';
  inv.evidence = lamhaComplaintEvidence(target);
  inv.complaintsAgainst = lamha.supportTickets.filter(t => t.kind === 'complaint' && t.id !== ticket.id &&
    t.investigation && t.investigation.targetHandle === target.handle).length + 1;
  const already = lamhaBanned(target);
  if (!cfg.enabled || !cfg.autoBan) {
    inv.action = 'pending-admin';
    inv.outcome = 'إدارة لمحة بحثت ولقت ' + target.name + ' @' + target.handle + ' وشافت السبب (' + reason +
      '), والحظر التلقائي مقفل من إعدادات الإدارة، فالشكوى عند محمد في تطبيق الإدارة يقرر فيها.';
    ticket.status = 'reviewing';
    if (!ticket.reply) ticket.reply = inv.outcome;
    ticket.updatedAt = Date.now();
    lamhaModLog({ handle: target.handle, name: target.name, source: 'complaint', cats: [], label: reason,
      score: 0, excerpt: cleanText(ticket.message, 200), action: 'complaint-investigated',
      days: 0, permanent: false, strikes: (target.moderation || {}).strikes || 0, ticketId: ticket.id });
    return inv;
  }
  const m = lamhaModState(target);
  const severe = LAMHA_COMPLAINT_SEVERE.includes(reason) || inv.evidence.some(e => e.score >= 90);
  m.strikes += 1;
  if (severe) m.severeStrikes += 1;
  let days = 1, permanent = false;
  if (severe && m.severeStrikes >= 3) permanent = true;
  else if (severe && m.severeStrikes === 2) days = 30;
  else if (severe) days = 7;
  else if (m.strikes >= 3) days = 30;
  else if (m.strikes === 2) days = 7;
  const evText = inv.evidence.length
    ? ' والدليل من محتواه: ' + inv.evidence[0].label + ' «' + inv.evidence[0].excerpt + '»' : '';
  lamhaApplyBan(target, 'شكوى: ' + reason + evText, days, permanent, 'complaint');
  inv.action = permanent ? 'permanent-ban' : 'auto-ban';
  inv.days = permanent ? 0 : days; inv.permanent = permanent;
  inv.outcome = 'إدارة لمحة بحثت عن الاسم ولقت ' + target.name + ' @' + target.handle +
    '، وشافت السبب (' + reason + ')' + evText + '، فانحظر تلقائيًا ' +
    (permanent ? 'حظرًا دائمًا' : ('لمدة ' + days + (days === 1 ? ' يوم' : ' أيام'))) +
    (already ? ' (وكان محظورًا أصلًا فتجدد الحظر)' : '') +
    '. الاعتراض من الدعم والمساعدة، ومحمد يقدر يفك الحظر من تطبيق الإدارة.';
  ticket.status = 'fixed';
  if (!ticket.reply) ticket.reply = inv.outcome;
  ticket.updatedAt = Date.now();
  lamhaModLog({ handle: target.handle, name: target.name, source: 'complaint',
    cats: [...new Set(inv.evidence.map(e => e.label))], label: 'شكوى: ' + reason,
    score: inv.evidence.length ? inv.evidence[0].score : 0,
    excerpt: cleanText(ticket.message, 200), action: inv.action,
    days: inv.days, permanent, strikes: m.strikes, ticketId: ticket.id });
  return inv;
}
function lamhaInvestigatePendingComplaints() {
  let changed = false;
  for (const t of lamha.supportTickets)
    if (t.kind === 'complaint' && !t.investigation) { lamhaInvestigateComplaint(t); changed = true; }
  if (changed) saveLamha();
  return changed;
}


/* Mohammed: "تطبيق الادارة يكون دكا اصطناعي ولي هو انت" +
   "اربط نفسك فيه" + "نعم". The admin app gets an AI assistant linked
   to Mohammed's assistant. HONEST LIMITS, said in the app itself:
   this is a smart on-server Arabic assistant (free server, no paid
   cloud model), NOT Muse the cloud assistant himself, and the free
   server cannot wake Muse by itself the moment a question is asked.
   What it really does: answers from live Lamha data (banned, why,
   complaints and their investigations, accounts, log, stats),
   searches for a person by name/@handle, and executes Mohammed's
   orders (ban / unban) with a log entry. A question it cannot answer
   can be sent in one tap to Mohammed's assistant queue (the support
   queue Muse reads); Muse's reply appears back in the admin app,
   and copying the question into Mohammed's chat reaches Muse now. */
function lamhaAssistantAnswer(question) {
  const q = cleanText(question || '', 500);
  const nq = lamhaModNormalize(q);
  const users = Object.values(lamha.users);
  const banned = users.filter(u => lamhaBanned(u));
  const complaints = lamha.supportTickets.filter(t => t.kind === 'complaint')
    .sort((a, b) => b.at - a.at);
  const findPerson = () => lamhaFindComplaintTarget({ target: q, message: q, handle: '' });
  const personLine = u => u.name + ' @' + u.handle + (lamhaBanned(u)
    ? ' — محظور' + ((u.moderation || {}).permanent ? ' دائمًا' : ' حتى ' +
      new Date((u.moderation || {}).bannedUntil).toISOString().slice(0, 10)) +
      ((u.moderation || {}).reason ? ' بسبب: ' + u.moderation.reason : '')
    : ' — نشط، مخالفاته ' + ((u.moderation || {}).strikes || 0));
  if (!q) return { answer: 'اسألني عن المحظورين أو الشكاوى أو ابحث عن شخص أو اطلب حظره أو فك حظره.' };
  if (/(فك|الغي|شيل).*(حظر|الحظر)/.test(nq)) {
    const u = findPerson();
    if (!u) return { answer: 'ما لقيت الشخص. اكتب اسمه أو معرّفه بالضبط مثل: فك حظر @name' };
    const m = lamhaModState(u); m.permanent = false; m.bannedUntil = 0; m.reason = '';
    m.history.push({ at: Date.now(), action: 'unban', reason: 'أمر مساعد الإدارة من محمد', source: 'admin-assistant' });
    lamhaModLog({ handle: u.handle, name: u.name, source: 'admin-assistant', cats: [], label: 'فك حظر بأمر محمد',
      score: 0, excerpt: q, action: 'unban', days: 0, permanent: false, strikes: m.strikes });
    saveLamha();
    return { answer: 'فكيت حظر ' + u.name + ' @' + u.handle + ' ✓ يقدر يدخل لمحة من جديد.', action: 'unban', handle: u.handle };
  }
  if (/(احظر|حظر|امنع)/.test(nq) && !/(من|مين|ليش|لماذا|سبب)/.test(nq.split('حظر')[0] || '')) {
    const u = findPerson();
    if (!u) return { answer: 'ما لقيت الشخص. اكتب اسمه أو معرّفه بالضبط مثل: احظر @name أسبوع' };
    const permanent = /(دائم|دايم|نهائي|للابد)/.test(nq);
    const days = permanent ? 0 : (/شهر/.test(nq) ? 30 : /يوم/.test(nq) ? 1 : 7);
    const m = lamhaModState(u); m.strikes += 1;
    lamhaApplyBan(u, 'حظر بأمر محمد من مساعد الإدارة', days, permanent, 'admin-assistant');
    lamhaModLog({ handle: u.handle, name: u.name, source: 'admin-assistant', cats: [], label: 'حظر بأمر محمد',
      score: 0, excerpt: q, action: permanent ? 'permanent-ban' : 'manual-ban',
      days, permanent, strikes: m.strikes });
    saveLamha();
    return { answer: 'حظرت ' + u.name + ' @' + u.handle + ' ' +
      (permanent ? 'حظرًا دائمًا' : 'لمدة ' + days + (days === 1 ? ' يوم' : ' أيام')) +
      ' ✓ انقطعت جلساته وانتهى بثه وتنخفى منشوراته.', action: 'ban', handle: u.handle, days, permanent };
  }
  if (/(ليش|لماذا|سبب).*(انحظر|محظور|حظر)/.test(nq) || /(انحظر|محظور).*(ليش|لماذا|سبب)/.test(nq)) {
    const u = findPerson();
    if (!u) return { answer: 'اكتب اسم الشخص أو معرّفه وأقولك سبب حظره، مثل: ليش انحظر @name' };
    if (!lamhaBanned(u)) return { answer: personLine(u) + '. ما هو محظور الآن.' };
    const hist = ((u.moderation || {}).history || []).slice(-3)
      .map(h => h.action + (h.reason ? ': ' + h.reason : '')).join(' · ');
    return { answer: personLine(u) + (hist ? '\nآخر سجله: ' + hist : '') };
  }
  if (/(محظور|المحظورين|انحظر)/.test(nq))
    return { answer: banned.length
      ? 'المحظورون الآن (' + banned.length + '):\n' + banned.map(personLine).join('\n')
      : 'المحظورون: ما في أحد محظور الآن ✓' };
  if (/(شكو|شكاو|بلاغ)/.test(nq)) {
    if (!complaints.length) return { answer: 'ما وصلت شكاوى بعد. أي شكوى توصل من تطبيق الشكاوى أبحث عن الشخص وأشوف السبب وأحظره تلقائيًا.' };
    return { answer: 'آخر الشكاوى (' + complaints.length + '):\n' + complaints.slice(0, 5).map(t => {
      const inv = t.investigation || {};
      return '• ' + (t.complaintType || 'شكوى') + ' ضد ' + (inv.targetName ? inv.targetName + ' @' + inv.targetHandle : (t.target || '؟')) +
        ' — ' + (inv.outcome || 'قيد التحقيق');
    }).join('\n') };
  }
  if (/(ابحث|دور|من هو|مين|حساب)/.test(nq)) {
    const u = findPerson();
    if (!u) return { answer: 'بحثت وما لقيت حسابًا بهذا الاسم. جرّب المعرّف بالضبط مثل @name.' };
    const posts = lamha.posts.filter(x => x.handle === u.handle).length;
    const against = complaints.filter(t => t.investigation && t.investigation.targetHandle === u.handle).length;
    return { answer: 'لقيته: ' + personLine(u) + '\nمنشوراته: ' + posts + ' · شكاوى ضده: ' + against +
      (u.bio ? '\nنبذته: ' + u.bio : '') };
  }
  if (/(حاله|احصائ|كم|عدد|سجل|حدث|صار)/.test(nq))
    return { answer: 'حالة لمحة الآن: ' + users.length + ' حساب، ' + lamha.posts.length + ' منشور، ' +
      banned.length + ' محظور، ' + complaints.length + ' شكوى، ' + lamha.moderationLog.length +
      ' إجراء رقابة. الرقابة ' + (lamhaModSettings().enabled ? 'شغالة' : 'مقفلة') +
      ' والحظر التلقائي ' + (lamhaModSettings().autoBan ? 'شغال' : 'مقفل') + '.' };
  if (/(سلام|مرحبا|هلا|اهلا)/.test(nq))
    return { answer: 'هلا محمد 👋 أنا مساعد إدارة لمحة. اسألني: من المحظور؟ وش آخر الشكاوى؟ ابحث عن شخص، أو اطلب: احظر @name / فك حظر @name.' };
  return { answer: 'ما عرفت أجاوب على هذا من بيانات لمحة. أقدر أبحث عن شخص، وأقولك المحظورين وسبب حظرهم، وآخر الشكاوى، وأحظر وأفك الحظر بأمرك. وإذا تبغى مساعد محمد نفسه، اضغط «أرسلها لمساعد محمد» وبيرّد عليك هنا.',
    unknown: true };
}

function saveLamha() {
  fs.mkdirSync(path.dirname(LAMHA_FILE), { recursive: true });
  const tmp = LAMHA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(lamha), { mode: 0o600 });
  fs.renameSync(tmp, LAMHA_FILE);
  try { fs.chmodSync(LAMHA_FILE, 0o600); } catch (e) {}
  scheduleExternalSave();
}
function lamhaUser(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const key = crypto.createHash('sha256').update(m[1].trim()).digest('hex');
  const hk = lamhaSessions.get(key);
  return hk ? (lamha.users[hk] || null) : null;
}
function lamhaSettings(u) {
  const d = { private: false, commentsWho: 'all', mentionsWho: 'all', messagesWho: 'all',
    reuse: true, downloads: true, followingVisible: true, likedVisible: true,
    notifyLike: true, notifyComment: true, notifyFollow: true, notifyLive: true,
    dataSaver: false, followingFirst: false,
    /* Mohammed's settings video (2026-12-30), Lamha identity: content
       preferences + account/security pages. Arrays are cleaned on save. */
    restrictedMode: false, sciencePage: false, businessAccount: false,
    keywordFilters: [], topics: [], familyAccounts: [],
    heirHandle: '', recoveryFriend: '' };
  return Object.assign(d, (u && u.settings) || {});
}
function lamhaBlocked(a, b) { // handles
  const ua = lamha.users[usernameKey(a || '')], ub = lamha.users[usernameKey(b || '')];
  return !!((ua && (ua.blocked || []).includes(b)) || (ub && (ub.blocked || []).includes(a)));
}
function lamhaCanSeePost(post, me) {
  if (post.deletedAt) return false; // recently deleted: owner restores via its own page
  if (me && me.handle !== post.handle && (me.muted || []).includes(post.handle)) return false;
  if (me && me.handle !== post.handle && lamhaSettings(me).restrictedMode && (post.reports || []).length) return false;
  if (post.moderationHidden && !(me && me.handle === post.handle)) return false;
  const author0 = lamha.users[usernameKey(post.handle)];
  if (author0 && lamhaBanned(author0) && !(me && me.handle === post.handle)) return false;
  if (me && me.handle === post.handle) return true;
  if (post.visibility === 'private') return false;
  if (post.visibility === 'friends') {
    if (!me) return false;
    const a2 = lamha.users[usernameKey(post.handle)];
    const mutual2 = a2 && (a2.following || []).includes(me.handle) && (me.following || []).includes(a2.handle);
    if (!mutual2 && !(a2 && (a2.closeFriends || []).includes(me.handle))) return false;
  }
  if (me && lamhaBlocked(me.handle, post.handle)) return false;
  const author = lamha.users[usernameKey(post.handle)];
  if (author && lamhaSettings(author).private) {
    if (!me) return false;
    if ((author.closeFriends || []).includes(me.handle)) return true;
    const mutual = (author.following || []).includes(me.handle) && (me.following || []).includes(author.handle);
    if (!mutual) return false;
  }
  return true;
}
function lamhaCleanEdit(e) {
  if (!e || typeof e !== 'object') return null;
  const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : 0; };
  const filters = ['none','warm','cool','vivid','mono','sepia','bright'];
  return { start: num(e.start, 0, 86400), end: num(e.end, 0, 86400),
    filter: filters.includes(e.filter) ? e.filter : 'none',
    text: cleanText(e.text || '', 80), mute: !!e.mute,
    speed: [0.5,0.75,1,1.25,1.5,2].includes(Number(e.speed)) ? Number(e.speed) : 1 };
}
const lamhaLives = new Map(); // live rooms are connections (ephemeral); their record/settings/chat/guests persist in lamha.liveHistory, saved externally
function lamhaCloseLiveHistory(live) {
  const rec = (lamha.liveHistory || []).find(r => r.id === live.id && !r.endedAt);
  if (!rec) return;
  rec.endedAt = Date.now();
  rec.peakViewers = Math.max(rec.peakViewers || 0, live.viewers ? live.viewers.size : 0);
  rec.guests = live.guests ? [...live.guests.values()].map(g => ({ handle: g.handle, name: g.name, state: g.state })) : [];
  rec.chat = (live.chat || []).slice(-100);
}
function lamhaLiveList() {
  const now = Date.now();
  for (const [id, l] of lamhaLives) if (now - l.lastSeen > 45000) lamhaLives.delete(id);
  return [...lamhaLives.values()].filter(l => !lamhaBanned(lamha.users[usernameKey(l.host)])).map(l => ({ id: l.id, host: l.host, name: l.name,
    avatar: l.avatar || '', title: l.title, topic: l.topic || 'عام',
    visibility: l.visibility || 'public', commentsOff: !!l.commentsOff,
    at: l.at, viewers: l.viewers.size,
    guestsLive: [...l.guests.values()].filter(g => g.state === 'live').length,
    guestSeatsOpen: Math.max(0, 4 - [...l.guests.values()].filter(g => g.state === 'live').length),
    guestQueue: [...l.guests.values()].filter(g => g.state === 'requested').length }));
}
/* Mohammed sent an HTML links-page idea: applied as a Lamha-identity
   "روابطي" link page on each real profile (no copied code/assets).
   Only http(s) links, max 10, stored on the account. */
function lamhaCleanLinks(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v.slice(0, 10)) {
    const url = String((x && x.url) || '').trim().slice(0, 300);
    if (!/^https?:\/\/[^\s]+$/i.test(url)) continue;
    out.push({ title: cleanText((x && x.title) || url, 40) || url, url });
  }
  return out;
}
function lamhaCleanWhatsapp(v) {
  const d = String(v || '').replace(/\D/g, '');
  return d.length >= 7 && d.length <= 15 ? d : '';
}
// Lamha global: at account creation the user picks the country he is in
// and his language; both are public on the profile/posts/discover.
const LAMHA_LANGS = ['ar','en','fr','es','tr','ur','hi','id','pt','de','ru','zh','ja','ko','fa','ps','am','sw'];
function lamhaCleanCountry(v) { const c = String(v || '').trim().toUpperCase(); return (/^[A-Z]{2}$/.test(c) || c === 'OTHER') ? c : ''; }
function lamhaCleanLanguage(v) { const c = String(v || '').trim().toLowerCase(); return LAMHA_LANGS.includes(c) ? c : ''; }
function lamhaPublicUser(u, me) {
  const mine = lamha.posts.filter(p => p.handle === u.handle && !p.deletedAt);
  return { handle: u.handle, name: u.name, email: me && me.handle === u.handle ? (u.email || '') : undefined, bio: u.bio || '', avatar: u.avatar || '',
    cover: u.cover || '', links: lamhaCleanLinks(u.links), whatsapp: lamhaCleanWhatsapp(u.whatsapp),
    country: lamhaCleanCountry(u.country), language: lamhaCleanLanguage(u.language), following: (u.following || []).length,
    followingList: u.following || [],
    friends: (u.following || []).length, friendsList: u.following || [],
    followers: Object.values(lamha.users).filter(x => (x.following || []).includes(u.handle)).length,
    followersList: Object.values(lamha.users).filter(x => (x.following || []).includes(u.handle)).map(x => x.handle),
    likes: mine.reduce((n, p) => n + (p.likes || []).length, 0),
    posts: mine.length, pinned: u.pinned || [],
    isMe: !!(me && me.handle === u.handle),
    private: lamhaSettings(u).private,
    blockedByMe: !!(me && (me.blocked || []).includes(u.handle)),
    closeFriendByMe: !!(me && (me.closeFriends || []).includes(u.handle)),
    googleLinked: me && me.handle === u.handle ? !!u.googleSub : undefined,
    authProvider: me && me.handle === u.handle ? (u.authProvider || (u.googleSub ? 'google' : 'password')) : undefined,
    passwordSet: me && me.handle === u.handle ? u.passwordSet !== false : undefined,
    settings: me && me.handle === u.handle ? lamhaSettings(u) : undefined,
    blocked: me && me.handle === u.handle ? (u.blocked || []) : undefined,
    muted: me && me.handle === u.handle ? (u.muted || []) : undefined,
    createdAt: me && me.handle === u.handle ? (u.createdAt || null) : undefined,
    closeFriends: me && me.handle === u.handle ? (u.closeFriends || []) : undefined,
    followingByMe: !!(me && (me.following || []).includes(u.handle)),
    friendByMe: !!(me && (me.following || []).includes(u.handle)),
    followsMe: !!(me && (u.following || []).includes(me.handle)) };
}
function lamhaPublicPost(p, me) {
  const author = lamha.users[usernameKey(p.handle)] || {};
  return { id: p.id, handle: p.handle, name: author.name || p.name, cap: p.cap, tags: p.tags || '',
    kind: p.kind, media: p.mediaFile ? '/api/lamha/media/' + p.id : p.media, mediaBytes: p.mediaBytes || 0, at: p.at, views: p.views || 0,
    pinned: (author.pinned || []).includes(p.id), authorAvatar: author.avatar || '',
    authorCountry: lamhaCleanCountry(author.country), authorLanguage: lamhaCleanLanguage(author.language),
    likes: (p.likes || []).length,
    likedByMe: !!(me && (p.likes || []).includes(me.handle)),
    reposts: (p.reposts || []).length,
    repostedByMe: !!(me && (p.reposts || []).includes(me.handle)),
    followingAuthor: !!(me && (me.following || []).includes(p.handle)),
    friendAuthor: !!(me && (me.following || []).includes(p.handle)),
    mine: !!(me && me.handle === p.handle),
    edit: p.edit || null, visibility: p.visibility || 'public', location: p.location || '',
    allowDuet: p.allowDuet !== false, allowStitch: p.allowStitch !== false,
    allowReuse: p.allowReuse !== false && lamhaSettings(author).reuse !== false,
    commentsOff: !!p.commentsOff, authorPrivate: lamhaSettings(author).private,
    allowDownloads: lamhaSettings(author).downloads !== false,
    comments: (p.comments || []).map(c => ({ handle: c.handle, name: c.name, text: c.text, at: c.at })) };
}

/* Mohammed: "قوم با ربط جوجل با تطبيق لمحة" + "علشن اي شخص يقدر
   يفتح حساب من جوجل". Real Google sign-in for ANY person: OAuth 2.0
   authorization-code flow with PKCE + state + nonce on this server.
   The app opens Google in the phone browser and returns through
   lamha://google-auth with a one-time code (never the session token).
   A verified Google account creates a Lamha account automatically, or
   links to the existing Lamha account with the same verified email.
   HONEST SETUP LIMIT: Google will not issue tokens for an app until
   Mohammed creates a Web OAuth client in HIS Google Cloud project and
   puts GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET in Render environment
   variables (never in chat / never in the APK). Until then the config
   endpoint says configured:false and the app says so plainly instead
   of pretending the button works. The free Render disk is ephemeral:
   a wiped Google account is recreated/linked again on next Google
   sign-in, but wiped posts/followers do not come back from Google. */
const lamhaGoogleStates = new Map(); // state -> {verifier,nonce,returnTo,country,language,handle,name,redirectUri,expiresAt}
const lamhaGoogleExchanges = new Map(); // sha256(one-time code) -> {token,handle,created,expiresAt}
function lamhaGoogleClientId() { return String(process.env.GOOGLE_CLIENT_ID || '').trim(); }
function lamhaGoogleClientSecret() { return String(process.env.GOOGLE_CLIENT_SECRET || '').trim(); }
function lamhaGoogleConfigured() { return !!(lamhaGoogleClientId() && lamhaGoogleClientSecret()); }
function lamhaGoogleEndpoint(name, fallback) {
  // Endpoint overrides exist ONLY for the local mock-Google test.
  if (process.env.LAMHA_GOOGLE_TEST_ENDPOINTS === '1' && process.env[name]) return process.env[name];
  return fallback;
}
function lamhaPublicBase(req) {
  const envBase = String(process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^/\s]+$/i.test(envBase)) return envBase;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return (proto === 'https' ? 'https' : 'http') + '://' + host;
}
function lamhaGoogleRedirectUri(req) {
  const envUri = String(process.env.GOOGLE_REDIRECT_URI || '').trim();
  if (/^https?:\/\/[^/\s]+\/api\/lamha\/google\/callback$/i.test(envUri)) return envUri;
  return lamhaPublicBase(req) + '/api/lamha/google/callback';
}
function lamhaRedirect(res, url) {
  res.writeHead(302, { Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  return res.end();
}
function lamhaGoogleReturn(state, params) {
  const q = new URLSearchParams(params).toString();
  return state && state.returnTo === 'app'
    ? 'lamha://google-auth?' + q
    : '/lamha#' + q;
}
function lamhaGoogleCleanup() {
  const now = Date.now();
  for (const [k, v] of lamhaGoogleStates) if (v.expiresAt < now) lamhaGoogleStates.delete(k);
  for (const [k, v] of lamhaGoogleExchanges) if (v.expiresAt < now) lamhaGoogleExchanges.delete(k);
}
function lamhaRequestJson(urlString, form) {
  return new Promise((resolve, reject) => {
    let url; try { url = new URL(urlString); } catch (e) { return reject(e); }
    const body = form ? new URLSearchParams(form).toString() : '';
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: form ? 'POST' : 'GET',
      headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), Accept: 'application/json' }
                    : { Accept: 'application/json' },
      timeout: 15000,
    }, res => {
      const chunks = []; let size = 0;
      res.on('data', c => { size += c.length; if (size > 65536) req.destroy(new Error('google response too large')); else chunks.push(c); });
      res.on('end', () => {
        let data = {}; try { data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
        else reject(Object.assign(new Error('google http ' + res.statusCode), { status: res.statusCode, data }));
      });
    });
    req.on('timeout', () => req.destroy(new Error('google timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
/* Mohammed: one email creates ONE Lamha account only, no repeats.
   The same verified Google email links/logs into that one account; it
   never creates a second account. */
function lamhaEmailOwner(email) {
  const k = String(email || '').trim().toLowerCase();
  if (!k) return null;
  return Object.values(lamha.users).find(u =>
    usernameKey(u.email || '') === k || usernameKey(u.googleEmail || '') === k) || null;
}
function lamhaGoogleUniqueHandle(email, desired) {
  const clean = v => String(v || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20);
  let base = clean(desired) || clean(String(email || '').split('@')[0]) || 'lamha_user';
  if (base.length < 3) base = (base + '_lamha').slice(0, 20);
  if (!lamha.users[usernameKey(base)]) return base;
  for (let i = 2; i < 10000; i++) {
    const h = (base.slice(0, 16) + '_' + i).slice(0, 24);
    if (!lamha.users[usernameKey(h)]) return h;
  }
  return 'lamha_' + crypto.randomBytes(4).toString('hex');
}
async function lamhaGoogleAccount(claims, state) {
  const sub = String(claims.sub || '').trim();
  const email = String(claims.email || '').trim().toLowerCase();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  if (!sub || !validEmail(email) || !verified) throw new Error('google email not verified');
  let user = Object.values(lamha.users).find(u => u.googleSub && u.googleSub === sub) || null;
  let created = false;
  if (!user) user = lamhaEmailOwner(email);
  const googleName = cleanText(claims.name || '', 30);
  const picture = /^https:\/\/[a-z0-9.-]*googleusercontent\.com\//i.test(String(claims.picture || ''))
    ? String(claims.picture).slice(0, 500) : '';
  if (!user) {
    const handle = lamhaGoogleUniqueHandle(email, state && state.handle);
    user = { handle, name: googleName || cleanText(state && state.name, 30) || handle,
      email, googleSub: sub, googleEmail: email, authProvider: 'google', passwordSet: false,
      password: await makePasswordRecord(crypto.randomBytes(32).toString('base64url')),
      country: lamhaCleanCountry(state && state.country) || 'YE',
      language: lamhaCleanLanguage(state && state.language) || 'ar',
      following: [], bio: '', avatar: picture, cover: '', pinned: [],
      createdAt: new Date().toISOString() };
    lamha.users[usernameKey(handle)] = user;
    created = true;
  } else {
    user.googleSub = sub; user.googleEmail = email;
    if (!user.email) user.email = email;
    if (!user.name && googleName) user.name = googleName;
    if (!user.avatar && picture) user.avatar = picture;
    if (user.passwordSet === undefined) user.passwordSet = true;
    if (!user.authProvider) user.authProvider = user.passwordSet === false ? 'google' : 'password+google';
    else if (user.authProvider === 'password') user.authProvider = 'password+google';
  }
  saveLamha();
  return { user, created };
}
async function handleLamhaGoogle(req, res, pathname) {
  lamhaGoogleCleanup();
  const url = new URL(req.url, 'http://localhost');
  if (pathname === '/api/lamha/google/config' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, provider: 'google', configured: lamhaGoogleConfigured(),
      accountCreation: true, redirectUri: lamhaGoogleRedirectUri(req) });
  }
  if (pathname === '/api/lamha/google/start' && req.method === 'GET') {
    if (!lamhaGoogleConfigured()) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>لمحة — جوجل</title><body style="font-family:sans-serif;padding:32px;line-height:1.9"><h2>ربط جوجل جاهز في لمحة، بس مفاتيح Google OAuth لسا ما انحطت في الخادم</h2><p>لازم صاحب المنصة يسوّي Web OAuth client في Google Cloud ويحط GOOGLE_CLIENT_ID وGOOGLE_CLIENT_SECRET في إعدادات Render. بعدها أي شخص يقدر يفتح حساب لمحة من جوجل.</p></body></html>');
    }
    const state = crypto.randomBytes(32).toString('base64url');
    const nonce = crypto.randomBytes(32).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    const redirectUri = lamhaGoogleRedirectUri(req);
    lamhaGoogleStates.set(state, { verifier, nonce, redirectUri,
      returnTo: url.searchParams.get('return') === 'app' ? 'app' : 'web',
      country: lamhaCleanCountry(url.searchParams.get('country')) || 'YE',
      language: lamhaCleanLanguage(url.searchParams.get('language')) || 'ar',
      handle: String(url.searchParams.get('handle') || '').replace(/^@/, '').slice(0, 24),
      name: cleanText(url.searchParams.get('name') || '', 30),
      expiresAt: Date.now() + 10 * 60 * 1000 });
    const auth = new URL(lamhaGoogleEndpoint('GOOGLE_AUTH_URL', 'https://accounts.google.com/o/oauth2/v2/auth'));
    auth.search = new URLSearchParams({
      client_id: lamhaGoogleClientId(), redirect_uri: redirectUri, response_type: 'code',
      scope: 'openid email profile', state, nonce,
      code_challenge: challenge, code_challenge_method: 'S256',
      prompt: 'select_account', access_type: 'online',
    }).toString();
    return lamhaRedirect(res, auth.toString());
  }
  if (pathname === '/api/lamha/google/callback' && req.method === 'GET') {
    const stateKey = String(url.searchParams.get('state') || '');
    const state = lamhaGoogleStates.get(stateKey);
    lamhaGoogleStates.delete(stateKey);
    const fail = msg => lamhaRedirect(res, lamhaGoogleReturn(state, { googleError: msg }));
    if (!state || state.expiresAt < Date.now()) return fail('انتهت محاولة الدخول بجوجل، ارجع للمحة واضغط الزر مرة ثانية');
    if (url.searchParams.get('error')) return fail('ما اكتمل الدخول بجوجل، تقدر تحاول مرة ثانية');
    const code = String(url.searchParams.get('code') || '');
    if (!code || !lamhaGoogleConfigured()) return fail('جوجل ما ردّ برمز دخول، حاول مرة ثانية');
    try {
      const tokenData = await lamhaRequestJson(
        lamhaGoogleEndpoint('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token'), {
          code, client_id: lamhaGoogleClientId(), client_secret: lamhaGoogleClientSecret(),
          redirect_uri: state.redirectUri, grant_type: 'authorization_code',
          code_verifier: state.verifier,
        });
      if (!tokenData.id_token) throw new Error('no id_token');
      const infoUrl = new URL(lamhaGoogleEndpoint('GOOGLE_TOKENINFO_URL', 'https://oauth2.googleapis.com/tokeninfo'));
      infoUrl.searchParams.set('id_token', tokenData.id_token);
      const claims = await lamhaRequestJson(infoUrl.toString(), null);
      const exp = Number(claims.exp || 0) * 1000;
      if (claims.aud !== lamhaGoogleClientId()
        || !['accounts.google.com', 'https://accounts.google.com'].includes(String(claims.iss || ''))
        || !exp || exp < Date.now()
        || (claims.nonce && claims.nonce !== state.nonce)) throw new Error('bad id_token');
      const { user, created } = await lamhaGoogleAccount(claims, state);
      if (lamhaBanned(user)) return fail(lamhaBannedResponse(user).error);
      const token = crypto.randomBytes(32).toString('base64url');
      lamhaSessionSet(token, usernameKey(user.handle)); saveLamha();
      const exchange = crypto.randomBytes(32).toString('base64url');
      lamhaGoogleExchanges.set(crypto.createHash('sha256').update(exchange).digest('hex'),
        { token, handle: user.handle, created, expiresAt: Date.now() + 5 * 60 * 1000 });
      return lamhaRedirect(res, lamhaGoogleReturn(state,
        { googleCode: exchange, created: created ? '1' : '0' }));
    } catch (e) {
      return fail('ما قدرنا نتحقق من حساب جوجل الآن، حاول مرة ثانية');
    }
  }
  if (pathname === '/api/lamha/google/exchange' && req.method === 'POST') {
    if (authRateLimited(req)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة، انتظر شوي وحاول مرة ثانية' });
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const key = crypto.createHash('sha256').update(String(body.code || '')).digest('hex');
    const ex = lamhaGoogleExchanges.get(key);
    lamhaGoogleExchanges.delete(key); // one-time only
    const user = ex && ex.expiresAt >= Date.now() ? lamha.users[usernameKey(ex.handle)] : null;
    if (!ex || !user) return sendJson(res, 401, { ok: false, error: 'انتهى رمز الدخول بجوجل، اضغط الزر مرة ثانية' });
    if (lamhaBanned(user)) return sendJson(res, 403, lamhaBannedResponse(user));
    return sendJson(res, ex.created ? 201 : 200,
      { ok: true, provider: 'google', created: !!ex.created, token: ex.token, me: lamhaPublicUser(user, user) });
  }
  return sendJson(res, 404, { ok: false, error: 'not found' });
}

function lamhaCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Lamha-Support-Token, X-Lamha-Owner-Secret, X-Lamha-Caption, X-Lamha-Tags, X-Lamha-Edit, X-Lamha-Visibility, X-Lamha-Comments-Off, X-Lamha-Location, X-Lamha-Allow-Duet, X-Lamha-Allow-Stitch');
}

function lamhaMediaBytes(p) {
  if (p.mediaBytes) return Number(p.mediaBytes) || 0;
  return p.media ? Math.floor(String(p.media).length * 3 / 4) : 0;
}
function lamhaDeleteMediaFiles(post) {
  if (!post) return;
  if (post.mediaFile) { try { fs.unlinkSync(path.join(LAMHA_MEDIA_DIR, path.basename(post.mediaFile))); } catch (e) {} }
  if (post.mediaKey) externalDeleteLater(post.mediaKey);
}
/* Mohammed 2026-12-30: «ما ينمسح ال لو صاحب الحساب مسحه» — nothing is
   permanently auto-deleted for storage/redeploy. When storage is full we
   STOP new uploads with a clear message instead of deleting old content.
   Permanent deletion only by the account owner (own post purge / delete
   account). Moderation hides/bans, never permanently deletes. */
function lamhaMediaUsedBytes() {
  return lamha.posts.reduce((n, p) => n + lamhaMediaBytes(p), 0);
}
function lamhaStorageFull(incomingBytes) {
  return lamhaMediaUsedBytes() + (Number(incomingBytes) || 0) > LAMHA_MEDIA_BUDGET_BYTES;
}
const LAMHA_STORAGE_FULL_MSG = 'التخزين المجاني امتلأ، فوقفنا الرفع الجديد وما مسحنا أي شيء قديم. كل حساباتكم ومنشوراتكم محفوظة؛ الرفع يرجع بعد ما يوسّع صاحب الخادم التخزين.';
function lamhaPruneMedia() { /* kept as no-op: never deletes */ }
async function lamhaServeMedia(req, res, id) {
  const post = lamha.posts.find(p => p.id === id && p.mediaFile);
  if (!post) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('المنشور مو موجود'); }
  let me = lamhaUser(req);
  if (!me) { try { const t = new URL(req.url, 'http://localhost').searchParams.get('t');
    if (t) { const hk = lamhaSessions.get(crypto.createHash('sha256').update(t).digest('hex'));
      if (hk) me = lamha.users[hk] || null; } } catch (e) {} }
  if (!lamhaCanSeePost(post, me)) { res.writeHead(403); return res.end('private'); }
  const file = path.join(LAMHA_MEDIA_DIR, path.basename(post.mediaFile));
  let stat = null; try { stat = fs.statSync(file); } catch (e) {}
  if (!stat && post.mediaKey && externalConfigured) {
    try {
      const ext = await externalGetStream(post.mediaKey, req.headers.range);
      if (!ext.stream) { res.writeHead(ext.status || 404); return res.end(); }
      const extType = LAMHA_VIDEO_TYPES.has(post.mediaType) ? post.mediaType : 'video/mp4';
      res.writeHead(ext.status, {
        'Content-Type': extType, 'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff',
        ...(ext.headers['content-length'] ? { 'Content-Length': ext.headers['content-length'] } : {}),
        ...(ext.headers['content-range'] ? { 'Content-Range': ext.headers['content-range'] } : {}),
      });
      if (req.method === 'HEAD') { ext.stream.destroy(); return res.end(); }
      return ext.stream.pipe(res);
    } catch (e) {
      externalStatus.lastError = externalSafeError(e);
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('التخزين الخارجي ما رد الحين، جرّب مرة ثانية');
    }
  }
  if (!stat) { res.writeHead(404); return res.end(); }
  const type = LAMHA_VIDEO_TYPES.has(post.mediaType) ? post.mediaType : 'video/mp4';
  const range = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
  res.setHeader('Content-Type', type);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + stat.size }); return res.end();
    }
    end = Math.min(end, stat.size - 1);
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Length': stat.size });
  return fs.createReadStream(file).pipe(res);
}
function lamhaUploadVideo(req, res, me) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!LAMHA_VIDEO_TYPES.has(type))
    return sendJson(res, 400, { ok: false, error: 'اختر فيديو MP4 أو WebM أو MOV من جوالك' });
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > LAMHA_VIDEO_MAX_BYTES) {
    sendJson(res, 413, { ok: false, error: 'الفيديو أكبر من 100 ميجا، وهو أكبر حد يقدر عليه الخادم المجاني' });
    return req.destroy();
  }
  let cap = 'منشوري على لمحة', tags = '', edit = null;
  try { edit = lamhaCleanEdit(JSON.parse(decodeURIComponent(String(req.headers['x-lamha-edit'] || 'null')))); } catch (e) {}
  const visibility = req.headers['x-lamha-visibility'] === 'private' ? 'private' : 'public';
  const commentsOff = req.headers['x-lamha-comments-off'] === '1';
  let location = ''; try { location = cleanText(decodeURIComponent(String(req.headers['x-lamha-location'] || '')), 60); } catch (e) {}
  const allowDuet = req.headers['x-lamha-allow-duet'] !== '0';
  const allowStitch = req.headers['x-lamha-allow-stitch'] !== '0';
  try { cap = cleanText(decodeURIComponent(String(req.headers['x-lamha-caption'] || '')), 220) || cap; } catch (e) {}
  try { tags = cleanText(decodeURIComponent(String(req.headers['x-lamha-tags'] || '')), 120); } catch (e) {}
  const modVideo = lamhaModerate(me, cap + ' ' + tags, 'video-caption');
  if (modVideo) { sendJson(res, modVideo.status, modVideo.body); return req.destroy(); }
  fs.mkdirSync(LAMHA_MEDIA_DIR, { recursive: true });
  const id = 'p' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const ext = type === 'video/webm' ? '.webm' : type === 'video/quicktime' ? '.mov' : type === 'video/3gpp' ? '.3gp' : '.mp4';
  const fileName = id + ext;
  const tmp = path.join(LAMHA_MEDIA_DIR, fileName + '.upload');
  const out = fs.createWriteStream(tmp, { mode: 0o600 });
  let size = 0, done = false;
  const fail = (code, error) => {
    if (done) return; done = true;
    try { out.destroy(); } catch (e) {}
    try { fs.unlinkSync(tmp); } catch (e) {}
    if (!res.headersSent) sendJson(res, code, { ok: false, error });
    try { req.destroy(); } catch (e) {}
  };
  req.on('data', chunk => {
    size += chunk.length;
    if (size > LAMHA_VIDEO_MAX_BYTES) return fail(413, 'الفيديو أكبر من 100 ميجا، وهو أكبر حد يقدر عليه الخادم المجاني');
    if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
  });
  req.on('aborted', () => fail(400, 'انقطع رفع الفيديو، جرّب مرة ثانية'));
  req.on('error', () => fail(400, 'انقطع رفع الفيديو، جرّب مرة ثانية'));
  out.on('error', () => fail(500, 'الخادم ما قدر يحفظ الفيديو، جرّب مرة ثانية'));
  req.on('end', () => {
    if (done) return;
    out.end(async () => {
      if (done) return; done = true;
      if (!size) { try { fs.unlinkSync(tmp); } catch (e) {} return sendJson(res, 400, { ok: false, error: 'اختر فيديو من جوالك' }); }
      try { fs.renameSync(tmp, path.join(LAMHA_MEDIA_DIR, fileName)); }
      catch (e) { try { fs.unlinkSync(tmp); } catch (_) {} return sendJson(res, 500, { ok: false, error: 'الخادم ما قدر يحفظ الفيديو، جرّب مرة ثانية' }); }
      if (lamhaStorageFull(size)) {
        try { fs.unlinkSync(path.join(LAMHA_MEDIA_DIR, fileName)); } catch (_) {}
        return sendJson(res, 507, { ok: false, code: 'STORAGE_FULL', error: LAMHA_STORAGE_FULL_MSG });
      }
      let mediaKey = '';
      if (externalConfigured) {
        mediaKey = externalKey('media/' + fileName);
        try {
          await externalPutFile(mediaKey, path.join(LAMHA_MEDIA_DIR, fileName), type, size);
        } catch (e) {
          externalStatus.lastError = externalSafeError(e);
          try { fs.unlinkSync(path.join(LAMHA_MEDIA_DIR, fileName)); } catch (_) {}
          return sendJson(res, 503, { ok: false, error: 'ما انحفظ الفيديو في التخزين الخارجي، فما نشرناه. جرّب مرة ثانية' });
        }
      }
      const post = { id, handle: me.handle, name: me.name, cap, tags, kind: 'video',
        mediaFile: fileName, mediaKey, mediaType: type, mediaBytes: size, at: Date.now(), likes: [], comments: [], views: 0,
        edit, visibility, commentsOff, location, allowDuet, allowStitch };
      lamha.posts.push(post);
      lamhaPruneMedia(post.id);
      saveLamha();
      return sendJson(res, 201, { ok: true, post: lamhaPublicPost(post, me), videoMaxBytes: LAMHA_VIDEO_MAX_BYTES });
    });
  });
}


async function handleLamha(req, res, pathname) {
  lamhaCors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const me = lamhaUser(req);
  if (pathname.startsWith('/api/lamha/google/')) return handleLamhaGoogle(req, res, pathname);
  const mMedia = pathname.match(/^\/api\/lamha\/media\/([\w-]+)$/);
  if (mMedia && (req.method === 'GET' || req.method === 'HEAD')) return lamhaServeMedia(req, res, mMedia[1]);

  /* Private messages between real accounts (Mohammed asked to develop
     Lamha; DMs were the biggest not-built piece). Stored on the server
     account, recipient's messagesWho setting and blocks enforced. */
  if (pathname === '/api/lamha/messages' && (req.method === 'GET' || req.method === 'POST')) {
    if (!me) return sendJson(res, 401, { ok: false, error: 'سجّل دخولك بحسابك الحقيقي عشان تراسل الناس' });
    const pubMsg = m => ({ id: m.id, from: m.from, to: m.to, text: m.text||'', image: m.image||'', audio: m.audio||'', at: m.at, read: !!m.read });
    if (req.method === 'GET') {
      const withH = String(new URL(req.url, 'http://localhost').searchParams.get('with') || '').replace(/^@/, '');
      if (withH) {
        const other = lamha.users[usernameKey(withH)];
        if (!other) return sendJson(res, 404, { ok: false, code: 'RECIPIENT_NOT_FOUND', error: 'هذا الحساب مو موجود في لمحة' });
        const thread = lamha.messages.filter(m =>
          (m.from === me.handle && m.to === other.handle) || (m.from === other.handle && m.to === me.handle));
        let changed = false;
        thread.forEach(m => { if (m.to === me.handle && !m.read) { m.read = true; changed = true; } });
        if (changed) saveLamha();
        return sendJson(res, 200, { ok: true, with: { handle: other.handle, name: other.name, avatar: other.avatar || '' },
          messages: thread.slice(-200).map(pubMsg) });
      }
      const byOther = new Map();
      for (const m of lamha.messages) {
        if (m.from !== me.handle && m.to !== me.handle) continue;
        const otherH = m.from === me.handle ? m.to : m.from;
        const cur = byOther.get(otherH) || { handle: otherH, lastText: '', lastAt: 0, unread: 0, mine: false };
        if (m.at >= cur.lastAt) { cur.lastText = m.text || (m.image ? '📷 صورة' : m.audio ? '🎙 رسالة صوتية' : ''); cur.lastAt = m.at; cur.mine = m.from === me.handle; }
        if (m.to === me.handle && !m.read) cur.unread++;
        byOther.set(otherH, cur);
      }
      const conversations = [...byOther.values()].sort((a, b) => b.lastAt - a.lastAt).map(c => {
        const u = lamha.users[usernameKey(c.handle)] || {};
        return { ...c, name: u.name || c.handle, avatar: u.avatar || '' };
      });
      return sendJson(res, 200, { ok: true, conversations,
        unreadTotal: conversations.reduce((n, c) => n + c.unread, 0) });
    }
    let body; try { body = await readJsonBody(req, 3000000); } catch (e) { return sendJson(res, 400, { ok: false, error: 'الصورة أو الصوت أكبر من حد الخادم المجاني، جرّب أصغر' }); }
    const other = lamha.users[usernameKey(String(body.to || '').replace(/^@/, ''))];
    const text = cleanText(body.text || '', 1000);
    const image = typeof body.image === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(body.image) && body.image.length <= 2200000 ? body.image : '';
    const audio = typeof body.audio === 'string' && /^data:audio\/(webm|mp4|mpeg|ogg|x-m4a|aac);codecs=[\w.]+;base64,[A-Za-z0-9+/=]+$|^data:audio\/(webm|mp4|mpeg|ogg|x-m4a|aac);base64,[A-Za-z0-9+/=]+$/.test(body.audio) && body.audio.length <= 1400000 ? body.audio : '';
    if ((body.image && !image) || (body.audio && !audio)) return sendJson(res, 400, { ok: false, error: 'الصورة أو الصوت بصيغة أو حجم ما يقدر عليه الخادم المجاني' });
    if (!other) return sendJson(res, 404, { ok: false, code: 'RECIPIENT_NOT_FOUND', error: 'هذا الحساب مو موجود في لمحة، لازم يسجّل حسابًا حقيقيًا أولًا' });
    if (other.handle === me.handle) return sendJson(res, 400, { ok: false, error: 'ما تقدر ترسل رسالة لنفسك' });
    if (!text && !image && !audio) return sendJson(res, 400, { ok: false, error: 'اكتب رسالتك أو اختر صورة أولًا' });
    if (lamhaBlocked(me.handle, other.handle)) return sendJson(res, 403, { ok: false, error: 'المراسلة مقفلة بينك وبين هذا الحساب' });
    const who = lamhaSettings(other).messagesWho;
    if (who === 'off') return sendJson(res, 403, { ok: false, error: '@' + other.handle + ' قافل الرسائل الخاصة' });
    if (who === 'following' && !(other.following || []).includes(me.handle))
      return sendJson(res, 403, { ok: false, error: '@' + other.handle + ' يستقبل الرسائل من اللي يتابعهم بس' });
    const modMsg = text ? lamhaModerate(me, text, 'message') : null;
    if (modMsg) return sendJson(res, modMsg.status, modMsg.body);
    const msg = { id: crypto.randomBytes(8).toString('hex'), from: me.handle, to: other.handle, text, image, audio, at: Date.now(), read: false };
    lamha.messages.push(msg);
    saveLamha();
    return sendJson(res, 201, { ok: true, message: pubMsg(msg) });
  }

  /* Support/help linked to Mohammed's assistant: send a problem, get a
     ticket id, and see the assistant's reply + improvement status. */
  if (pathname === '/api/lamha/support' && req.method === 'POST') {
    if (lamhaSupportRateLimited(req, me))
      return sendJson(res, 429, { ok: false, error: 'بلاغات كثيرة في ساعة واحدة، انتظر شوي وجرّب مرة ثانية' });
    let body; try { body = await readJsonBody(req, 16384); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const kind = body.kind === 'complaint' ? 'complaint' : 'support';
    const complaintType = kind === 'complaint'
      ? (LAMHA_COMPLAINT_TYPES.includes(body.complaintType) ? body.complaintType : 'شكوى ثانية') : '';
    const category = kind === 'complaint' ? complaintType
      : (LAMHA_SUPPORT_CATEGORIES.includes(body.category) ? body.category : 'مشكلة ثانية');
    const target = kind === 'complaint' ? cleanText(body.target || '', 200) : '';
    const priority = kind === 'complaint'
      ? (LAMHA_COMPLAINT_PRIORITIES.includes(body.priority) ? body.priority : 'عادية') : '';
    const desiredAction = kind === 'complaint'
      ? (LAMHA_COMPLAINT_DESIRED.includes(body.desiredAction) ? body.desiredAction : 'مراجعة الشكوى') : '';
    const message = cleanText(body.message || '', 1200);
    const steps = cleanText(body.steps || '', 1200);
    if (message.length < 5)
      return sendJson(res, 400, { ok: false, error: 'اكتب المشكلة بكلمات واضحة عشان أقدر أحسّنها' });
    const now = Date.now();
    const ticket = { id: 'LH-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      handle: me ? me.handle : '', name: me ? me.name : cleanText(body.name || 'زائر', 30),
      kind, category, complaintType, target, priority, desiredAction, message, steps, diagnostics: lamhaCleanDiagnostics(body.diagnostics),
      status: 'received', reply: '', assignee: 'مساعد محمد', at: now, updatedAt: now };
    lamha.supportTickets.push(ticket);
    /* Complaints app linked to the admin program: investigate at once —
       search the named person, see the reason, auto-ban (see above). */
    const investigation = kind === 'complaint' ? lamhaInvestigateComplaint(ticket) : null;
    saveLamha();
    return sendJson(res, 201, { ok: true, ticket: lamhaPublicTicket(ticket, false),
      note: investigation ? investigation.outcome
        : 'وصل بلاغك لقائمة دعم لمحة عند مساعد محمد. الرد وحالة التحسين يظهران هنا في مركز المساعدة.' });
  }
  if (pathname === '/api/lamha/support/mine' && req.method === 'GET') {
    if (!me) return sendJson(res, 401, { ok: false, error: 'سجّل دخولك عشان تشوف بلاغاتك وردود الدعم' });
    const tickets = lamha.supportTickets.filter(t => t.handle === me.handle)
      .sort((a, b) => b.at - a.at).slice(0, 50).map(t => lamhaPublicTicket(t, false));
    return sendJson(res, 200, { ok: true, tickets });
  }
  if (pathname === '/api/lamha/support/owner-claim' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req, 4096); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const secret = String(body.secret || '').trim();
    if (secret.length < 32) return sendJson(res, 400, { ok: false, error: 'سر الجهاز قصير' });
    const hash = lamhaOwnerSecretHash(secret);
    if (!lamha.supportOwnerHash || lamha.supportOwnerHash === hash) {
      const fresh = !lamha.supportOwnerHash;
      lamha.supportOwnerHash = hash; saveLamha();
      return sendJson(res, fresh ? 201 : 200, { ok: true, claimed: true,
        note: 'انربط جوالك بصندوق الشكاوى الواردة، والشكاوى تجيك مباشرة وتلقائيًا.' });
    }
    /* A different device: only the Render admin token may move the inbox. */
    const expected = String(process.env.LAMHA_SUPPORT_ADMIN_TOKEN || '').trim();
    const got = String(req.headers['x-lamha-support-token'] || '').trim();
    let adminOk = false;
    if (expected && got && expected.length === got.length) {
      try { adminOk = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got)); } catch (e) {}
    }
    if (!adminOk) return sendJson(res, 409, { ok: false, code: 'OWNER_CLAIMED',
      error: 'صندوق الشكاوى مربوط بجوال ثانٍ أصلًا' });
    lamha.supportOwnerHash = hash; saveLamha();
    return sendJson(res, 200, { ok: true, claimed: true, moved: true });
  }
  if (pathname === '/api/lamha/support/admin' && req.method === 'GET') {
    if (!lamhaSupportAdminReady())
      return sendJson(res, 503, { ok: false, code: 'SUPPORT_ADMIN_NOT_CONFIGURED',
        error: 'قائمة الدعم موجودة، بس مفتاح قراءتها لسا ما انحط في إعدادات الخادم' });
    if (!lamhaSupportAdmin(req)) return sendJson(res, 401, { ok: false, error: 'مفتاح الدعم خطأ' });
    lamhaInvestigatePendingComplaints();
    const tickets = lamha.supportTickets.slice().sort((a, b) => b.at - a.at)
      .slice(0, 200).map(t => lamhaPublicTicket(t, true));
    return sendJson(res, 200, { ok: true, tickets });
  }
  const mSupportAdmin = pathname.match(/^\/api\/lamha\/support\/admin\/([\w-]+)$/);
  if (mSupportAdmin && req.method === 'POST') {
    if (!lamhaSupportAdminReady())
      return sendJson(res, 503, { ok: false, code: 'SUPPORT_ADMIN_NOT_CONFIGURED',
        error: 'مفتاح الدعم لسا ما انحط في إعدادات الخادم' });
    if (!lamhaSupportAdmin(req)) return sendJson(res, 401, { ok: false, error: 'مفتاح الدعم خطأ' });
    const ticket = lamha.supportTickets.find(t => t.id === mSupportAdmin[1]);
    if (!ticket) return sendJson(res, 404, { ok: false, error: 'البلاغ مو موجود' });
    let body; try { body = await readJsonBody(req, 8192); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    if (body.status !== undefined) {
      if (!LAMHA_SUPPORT_STATUSES.includes(body.status))
        return sendJson(res, 400, { ok: false, error: 'حالة بلاغ غير صحيحة' });
      ticket.status = body.status;
    }
    if (body.reply !== undefined) ticket.reply = cleanText(body.reply || '', 1200);
    ticket.updatedAt = Date.now();
    saveLamha();
    return sendJson(res, 200, { ok: true, ticket: lamhaPublicTicket(ticket, true) });
  }

  /* AI moderation admin app (linked to Lamha): dashboard + actions.
     Opens on Mohammed's phone with no code to type (device claim
     above); the Render admin token stays as the transfer/reset path. */
  if (pathname === '/api/lamha/moderation/owner-claim' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req, 4096); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const secret = String(body.secret || '').trim();
    if (secret.length < 32) return sendJson(res, 400, { ok: false, error: 'سر الجهاز قصير' });
    const hash = lamhaOwnerSecretHash(secret);
    if (!lamha.adminOwnerHash || lamha.adminOwnerHash === hash) {
      const fresh = !lamha.adminOwnerHash;
      lamha.adminOwnerHash = hash; saveLamha();
      return sendJson(res, fresh ? 201 : 200, { ok: true, claimed: true,
        note: 'انربط جوالك بلوحة إدارة لمحة، وتفتح وحدها بلا رمز.' });
    }
    const expected = String(process.env.LAMHA_SUPPORT_ADMIN_TOKEN || '').trim();
    const got = String(req.headers['x-lamha-support-token'] || '').trim();
    let adminOk = false;
    if (expected && got && expected.length === got.length) {
      try { adminOk = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got)); } catch (e) {}
    }
    if (!adminOk) return sendJson(res, 409, { ok: false, code: 'ADMIN_OWNER_CLAIMED',
      error: 'لوحة الإدارة مربوطة بجوال ثانٍ أصلًا' });
    lamha.adminOwnerHash = hash; saveLamha();
    return sendJson(res, 200, { ok: true, claimed: true, moved: true });
  }
  if (pathname === '/api/lamha/moderation/admin' && req.method === 'GET') {
    if (!lamhaModerationAdminReady())
      return sendJson(res, 503, { ok: false, code: 'SUPPORT_ADMIN_NOT_CONFIGURED',
        error: 'لوحة الإدارة لسا ما انربطت بجوال' });
    if (!lamhaModerationAdmin(req)) return sendJson(res, 401, { ok: false, error: 'هذا الجوال مو مربوط بلوحة الإدارة' });
    lamhaInvestigatePendingComplaints();
    const users = Object.values(lamha.users);
    const complaints = lamha.supportTickets.filter(t => t.kind === 'complaint')
      .sort((a, b) => b.at - a.at).slice(0, 100).map(t => lamhaPublicTicket(t, true));
    const banned = users.filter(u => lamhaBanned(u)).map(u => ({
      handle: u.handle, name: u.name, avatar: u.avatar || '', ...lamhaBanInfo(u) }));
    const posts = lamha.posts.slice().sort((a, b) => b.at - a.at).slice(0, 60).map(post => ({
      ...lamhaPublicPost(post, null), reports: (post.reports || []).length,
      moderationHidden: !!post.moderationHidden, authorBanned: lamhaBanned(lamha.users[usernameKey(post.handle)]) }));
    return sendJson(res, 200, { ok: true, settings: lamhaModSettings(),
      stats: { users: users.length, posts: lamha.posts.length, lives: lamhaLiveList().length,
        banned: banned.length, actions: lamha.moderationLog.length,
        autoBans: lamha.moderationLog.filter(x => String(x.action).includes('ban')).length,
        hiddenPosts: lamha.posts.filter(x => x.moderationHidden).length,
        reportedPosts: lamha.posts.filter(x => (x.reports || []).length).length,
        complaints: complaints.length,
        complaintAutoBans: complaints.filter(t => t.investigation &&
          String(t.investigation.action).includes('ban')).length },
      log: lamha.moderationLog.slice().sort((a, b) => b.at - a.at).slice(0, 100),
      banned, posts, lives: lamhaLiveList(), complaints,
      assistantQuestions: lamha.supportTickets
        .filter(t => t.diagnostics && t.diagnostics.page === 'admin-assistant')
        .sort((x, y) => y.at - x.at).slice(0, 20).map(t => lamhaPublicTicket(t, true)),
      accounts: users.map(u => ({ handle: u.handle, name: u.name, avatar: u.avatar || '',
        posts: lamha.posts.filter(x => x.handle === u.handle).length, ...lamhaBanInfo(u) }))
        .sort((a, b) => (b.banned - a.banned) || (b.strikes - a.strikes)).slice(0, 100) });
  }
  if (pathname === '/api/lamha/moderation/assistant' && req.method === 'POST') {
    if (!lamhaModerationAdminReady())
      return sendJson(res, 503, { ok: false, code: 'SUPPORT_ADMIN_NOT_CONFIGURED',
        error: 'لوحة الإدارة لسا ما انربطت بجوال' });
    if (!lamhaModerationAdmin(req)) return sendJson(res, 401, { ok: false, error: 'هذا الجوال مو مربوط بلوحة الإدارة' });
    let body; try { body = await readJsonBody(req, 8192); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const question = cleanText(body.question || '', 500);
    if (question.length < 2) return sendJson(res, 400, { ok: false, error: 'اكتب سؤالك لمساعد الإدارة' });
    if (body.askAssistant) {
      const now = Date.now();
      const ticket = { id: 'LH-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
        handle: '', name: 'محمد (تطبيق الإدارة)', kind: 'support', category: 'مشكلة ثانية',
        complaintType: '', target: '', priority: '', desiredAction: '',
        message: '[من تطبيق الإدارة — سؤال لمساعد محمد] ' + question, steps: '',
        diagnostics: { page: 'admin-assistant' }, status: 'received', reply: '',
        assignee: 'مساعد محمد', at: now, updatedAt: now };
      lamha.supportTickets.push(ticket);
        saveLamha();
      return sendJson(res, 201, { ok: true, ticket: lamhaPublicTicket(ticket, true),
        answer: 'أرسلت سؤالك لمساعد محمد برقم ' + ticket.id + ' ✓ بصراحة: الخادم المجاني ما يقدر يناديه وحده لحظة السؤال، فردّه بيظهر هنا أول ما يقرأ قائمته. ولو نسخت سؤالك في محادثتك معه بيصله الآن.' });
    }
    lamhaInvestigatePendingComplaints();
    return sendJson(res, 200, { ok: true, ...lamhaAssistantAnswer(question) });
  }
  if (pathname === '/api/lamha/moderation/admin/action' && req.method === 'POST') {
    if (!lamhaModerationAdminReady())
      return sendJson(res, 503, { ok: false, code: 'SUPPORT_ADMIN_NOT_CONFIGURED',
        error: 'لوحة الإدارة لسا ما انربطت بجوال' });
    if (!lamhaModerationAdmin(req)) return sendJson(res, 401, { ok: false, error: 'هذا الجوال مو مربوط بلوحة الإدارة' });
    let body; try { body = await readJsonBody(req, 8192); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const action = String(body.action || '');
    if (action === 'settings') {
      lamha.moderationSettings = { enabled: body.enabled !== false, autoBan: body.autoBan !== false };
      lamhaModLog({ handle: '', name: 'محمد', source: 'admin-app', cats: [], label: 'إعدادات الرقابة',
        score: 0, excerpt: JSON.stringify(lamha.moderationSettings), action: 'settings', days: 0, permanent: false, strikes: 0 });
      saveLamha();
      return sendJson(res, 200, { ok: true, settings: lamhaModSettings() });
    }
    if (action === 'ban' || action === 'unban') {
      const target = lamha.users[usernameKey(String(body.handle || '').replace(/^@/, ''))];
      if (!target) return sendJson(res, 404, { ok: false, error: 'الحساب مو موجود' });
      const m = lamhaModState(target);
      if (action === 'unban') {
        m.permanent = false; m.bannedUntil = 0; m.reason = '';
        m.history.push({ at: Date.now(), action: 'unban', reason: cleanText(body.reason || 'فك الحظر من الإدارة', 120), source: 'admin-app' });
        lamhaModLog({ handle: target.handle, name: target.name, source: 'admin-app', cats: [], label: 'فك حظر',
          score: 0, excerpt: cleanText(body.reason || '', 200), action: 'unban', days: 0, permanent: false, strikes: m.strikes });
      } else {
        const permanent = !!body.permanent;
        const days = Math.min(365, Math.max(1, Number(body.days) || 7));
        m.strikes += 1;
        lamhaApplyBan(target, cleanText(body.reason || 'حظر من إدارة لمحة', 160), days, permanent, 'admin-app');
        lamhaModLog({ handle: target.handle, name: target.name, source: 'admin-app', cats: [], label: m.reason,
          score: 0, excerpt: cleanText(body.reason || '', 200), action: permanent ? 'permanent-ban' : 'manual-ban',
          days: permanent ? 0 : days, permanent, strikes: m.strikes });
      }
      saveLamha();
      return sendJson(res, 200, { ok: true, handle: target.handle, ...lamhaBanInfo(target) });
    }
    if (action === 'deletePost' || action === 'hidePost' || action === 'unhidePost') {
      const post = lamha.posts.find(x => x.id === String(body.postId || ''));
      if (!post) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
      /* Moderation never permanently deletes owner content (Mohammed
         2026-12-30): deletePost from admin app becomes hide. */
      post.moderationHidden = action !== 'unhidePost';
      lamhaModLog({ handle: post.handle, name: post.name || '', source: 'admin-app', cats: [],
        label: action === 'unhidePost' ? 'إظهار منشور/فيديو' : 'إخفاء منشور/فيديو (بدون حذف نهائي)',
        score: 0, excerpt: cleanText(post.cap || '', 200), action, days: 0, permanent: false, strikes: 0 });
      saveLamha();
      return sendJson(res, 200, { ok: true, postId: post.id, action });
    }
    if (action === 'endLive') {
      const live = lamhaLives.get(String(body.liveId || ''));
      if (!live) return sendJson(res, 404, { ok: false, error: 'البث انتهى أو مو موجود' });
      lamhaCloseLiveHistory(live); lamhaLives.delete(live.id);
      lamhaModLog({ handle: live.host, name: live.name, source: 'admin-app', cats: [], label: 'إنهاء بث مباشر',
        score: 0, excerpt: cleanText(live.title || '', 200), action: 'endLive', days: 0, permanent: false, strikes: 0 });
      saveLamha();
      return sendJson(res, 200, { ok: true, liveId: live.id, action });
    }
    return sendJson(res, 400, { ok: false, error: 'إجراء إدارة غير معروف' });
  }
  if (pathname === '/api/lamha/search' && req.method === 'GET') {
    const norm = v => String(v || '').toLowerCase().replace(/^[@#]+/, '')
      .replace(/[\u064b-\u0652\u0640]/g, '').replace(/[إأآ]/g, 'ا')
      .replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').trim();
    const q = norm(new URL(req.url, 'http://localhost').searchParams.get('q') || '');
    const accounts = Object.values(lamha.users)
      .filter(u => !lamhaBanned(u) && (!me || !lamhaBlocked(me.handle, u.handle)) &&
        (!q || norm(u.handle + ' ' + u.name + ' ' + lamhaCleanCountry(u.country) + ' ' + lamhaCleanLanguage(u.language)).includes(q)))
      .sort((a, b) => (norm(b.handle) === q) - (norm(a.handle) === q))
      .slice(0, 50)
      .map(u => ({ handle: u.handle, name: u.name, avatar: u.avatar || '',
        country: lamhaCleanCountry(u.country), language: lamhaCleanLanguage(u.language),
        private: lamhaSettings(u).private, mine: !!(me && me.handle === u.handle),
        followers: Object.values(lamha.users).filter(x => (x.following || []).includes(u.handle)).length,
        followingByMe: !!(me && (me.following || []).includes(u.handle)), friendByMe: !!(me && (me.following || []).includes(u.handle)) }));
    const posts = lamha.posts.slice().sort((a, b) => b.at - a.at)
      .filter(post => lamhaCanSeePost(post, me) &&
        (!q || norm(post.cap + ' ' + (post.tags || '') + ' ' + post.handle + ' ' + post.name).includes(q)))
      .slice(0, 50).map(post => lamhaPublicPost(post, me));
    return sendJson(res, 200, { ok: true, accounts, posts });
  }
  if (pathname === '/api/lamha/feed' && req.method === 'GET') {
    const posts = lamha.posts.slice().sort((a, b) => b.at - a.at)
      .filter(p => lamhaCanSeePost(p, me)).slice(0, 100)
      .map(p => lamhaPublicPost(p, me));
    const accounts = Object.values(lamha.users)
      .filter(u => !lamhaBanned(u) && (!me || !lamhaBlocked(me.handle, u.handle)))
      .map(u => ({ handle: u.handle, name: u.name, avatar: u.avatar || '',
        country: lamhaCleanCountry(u.country), language: lamhaCleanLanguage(u.language),
        private: lamhaSettings(u).private, mine: !!(me && me.handle === u.handle),
        followingByMe: !!(me && (me.following || []).includes(u.handle)), friendByMe: !!(me && (me.following || []).includes(u.handle)) }));
    return sendJson(res, 200, { ok: true, global: true, posts, accounts, lives: lamhaLiveList(),
      users: Object.keys(lamha.users).length, videoMaxBytes: LAMHA_VIDEO_MAX_BYTES, googleConfigured: lamhaGoogleConfigured(),
      me: me ? lamhaPublicUser(me, me) : null });
  }
  if ((pathname === '/api/lamha/register' || pathname === '/api/lamha/login') && req.method === 'POST') {
    if (authRateLimited(req)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة، انتظر شوي وحاول مرة ثانية' });
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    let handle = String(body.handle || '').trim().replace(/^@/, '').replace(/\s+/g, '_');
    const email = String(body.email || '').trim().toLowerCase();
    const name = cleanText(body.name || handle, 30) || handle;
    const password = String(body.password || '');
    if (password.length < 6 || password.length > 72) return sendJson(res, 400, { ok: false, error: 'كلمة المرور 6 أحرف على الأقل' });
    let hk = usernameKey(handle);
    if (pathname === '/api/lamha/register') {
      if (lamhaModSettings().enabled && lamhaModAnalyze(handle + ' ' + name).violation)
        return sendJson(res, 400, { ok: false, code: 'MODERATION_NAME', error: 'الاسم أو اسم المستخدم فيه إساءة أو محتوى غير لائق، اختر اسمًا ثانيًا' });
      if (!validUsername(handle)) return sendJson(res, 400, { ok: false, error: 'اسم المستخدم من 3 إلى 24 حرفًا أو رقمًا' });
      if (!validEmail(email)) return sendJson(res, 400, { ok: false, code: 'EMAIL_REQUIRED', error: 'اكتب بريدًا إلكترونيًا صحيحًا؛ كل بريد لحساب واحد فقط' });
      /* Hash first, then check + insert with no await between them, so
         two simultaneous requests with the same email cannot both pass. */
      const passwordRecord = await makePasswordRecord(password);
      if (lamha.users[hk]) return sendJson(res, 409, { ok: false, code: 'HANDLE_TAKEN', error: 'اسم المستخدم موجود، سجّل دخول أو اختر اسمًا ثانيًا' });
      if (lamhaEmailOwner(email))
        return sendJson(res, 409, { ok: false, code: 'EMAIL_TAKEN', error: 'هذا البريد مستخدم لحساب واحد فقط، ما يقدر أي شخص ينشئ حسابًا ثانيًا به. سجّل دخول بحسابك أو استخدم بريدًا ثانيًا' });
      lamha.users[hk] = { handle, name, email, authProvider: 'password', passwordSet: true, password: passwordRecord,
        country: lamhaCleanCountry(body.country) || 'YE', language: lamhaCleanLanguage(body.language) || 'ar',
        following: [], bio: '', avatar: '', cover: '', pinned: [],
        createdAt: new Date().toISOString() };
      saveLamha();
    } else {
      let u = lamha.users[hk];
      if (!u && email) u = lamhaEmailOwner(email);
      if (!u || !(await verifyPassword(password, u.password)))
        return sendJson(res, 401, { ok: false, error: 'اسم المستخدم أو البريد أو كلمة المرور خطأ' });
      if (lamhaBanned(u)) return sendJson(res, 403, lamhaBannedResponse(u));
      handle = u.handle; hk = usernameKey(handle);
    }
    const u = lamha.users[hk];
    const token = crypto.randomBytes(32).toString('base64url');
    lamhaSessionSet(token, hk); saveLamha();
    return sendJson(res, pathname.endsWith('register') ? 201 : 200,
      { ok: true, token, me: lamhaPublicUser(u, u) });
  }
  if (pathname === '/api/lamha/profile' && req.method === 'GET') {
    const q = new URL(req.url, 'http://localhost').searchParams.get('handle') || '';
    const u = lamha.users[usernameKey(String(q).replace(/^@/, ''))];
    if (!u || (lamhaBanned(u) && !(me && me.handle === u.handle))) return sendJson(res, 404, { ok: false, error: 'الحساب مو موجود' });
    const pinned = u.pinned || [];
    const locked = lamhaSettings(u).private && !(me && me.handle === u.handle) &&
      !lamha.posts.some(p => p.handle === u.handle && lamhaCanSeePost(p, me)) &&
      !((u.closeFriends || []).includes(me && me.handle));
    const posts = (locked ? [] : lamha.posts.filter(p => p.handle === u.handle && lamhaCanSeePost(p, me)))
      .sort((a, b) => (pinned.includes(b.id) - pinned.includes(a.id)) || (b.at - a.at))
      .map(p => lamhaPublicPost(p, me));
    const reposts = locked ? [] : lamha.posts
      .filter(p => (p.reposts || []).includes(u.handle) && lamhaCanSeePost(p, me))
      .sort((a, b) => b.at - a.at).map(p => lamhaPublicPost(p, me));
    const user = lamhaPublicUser(u, me); user.privateLocked = !!locked;
    return sendJson(res, 200, { ok: true, user, posts, reposts });
  }
  const mView = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/view$/);
  if (mView && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mView[1]);
    if (!post || !lamhaCanSeePost(post, me)) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
    /* Mohammed circled the views: a real play counts even when the
       owner watches his own video (client sends it once per opening). */
    post.views = (post.views || 0) + 1; saveLamha();
    return sendJson(res, 200, { ok: true, views: post.views || 0 });
  }
  if (!me) return sendJson(res, 401, { ok: false, error: 'لازم تسجل دخول بحسابك في لمحة أولًا' });
  if (lamhaBanned(me)) return sendJson(res, 403, lamhaBannedResponse(me));
  if (pathname === '/api/lamha/settings' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const cur = lamhaSettings(me), inc = (body && body.settings) || {};
    for (const k of ['private','reuse','downloads','followingVisible','likedVisible','notifyLike','notifyComment','notifyFollow','notifyLive','dataSaver','followingFirst','restrictedMode','sciencePage','businessAccount'])
      if (inc[k] !== undefined) cur[k] = !!inc[k];
    for (const k of ['commentsWho','mentionsWho','messagesWho'])
      if (['all','following','off'].includes(inc[k])) cur[k] = inc[k];
    if (Array.isArray(inc.keywordFilters))
      cur.keywordFilters = [...new Set(inc.keywordFilters.map(x => cleanText(x, 30)).filter(Boolean))].slice(0, 20);
    if (Array.isArray(inc.topics))
      cur.topics = [...new Set(inc.topics.filter(x => ['علوم وتقنية','رياضة','طبخ','سفر','ألعاب','فن','تعليم','أخبار','كوميديا','طبيعة'].includes(x)))].slice(0, 10);
    if (Array.isArray(inc.familyAccounts))
      cur.familyAccounts = [...new Set(inc.familyAccounts.map(x => String(x || '').replace(/^@/, '').trim()).filter(h => h && h !== me.handle && lamha.users[usernameKey(h)]))].slice(0, 5);
    for (const k of ['heirHandle','recoveryFriend'])
      if (inc[k] !== undefined) { const h = String(inc[k] || '').replace(/^@/, '').trim();
        cur[k] = (h && h !== me.handle && lamha.users[usernameKey(h)]) ? h : ''; }
    me.settings = cur; saveLamha();
    return sendJson(res, 200, { ok: true, me: lamhaPublicUser(me, me) });
  }
  if (pathname === '/api/lamha/posts/deleted' && req.method === 'GET') {
    /* No auto-purge: owner-deleted posts stay restorable until the owner
       permanently deletes them himself. */
    const deleted = lamha.posts.filter(x => x.handle === me.handle && x.deletedAt)
      .sort((a, b) => b.deletedAt - a.deletedAt)
      .map(x => Object.assign(lamhaPublicPost(x, me),
        { deletedAt: x.deletedAt, daysLeft: null }));
    return sendJson(res, 200, { ok: true, deleted });
  }
  if ((pathname === '/api/lamha/block' || pathname === '/api/lamha/close-friend' || pathname === '/api/lamha/mute') && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const target = lamha.users[usernameKey(String(body.handle || '').replace(/^@/, ''))];
    if (!target || target.handle === me.handle) return sendJson(res, 400, { ok: false, error: 'الحساب مو موجود' });
    const key = pathname.endsWith('block') ? 'blocked' : pathname.endsWith('mute') ? 'muted' : 'closeFriends';
    me[key] = me[key] || [];
    const i = me[key].indexOf(target.handle);
    if (i >= 0) me[key].splice(i, 1); else me[key].push(target.handle);
    if (key === 'blocked' && i < 0) me.following = (me.following || []).filter(h => h !== target.handle);
    saveLamha();
    return sendJson(res, 200, { ok: true, me: lamhaPublicUser(me, me) });
  }
  if (pathname === '/api/lamha/password' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    if (me.passwordSet !== false && !(await verifyPassword(String(body.old || ''), me.password)))
      return sendJson(res, 401, { ok: false, error: 'كلمة المرور الحالية خطأ' });
    const np = String(body.new || '');
    if (np.length < 6 || np.length > 72) return sendJson(res, 400, { ok: false, error: 'كلمة المرور الجديدة 6 أحرف على الأقل' });
    me.password = await makePasswordRecord(np); me.passwordSet = true;
    if (me.authProvider === 'google') me.authProvider = 'password+google';
    saveLamha();
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/lamha/export' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, exportedAt: new Date().toISOString(),
      account: { handle: me.handle, name: me.name, email: me.email || '', googleLinked: !!me.googleSub, authProvider: me.authProvider || 'password', bio: me.bio || '', links: lamhaCleanLinks(me.links), whatsapp: lamhaCleanWhatsapp(me.whatsapp), createdAt: me.createdAt || null,
        following: me.following || [], settings: lamhaSettings(me),
        blocked: me.blocked || [], closeFriends: me.closeFriends || [] },
      posts: lamha.posts.filter(p => p.handle === me.handle).map(p => lamhaPublicPost(p, me)) });
  }
  if (pathname === '/api/lamha/delete-account' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const googleOnly = me.passwordSet === false;
    if (googleOnly ? String(body.confirm || '') !== 'حذف'
        : !(await verifyPassword(String(body.password || ''), me.password)))
      return sendJson(res, 401, { ok: false, error: googleOnly ? 'اكتب «حذف» عشان نحذف حساب جوجل نهائيًا' : 'كلمة المرور خطأ، ما انحذف حسابك' });
    for (const p of lamha.posts.filter(p => p.handle === me.handle)) lamhaDeleteMediaFiles(p);
    lamha.posts = lamha.posts.filter(p => p.handle !== me.handle);
    lamha.supportTickets = lamha.supportTickets.filter(t => t.handle !== me.handle);
    Object.values(lamha.users).forEach(u => { u.following = (u.following || []).filter(h => h !== me.handle); });
    delete lamha.users[usernameKey(me.handle)];
    lamhaSessionRevokeHandle(me.handle);
    saveLamha();
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/lamha/analytics' && req.method === 'GET') {
    const mine = lamha.posts.filter(p => p.handle === me.handle && !p.deletedAt);
    return sendJson(res, 200, { ok: true, analytics: {
      topPosts: mine.slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 10)
        .map(p => ({ id: p.id, cap: p.cap, at: p.at, views: p.views || 0,
          likes: (p.likes || []).length, comments: (p.comments || []).length })),
      posts: mine.length,
      views: mine.reduce((n, p) => n + (p.views || 0), 0),
      likes: mine.reduce((n, p) => n + (p.likes || []).length, 0),
      comments: mine.reduce((n, p) => n + (p.comments || []).length, 0),
      followers: Object.values(lamha.users).filter(x => (x.following || []).includes(me.handle)).length,
      following: (me.following || []).length } });
  }
  // ===== live broadcast: signaling only on the free server, video is
  // peer-to-peer WebRTC between phones (no recording, may fail on some
  // networks without a TURN relay, which costs money) =====
  if (pathname === '/api/lamha/live/start' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { body = {}; }
    const modLive = lamhaModerate(me, String(body.title || '') + ' ' + String(body.topic || ''), 'live-title');
    if (modLive) return sendJson(res, modLive.status, modLive.body);
    for (const [id, l] of lamhaLives) if (l.host === me.handle) lamhaLives.delete(id);
    const id = 'live' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    lamhaLives.set(id, { id, host: me.handle, name: me.name, avatar: me.avatar || '',
      title: cleanText(body.title || '', 80) || ('بث ' + me.name),
      topic: cleanText(body.topic || 'عام', 30) || 'عام',
      visibility: ['public', 'followers', 'close'].includes(body.visibility) ? body.visibility : 'public',
      commentsOff: !!body.commentsOff, at: Date.now(),
      lastSeen: Date.now(), viewers: new Set(), viewerInfo: new Map(), guests: new Map(), invites: new Set(), signals: [], chat: [] });
    { const l = lamhaLives.get(id);
      (lamha.liveHistory = lamha.liveHistory || []).push({ id, host: l.host, name: l.name, title: l.title, topic: l.topic,
        visibility: l.visibility, commentsOff: l.commentsOff, startedAt: l.at, endedAt: 0,
        peakViewers: 0, guests: [], chat: [] });
      saveLamha(); }
    return sendJson(res, 201, { ok: true, live: lamhaLiveList().find(l => l.id === id) });
  }
  const mLive = pathname.match(/^\/api\/lamha\/live\/([\w-]+)\/(end|join|leave|signal|signals|chat|guest-request|guest-invite|guest-accept|guest-remove|guest-decline)$/);
  if (mLive) {
    lamhaLiveList(); // prune stale
    const live = lamhaLives.get(mLive[1]);
    if (!live) return sendJson(res, 404, { ok: false, error: 'البث انتهى أو مو موجود' });
    const action = mLive[2];
    if (action === 'end' && req.method === 'POST') {
      if (live.host !== me.handle) return sendJson(res, 403, { ok: false, error: 'هذا مو بثك' });
      lamhaCloseLiveHistory(live); lamhaLives.delete(live.id); saveLamha();
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'join' && req.method === 'POST') {
      if (lamhaBlocked(me.handle, live.host)) return sendJson(res, 403, { ok: false, error: 'ما تقدر تدخل هذا البث' });
      if (live.host !== me.handle && live.visibility === 'followers' && !(me.following || []).includes(live.host))
        return sendJson(res, 403, { ok: false, error: 'هذا البث للي يتابعون صاحب الحساب بس' });
      if (live.host !== me.handle && live.visibility === 'close') {
        const host = lamha.users[usernameKey(live.host)] || {};
        if (!(host.closeFriends || []).includes(me.handle))
          return sendJson(res, 403, { ok: false, error: 'هذا البث للأصدقاء المقربين بس' });
      }
      const viewerId = 'v' + crypto.randomBytes(6).toString('hex');
      live.viewers.add(viewerId);
      live.viewerInfo.set(viewerId, { id: viewerId, handle: me.handle, name: me.name, avatar: me.avatar || '' });
      live.signals.push({ to: 'host', from: viewerId, type: 'join', handle: me.handle, name: me.name, at: Date.now() });
      for (const [gid, g] of live.guests) if (g.state === 'live')
        live.signals.push({ to: gid, from: viewerId, type: 'guest-join', at: Date.now() });
      return sendJson(res, 200, { ok: true, viewerId, viewers: live.viewers.size,
        guests: [...live.guests.values()] });
    }
    if (action === 'leave' && req.method === 'POST') {
      let body; try { body = await readJsonBody(req); } catch (e) { body = {}; }
      const leavingId = String(body.viewerId || '');
      live.viewers.delete(leavingId); live.viewerInfo.delete(leavingId);
      if (live.guests.delete(leavingId))
        for (const to of ['host', ...live.viewers])
          live.signals.push({ to, from: leavingId, type: 'guest-removed', at: Date.now() });
      live.signals.push({ to: 'host', from: leavingId, type: 'leave', at: Date.now() });
      return sendJson(res, 200, { ok: true, viewers: live.viewers.size });
    }
    // Mohammed 2026-12-30: "اقدر اطلع ناس في البث" — real guests come
    // up with their own camera+mic (peer-to-peer mesh, server only
    // signals). Viewer asks or host invites; max 4 live guests.
    if (action.startsWith('guest-') && req.method === 'POST') {
      let body; try { body = await readJsonBody(req); } catch (e) { body = {}; }
      const vid = String(body.viewerId || '');
      const guestList = () => [...live.guests.values()];
      const promote = (id) => {
        const info = live.viewerInfo.get(id) || {};
        live.guests.set(id, { id, handle: info.handle || '', name: info.name || 'ضيف',
          avatar: info.avatar || '', state: 'live', at: Date.now() });
        live.invites.delete(id);
        live.signals.push({ to: id, from: 'host', type: 'guest-accepted',
          data: { viewerIds: [...live.viewers] }, at: Date.now() });
      };
      if (action === 'guest-request') {
        if (!live.viewers.has(vid) || live.host === me.handle)
          return sendJson(res, 403, { ok: false, error: 'ادخل البث أولًا عشان تطلب الطلوع' });
        if (lamhaBlocked(me.handle, live.host))
          return sendJson(res, 403, { ok: false, error: 'ما تقدر تطلع في هذا البث' });
        const already = live.guests.get(vid);
        if (already && already.state === 'live')
          return sendJson(res, 200, { ok: true, promoted: true, viewerIds: [...live.viewers], guests: guestList() });
        if (live.invites.has(vid) &&
            [...live.guests.values()].filter(g => g.state === 'live').length < 4) { // host invited him: accepting promotes at once
          promote(vid);
          return sendJson(res, 200, { ok: true, promoted: true, viewerIds: [...live.viewers], guests: guestList() });
        }
        // Mohammed 2026-12-30 video: guest seat grid + waiting queue.
        // A request queues in arrival order even when all 4 seats are
        // live; re-requesting keeps the original place in line.
        const prev = live.guests.get(vid);
        live.guests.set(vid, { id: vid, handle: me.handle, name: me.name,
          avatar: me.avatar || '', state: 'requested',
          at: prev && prev.state === 'requested' ? prev.at : Date.now() });
        const queue = guestList().filter(g => g.state === 'requested')
          .sort((x, y) => x.at - y.at);
        const queueAhead = Math.max(0, queue.findIndex(g => g.id === vid));
        return sendJson(res, 200, { ok: true, promoted: false, queueAhead,
          queuePosition: queueAhead + 1, guests: guestList() });
      }
      if (action === 'guest-decline') {
        live.invites.delete(vid); live.guests.delete(vid);
        return sendJson(res, 200, { ok: true, guests: guestList() });
      }
      if (live.host !== me.handle && action !== 'guest-remove')
        return sendJson(res, 403, { ok: false, error: 'هذا مو بثك' });
      if (action === 'guest-invite') {
        if (!live.viewers.has(vid))
          return sendJson(res, 404, { ok: false, error: 'هذا المشاهد مو في البث الآن' });
        live.invites.add(vid);
        live.signals.push({ to: vid, from: 'host', type: 'guest-invite', at: Date.now() });
        return sendJson(res, 200, { ok: true, guests: guestList() });
      }
      if (action === 'guest-accept') {
        if (!live.viewers.has(vid))
          return sendJson(res, 404, { ok: false, error: 'هذا المشاهد طلع من البث' });
        if ([...live.guests.values()].filter(g => g.state === 'live' && g.id !== vid).length >= 4)
          return sendJson(res, 400, { ok: false, error: 'البث فيه 4 ضيوف، وهو الحد الأقصى' });
        promote(vid);
        return sendJson(res, 200, { ok: true, guests: guestList() });
      }
      if (action === 'guest-remove') {
        const info = live.viewerInfo.get(vid) || {};
        if (live.host !== me.handle && info.handle !== me.handle)
          return sendJson(res, 403, { ok: false, error: 'ما تقدر تنزّل هذا الضيف' });
        live.guests.delete(vid); live.invites.delete(vid);
        for (const to of ['host', ...live.viewers])
          if (to !== vid) live.signals.push({ to, from: vid, type: 'guest-removed', at: Date.now() });
        live.signals.push({ to: vid, from: 'host', type: 'guest-removed', at: Date.now() });
        return sendJson(res, 200, { ok: true, guests: guestList() });
      }
    }
    if (action === 'signal' && req.method === 'POST') {
      let body; try { body = await readJsonBody(req, 200000); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
      live.signals.push({ to: String(body.to || ''), from: String(body.from || ''),
        type: String(body.type || ''), data: body.data || null, at: Date.now() });
      if (live.signals.length > 500) live.signals = live.signals.slice(-500);
      return sendJson(res, 200, { ok: true });
    }
    if (action === 'signals' && req.method === 'GET') {
      const who = new URL(req.url, 'http://localhost').searchParams.get('me') || '';
      if (who === 'host' && live.host === me.handle) live.lastSeen = Date.now();
      const mine = live.signals.filter(sg => sg.to === who);
      live.signals = live.signals.filter(sg => sg.to !== who);
      return sendJson(res, 200, { ok: true, signals: mine, chat: live.chat.slice(-50), viewers: live.viewers.size,
        guests: [...live.guests.values()], viewerList: [...live.viewerInfo.values()] });
    }
    if (action === 'chat' && req.method === 'POST') {
      if (live.commentsOff && live.host !== me.handle)
        return sendJson(res, 403, { ok: false, error: 'صاحب البث قفل تعليقات البث' });
      let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
      const text = cleanText(body.text || '', 200);
      if (!text && !image && !audio) return sendJson(res, 400, { ok: false, error: 'اكتب رسالتك أو اختر صورة أولًا' });
      const modChat = lamhaModerate(me, text, 'live-chat');
      if (modChat) return sendJson(res, modChat.status, modChat.body);
      live.chat.push({ handle: me.handle, name: me.name, text, at: Date.now() });
      live.chat = live.chat.slice(-100);
      return sendJson(res, 200, { ok: true, chat: live.chat.slice(-50) });
    }
  }
  if (pathname === '/api/lamha/profile' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req, 4000000); }
    catch (e) { return sendJson(res, 413, { ok: false, error: 'الصورة كبيرة، اختر صورة أصغر' }); }
    const modProfile = lamhaModerate(me, [body.name, body.bio].filter(v => v !== undefined).join(' '), 'profile');
    if (modProfile) return sendJson(res, modProfile.status, modProfile.body);
    if (body.name !== undefined) me.name = cleanText(body.name, 30) || me.name;
    if (body.bio !== undefined) me.bio = cleanText(body.bio, 160);
    if (body.links !== undefined) me.links = lamhaCleanLinks(body.links);
    if (body.whatsapp !== undefined) me.whatsapp = lamhaCleanWhatsapp(body.whatsapp);
    if (body.country !== undefined) me.country = lamhaCleanCountry(body.country) || me.country || 'YE';
    if (body.language !== undefined) me.language = lamhaCleanLanguage(body.language) || me.language || 'ar';
    for (const [key, cap] of [['avatar', 800000], ['cover', 1500000]]) {
      if (body[key] === undefined) continue;
      const v = String(body[key] || '');
      if (v && (!v.startsWith('data:image/') || v.length * 3 / 4 > cap))
        return sendJson(res, 400, { ok: false, error: 'الصورة كبيرة أو مو صورة صحيحة' });
      me[key] = v;
    }
    lamha.posts.forEach(p => { if (p.handle === me.handle) p.name = me.name; });
    saveLamha();
    return sendJson(res, 200, { ok: true, me: lamhaPublicUser(me, me) });
  }
  const mRepost = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/repost$/);
  if (mRepost && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mRepost[1]);
    if (!post || !lamhaCanSeePost(post, me)) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
    if (post.handle === me.handle) return sendJson(res, 400, { ok: false, error: 'هذا منشورك، إعادة النشر لمنشورات الناس' });
    post.reposts = post.reposts || [];
    if (!post.reposts.includes(me.handle) &&
        (post.allowReuse === false || lamhaSettings(lamha.users[usernameKey(post.handle)]).reuse === false))
      return sendJson(res, 403, { ok: false, error: 'صاحب المنشور قفل إعادة استخدام منشوره' });
    const i = post.reposts.indexOf(me.handle);
    if (i >= 0) post.reposts.splice(i, 1); else post.reposts.push(me.handle);
    saveLamha();
    return sendJson(res, 200, { ok: true, reposted: i < 0, post: lamhaPublicPost(post, me) });
  }
  const mPin = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/pin$/);
  if (mPin && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mPin[1]);
    if (!post || post.handle !== me.handle)
      return sendJson(res, 404, { ok: false, error: 'هذا مو منشورك' });
    me.pinned = me.pinned || [];
    const i = me.pinned.indexOf(post.id);
    if (i >= 0) me.pinned.splice(i, 1);
    else { if (me.pinned.length >= 3) return sendJson(res, 400, { ok: false, error: 'تقدر تثبّت 3 منشورات بس، شيل واحد أولًا' }); me.pinned.unshift(post.id); }
    saveLamha();
    return sendJson(res, 200, { ok: true, pinned: me.pinned, post: lamhaPublicPost(post, me) });
  }
  if (pathname === '/api/lamha/posts' && req.method === 'POST') {
    if (String(req.headers['content-type'] || '').startsWith('video/')) return lamhaUploadVideo(req, res, me);
    let body; try { body = await readJsonBody(req, 12000000); }
    catch (e) { return sendJson(res, 413, { ok: false, error: 'الملف كبير، الصورة حتى 3 ميجا والفيديو حتى 100 ميجا' }); }
    const kind = body.kind === 'video' ? 'video' : 'image';
    const media = String(body.media || '');
    const cap = cleanText(body.cap || '', 220) || 'منشوري على لمحة';
    const tags = cleanText(body.tags || '', 120);
    if (!media.startsWith('data:' + kind + '/'))
      return sendJson(res, 400, { ok: false, error: 'اختر فيديو أو صورة من جوالك' });
    const modPost = lamhaModerate(me, cap + ' ' + tags, kind === 'video' ? 'video-caption' : 'post-caption');
    if (modPost) return sendJson(res, modPost.status, modPost.body);
    const bytes = Math.floor(media.length * 3 / 4);
    // Legacy JSON/base64 posts stay small; new clients stream video raw.
    if (bytes > (kind === 'video' ? 8 * 1024 * 1024 : LAMHA_IMAGE_MAX_BYTES))
      return sendJson(res, 413, { ok: false, error: 'الملف كبير، الصورة حتى 3 ميجا والفيديو حتى 100 ميجا' });
    const post = { id: 'p' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      handle: me.handle, name: me.name, cap, tags, kind, media, at: Date.now(), likes: [], comments: [], views: 0,
      edit: lamhaCleanEdit(body.edit), visibility: body.visibility === 'private' ? 'private' : 'public',
      commentsOff: !!body.commentsOff, location: cleanText(body.location || '', 60),
      allowDuet: body.allowDuet !== false, allowStitch: body.allowStitch !== false };
    if (lamhaStorageFull(bytes))
      return sendJson(res, 507, { ok: false, code: 'STORAGE_FULL', error: LAMHA_STORAGE_FULL_MSG });
    post.mediaBytes = bytes;
    lamha.posts.push(post);
    lamhaPruneMedia(post.id);
    saveLamha();
    return sendJson(res, 201, { ok: true, post: lamhaPublicPost(post, me) });
  }
  const mManage = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/(edit|delete|report|restore|purge)$/);
  if (mManage && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mManage[1]);
    if (!post) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
    if (mManage[2] === 'report') {
      post.reports = post.reports || [];
      if (!post.reports.includes(me.handle)) post.reports.push(me.handle);
      let autoHidden = false;
      if (post.reports.length >= 3 && !post.moderationHidden) {
        post.moderationHidden = true; autoHidden = true;
        lamhaModLog({ handle: post.handle, name: post.name || '', source: 'reports', cats: [],
          label: 'إخفاء تلقائي بعد 3 بلاغات بانتظار مراجعة الإدارة', score: 0,
          excerpt: cleanText(post.cap || '', 200), action: 'auto-hide-post', days: 0, permanent: false, strikes: 0 });
      }
      saveLamha();
      return sendJson(res, 200, { ok: true, reports: post.reports.length, autoHidden });
    }
    if (post.handle !== me.handle) return sendJson(res, 404, { ok: false, error: 'هذا مو منشورك' });
    if (mManage[2] === 'delete') {
      /* Recently deleted (settings video): hidden everywhere, restorable
         for 30 days, media kept until purge/expiry. Free-server disk is
         temporary, so a reset can still lose it — said in the app. */
      post.deletedAt = Date.now();
      me.pinned = (me.pinned || []).filter(id => id !== post.id);
      saveLamha();
      return sendJson(res, 200, { ok: true, deleted: true, daysLeft: null });
    }
    if (mManage[2] === 'restore') {
      if (!post.deletedAt) return sendJson(res, 400, { ok: false, error: 'المنشور مو محذوف' });
      delete post.deletedAt; saveLamha();
      return sendJson(res, 200, { ok: true, post: lamhaPublicPost(post, me) });
    }
    if (mManage[2] === 'purge') {
      lamhaDeleteMediaFiles(post);
      lamha.posts = lamha.posts.filter(p => p.id !== post.id);
      me.pinned = (me.pinned || []).filter(id => id !== post.id);
      saveLamha();
      return sendJson(res, 200, { ok: true, purged: true });
    }
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    if (body.cap !== undefined) {
      const modEdit = lamhaModerate(me, String(body.cap || '') + ' ' + String(body.tags || ''), 'post-caption');
      if (modEdit) return sendJson(res, modEdit.status, modEdit.body);
    }
    if (body.cap !== undefined) { post.cap = cleanText(body.cap, 220) || post.cap;
      post.tags = cleanText(body.tags !== undefined ? body.tags : ((post.cap.match(/#\S+/g) || []).join(' ')), 120); }
    if (body.edit !== undefined) post.edit = lamhaCleanEdit(body.edit);
    if (body.visibility !== undefined) post.visibility = ['private','friends'].includes(body.visibility) ? body.visibility : 'public';
    if (body.commentsOff !== undefined) post.commentsOff = !!body.commentsOff;
    if (body.allowReuse !== undefined) post.allowReuse = !!body.allowReuse;
    saveLamha();
    return sendJson(res, 200, { ok: true, post: lamhaPublicPost(post, me) });
  }
  const mLike = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/(like|comment)$/);
  if (mLike && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mLike[1]);
    if (!post || !lamhaCanSeePost(post, me)) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
    if (mLike[2] === 'comment' && post.handle !== me.handle) {
      const author = lamha.users[usernameKey(post.handle)] || {};
      const who = lamhaSettings(author).commentsWho;
      if (post.commentsOff || who === 'off')
        return sendJson(res, 403, { ok: false, error: 'صاحب المنشور قفل التعليقات' });
      if (who === 'following' && !(author.following || []).includes(me.handle))
        return sendJson(res, 403, { ok: false, error: 'التعليقات بس للناس اللي يتابعهم صاحب الحساب' });
    }
    if (mLike[2] === 'like') {
      post.likes = post.likes || [];
      const i = post.likes.indexOf(me.handle);
      if (i >= 0) post.likes.splice(i, 1); else post.likes.push(me.handle);
    } else {
      let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
      const text = cleanText(body.text || '', 220);
      if (!text) return sendJson(res, 400, { ok: false, error: 'اكتب تعليقك أولًا' });
      const modComment = lamhaModerate(me, text, 'comment');
      if (modComment) return sendJson(res, modComment.status, modComment.body);
      post.comments = post.comments || [];
      post.comments.push({ handle: me.handle, name: me.name, text, at: Date.now() });
    }
    saveLamha();
    return sendJson(res, 200, { ok: true, post: lamhaPublicPost(post, me) });
  }
  if (pathname === '/api/lamha/follow' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const target = lamha.users[usernameKey(String(body.handle || '').replace(/^@/, ''))];
    if (!target) return sendJson(res, 404, { ok: false, error: 'الحساب مو موجود' });
    if (target.handle === me.handle) return sendJson(res, 400, { ok: false, error: 'هذا حسابك أنت' });
    if (lamhaBlocked(me.handle, target.handle)) return sendJson(res, 403, { ok: false, error: 'في حظر بينك وبين هذا الحساب' });
    me.following = me.following || [];
    const i = me.following.indexOf(target.handle);
    /* ensure:true = idempotent restore of a follow saved on the phone
       after the free server wiped it; never toggles it off. */
    if (body.ensure === true) { if (i < 0) me.following.push(target.handle); }
    else if (i >= 0) me.following.splice(i, 1); else me.following.push(target.handle);
    saveLamha();
    const isFriend = me.following.includes(target.handle);
    return sendJson(res, 200, { ok: true, following: me.following, friends: me.following,
      followingCount: me.following.length, friendsCount: me.following.length,
      isFriend, friendByMe: isFriend, target: lamhaPublicUser(target, me) });
  }
  return sendJson(res, 404, { ok: false, error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  let pathname = '/'; let urlObj = null;
  try { urlObj = new URL(req.url, 'http://localhost'); pathname = urlObj.pathname; } catch (e) {}
  if (pathname === '/rose-kids' || pathname.startsWith('/rose-kids/')) {
    req.url = req.url.replace(/^\/rose-kids(?=\/|\?|$)/, '') || '/';
    return roseKids.handle(req, res);
  }
  if (pathname.startsWith('/api/lamha/')) return handleLamha(req, res, pathname);
  if (pathname.startsWith('/api/game/')) return handleGameApi(req, res, pathname, urlObj);
  if (pathname.startsWith('/api/')) return handleAuth(req, res, pathname);
  if (pathname === '/' || pathname === '/index.html') {
    fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
      if (err) { res.writeHead(500); return res.end('index.html missing'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(data);
    });
  } else if (pathname === '/lamha' || pathname === '/lamha.html') {
    fs.readFile(path.join(__dirname, 'lamha.html'), (err, data) => {
      if (err) { res.writeHead(500); return res.end('lamha.html missing'); }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(data);
    });
  } else if (pathname === '/health') {
    sendJson(res, 200, { ok: true, version: 'online-3', ...roseKids.health(), players: players.size,
      accounts: Object.keys(accounts).length, lamhaUsers: Object.keys(lamha.users).length, lamhaPosts: lamha.posts.filter(p => !p.deletedAt).length, lamhaLives: lamhaLiveList().length, lamhaMessages: true, lamhaMessageImages: true, lamhaMessageAudio: true, lamhaChatBar: true, lamhaLivePhotoUI: true, lamhaLiveGuests: true, lamhaLiveGuestGrid: true, lamhaLiveFullScreen: true, lamhaVideoViews: true, lamhaFollowFriend: true, lamhaFollowersSaved: true, lamhaSettingsVideo: true, lamhaRecentlyDeleted: true, lamhaContentPrefs: true, lamhaMutedAccounts: true, lamhaAnalyticsTabs: true, lamhaSecurityCheck: true, lamhaGlobal: true, lamhaReposts: true, lamhaAccountSwitchLimit: 3, lamhaUniqueEmail: true, lamhaPostGridCover: true, lamhaFeedDisplayName: true, lamhaProfileNoCountryLanguage: true, lamhaSupport: true, lamhaComplaints: true, lamhaComplaintsApp: true, lamhaComplaintsAppButtonRemoved: true, lamhaComplaintAutoInbox: true, lamhaComplaintDirect: true, lamhaComplaintDirectNotify: true, lamhaComplaintAdminLink: true, lamhaComplaintAutoBan: lamhaModSettings().autoBan, lamhaAdminAssistant: true, lamhaAssistantLinked: true, lamhaSupportOwnerClaimed: !!lamha.supportOwnerHash, lamhaAccountsNeverVanish: true, lamhaAccountsAutoRestore: true, lamhaSessionsPersisted: true, lamhaMessageSendRecovery: true, lamhaPlatformUpdate: true, ...externalHealth(), lamhaPlatformVersion: '2.68.0', lamhaGoogleSwitchSessionSaved: true, lamhaSaveEverything: true, lamhaNoAutoDelete: true, lamhaOwnerOnlyDelete: true, lamhaServerOwner: 'محمد', lamhaServerPrivate: true, lamhaMediaUsedBytes: lamhaMediaUsedBytes(), lamhaComplaintsVersion: '1.7.0', lamhaAdminVersion: '1.3.0', lamhaModerationAI: true, lamhaAdminApp: true, lamhaAdminDirect: true, lamhaAdminOwnerClaimed: !!lamha.adminOwnerHash, lamhaAutoBan: lamhaModSettings().autoBan, lamhaModerationEnabled: lamhaModSettings().enabled, lamhaBannedUsers: Object.values(lamha.users).filter(u => lamhaBanned(u)).length, lamhaModerationActions: lamha.moderationLog.length, lamhaSupportAdminConfigured: lamhaSupportAdminConfigured(), lamhaSupportTickets: lamha.supportTickets.length, lamhaGoogle: true, lamhaGoogleConfigured: lamhaGoogleConfigured(), lamhaVideoMaxBytes: LAMHA_VIDEO_MAX_BYTES, lamhaMediaBudgetBytes: LAMHA_MEDIA_BUDGET_BYTES, factionLeaders: factionLeaders(),
      uptimeSec: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
      memoryMB: Math.round(process.memoryUsage().rss / 1048576) });
  } else { res.writeHead(404); res.end('not found'); }
});

// --- Minimal WebSocket implementation (RFC 6455, text frames) ---
server.on('upgrade', (req, socket) => {
  const account = sessionAccount(req);
  if (!account) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy(); return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  handleConnection(socket, account);
});

function sendFrame(socket, text) {
  if (socket && socket.isPoll) { socket.queue.push(text); return; }
  const payload = Buffer.from(text, 'utf8');
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81; header[1] = 126; header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  try { socket.write(Buffer.concat([header, payload])); } catch (e) { /* closed */ }
}

function handleConnection(socket, account) {
  const id = nextId++;
  let buffer = Buffer.alloc(0);
  let joined = false;

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      if (buffer.length < 2) return;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) { if (buffer.length < 4) return; len = buffer.readUInt16BE(2); offset = 4; }
      else if (len === 127) { if (buffer.length < 10) return; len = Number(buffer.readBigUInt64BE(2)); offset = 10; }
      const maskLen = masked ? 4 : 0;
      if (len > MAX_PAYLOAD) { socket.destroy(); return; }
      if (buffer.length < offset + maskLen + len) return;
      let payload = buffer.slice(offset + maskLen, offset + maskLen + len);
      if (masked) {
        const mask = buffer.slice(offset, offset + 4);
        payload = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
      }
      buffer = buffer.slice(offset + maskLen + len);
      if (opcode === 0x8) { socket.end(); return; }        // close
      if (opcode === 0x9) {                                   // ping -> pong
        try { socket.write(Buffer.from([0x8a, 0])); } catch (e) {}
        continue;
      }
      if (opcode !== 0x1) continue;                           // text only
      let msg;
      try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
      joined = handleMessage(id, socket, msg, joined, account);
    }
  });

  const cleanup = () => {
    if (players.has(id)) {
      const p = players.get(id);
      persistPlayer(p);
      players.delete(id);
      broadcast({ type: 'leave', id, name: p.name });
      broadcastPlayers();
      console.log(`[-] ${p.name} غادر (${players.size} متصل)`);
    }
  };
  socket.on('close', cleanup);
  socket.on('end', cleanup);
  socket.on('error', cleanup);
}

function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/[<>&"']/g, '').trim().slice(0, max);
}
function clamp(v, min, max) { v = Number(v); return isNaN(v) ? min : Math.max(min, Math.min(max, v)); }

function handleMessage(id, socket, msg, joined, account) {
  if (msg.type === 'join' && !joined) {
    const name = account.username;
    // One live session per account: close any older connection for it.
    for (const q of [...players.values()])
      if (usernameKey(q.name) === usernameKey(name)) { persistPlayer(q); try { q.ws.destroy(); } catch (e) {} players.delete(q.id); }
    if (players.size >= MAX_PLAYERS) {
      sendFrame(socket, JSON.stringify({ type: 'denied', action: 'join',
        reason: 'الخادم ممتلئ الآن، جرّب بعد قليل' }));
      return false;
    }
    const faction = FACTIONS.includes(account.faction) ? account.faction : 'مدني'; // approval only
    const p = {
      id, name, faction, country: countryOf(account.country)[0], language: cleanLang(account.language),
      x: 800 + ((id * 37) % 60) - 30, y: 335, dir: 0, placed: false,
      color: COLORS[(id - 1) % COLORS.length], ws: socket,
      money: Number(account.money) || 0, debt: Number(account.debt) || 0,
      fines: Number(account.fines) || 0, health: 100, deadUntil: 0, jailedUntil: 0, lastMoveAt: Date.now(), talking: false, mission: null, state: 'idle',
      medicineStock: Math.max(0, Number(account.medicineStock) || 0), medicineSold: Math.max(0, Number(account.medicineSold) || 0), lastMedicineAt: Date.now(),
      xp: Math.min(Math.max(0, Number(account.xp) || 0), xpForMaxLevel()),
      carCondition: Math.max(0, Math.min(100, Number(account.carCondition == null ? 100 : account.carCondition))),
      carsRepaired: Math.max(0, Number(account.carsRepaired) || 0),
      repairEarned: Math.max(0, Number(account.repairEarned) || 0),
      repairXpEarned: Math.max(0, Number(account.repairXpEarned) || 0),
    };
    persistPlayer(p);
    players.set(id, p);
    sendFrame(socket, JSON.stringify({ type: 'welcome', id, world: WORLD, factions: FACTIONS, chatRange: CHAT_RANGE, voiceRange: VOICE_RANGE, factionLeaders: factionLeaders() }));
    broadcast({ type: 'join', player: publicPlayer(p) }, id);
    broadcastPlayers();
    console.log(`[+] ${name} (${faction}) دخل (${players.size} متصل)`);
    return true;
  }
  const p = players.get(id);
  if (!p) return joined;
  const nowMs = Date.now();
  if (msg.type === 'chat' && nowMs - (p.lastChatAt || 0) < 600) return joined;
  if (msg.type === 'chat') p.lastChatAt = nowMs;
  if ((msg.type === 'arrest' || msg.type === 'fine')
      && nowMs - ((p.lastEnforceAt || {})[msg.type] || 0) < 400) {
    deny(socket, msg.type, 'انتظر لحظة قبل الإجراء التالي'); return joined;
  }
  if (msg.type === 'arrest' || msg.type === 'fine') {
    p.lastEnforceAt = p.lastEnforceAt || {};
    p.lastEnforceAt[msg.type] = nowMs;
  }
  if (msg.type === 'move') {
    if (p.deadUntil > Date.now()) {
      sendFrame(socket, JSON.stringify({ type: 'denied', action: 'move', reason: 'أنت ميت، تنتقل للمستشفى بعد ثوانٍ', deadUntil: p.deadUntil }));
      return joined;
    }
    if (p.jailedUntil > Date.now()) {
      sendFrame(socket, JSON.stringify({ type: 'denied', action: 'move', reason: 'أنت في السجن', jailedUntil: p.jailedUntil }));
      return joined;
    }
    const nx = clamp(msg.x, 20, WORLD.w - 20);
    const ny = clamp(msg.y, 20, WORLD.h - 20);
    const now = Date.now();
    const maxStep = 40 + Math.min(400, (now - p.lastMoveAt) * 0.35);
    if (p.placed && Math.hypot(nx - p.x, ny - p.y) > maxStep) {
      // respawn / jail release / tow are real teleports in the game:
      // the same far target three times in a row is accepted.
      if (Math.hypot(nx - (p.denyX || 0), ny - (p.denyY || 0)) < 30)
        p.denyCount = (p.denyCount || 0) + 1;
      else { p.denyX = nx; p.denyY = ny; p.denyCount = 1; }
      if (p.denyCount < 3) {
        sendFrame(socket, JSON.stringify({ type: 'move', id, x: p.x, y: p.y, dir: p.dir }));
        return joined;
      }
      p.denyCount = 0;
    }
    p.placed = true;
    const moved = Math.hypot(nx - p.x, ny - p.y);
    p.x = nx; p.y = ny; p.lastMoveAt = now;
    p.dir = clamp(msg.dir, -Math.PI, Math.PI);
    p.state = ['idle', 'walk', 'run'].includes(msg.state) ? msg.state : 'walk';
    // efficient broadcast: skip tiny jitter, cap at ~14 updates/sec
    if (moved > 1.5 && now - (p.lastMoveSentAt || 0) >= 70) {
      p.lastMoveSentAt = now;
      broadcast({ type: 'move', id, x: p.x, y: p.y, dir: p.dir, state: p.state }, id);
    }
  } else if (msg.type === 'chat') {
    const text = cleanText(msg.text, 200);
    if (!text) return joined;
    const scope = msg.scope === 'faction' ? 'faction' : 'near';
    const ev = { type: 'chat', id, name: p.name, faction: p.faction, text, scope };
    for (const q of players.values()) {
      if (scope === 'faction') { if (q.faction === p.faction) sendFrame(q.ws, JSON.stringify(ev)); }
      else if (Math.hypot(q.x - p.x, q.y - p.y) <= CHAT_RANGE) sendFrame(q.ws, JSON.stringify(ev));
    }
  } else if (msg.type === 'voice') {
    // إشارة WebRTC: قربانية بين القريبين، أو راديو فصيلة يسمعه
    // كل أعضاء فصيلته في قناتها مهما بعدوا (قرار محمد: قناة لكل
    // فصيلة لا يسمعها إلا أعضاؤها). الخادم يتحقق من الفصيلة.
    const target = players.get(Number(msg.to));
    const kind = ['offer', 'answer', 'ice', 'bye'].includes(msg.kind) ? msg.kind : null;
    if (!target || target.id === id || !kind) return joined;
    const scope = msg.scope === 'faction' ? 'faction' : 'near';
    if (scope === 'faction') {
      if (!p.faction || p.faction === 'مدني' || target.faction !== p.faction) {
        deny(socket, 'voice', 'قناة راديو الفصيلة لأعضاء فصيلتك فقط');
        return joined;
      }
    } else {
      const dist = Math.hypot(target.x - p.x, target.y - p.y);
      if (dist > VOICE_RANGE * 1.5) { deny(socket, 'voice', 'اللاعب بعيد عن مدى الميكروفون'); return joined; }
    }
    sendFrame(target.ws, JSON.stringify({ type: 'voice', from: id, fromName: p.name, faction: p.faction, scope, kind, data: msg.data || null }));
  } else if (msg.type === 'voiceClip') {
    // 1.126.0 proximity microphone from inside the phone game:
    // short push-to-talk clip relayed ONLY to nearby real players.
    const data = typeof msg.data === 'string' ? msg.data : '';
    if (!data || data.length > 160000) return joined;
    if (nowMs - (p.lastVoiceAt || 0) < 1200) return joined;
    p.lastVoiceAt = nowMs;
    const ev = { type: 'voiceClip', from: id, fromName: p.name, data };
    for (const q of players.values())
      if (q.id !== id && Math.hypot(q.x - p.x, q.y - p.y) <= VOICE_RANGE)
        sendFrame(q.ws, JSON.stringify(ev));
  } else if (msg.type === 'talking') {
    p.talking = !!msg.on;
    broadcast({ type: 'talking', id, on: p.talking }, id);
  } else if (msg.type === 'mission') {
    if (p.jailedUntil > Date.now()) { deny(socket, 'mission', 'لا مهام وأنت في السجن'); return joined; }
    if (p.mission) { deny(socket, 'mission', 'عندك مهمة جارية، خلّصها أولًا'); return joined; }
    const at = MISSION_POINTS[Math.floor(Math.random() * MISSION_POINTS.length)];
    const dist = Math.hypot(at.x - p.x, at.y - p.y);
    p.mission = { title: MISSION_TITLES[Math.floor(Math.random() * MISSION_TITLES.length)],
      at, from: at, to: at, reward: Math.round((2500 + dist * 3) * (1 + rankOf(accounts[usernameKey(p.name)], p.faction) * 0.1)), stage: 'work' };
    sendFrame(socket, JSON.stringify({ type: 'mission', mission: p.mission }));
    broadcastPlayers();
  } else if (msg.type === 'missionDone') {
    const m = p.mission;
    if (!m) { deny(socket, 'mission', 'ما عندك مهمة جارية'); return joined; }
    const goal = m.at || m.to;
    if (Math.hypot(p.x - goal.x, p.y - goal.y) > 80) {
      deny(socket, 'mission', `لسا ما وصلت لمكان العمل: ${goal.label}`); return joined;
    }
    {
      p.money += m.reward; p.mission = null;
      { const a = accounts[usernameKey(p.name)];
        if (a && RANK_NAMES[p.faction]) {
          a.rankXp = a.rankXp || {};
          a.rankXp[p.faction] = rankXpOf(a, p.faction) + 100; // rank XP
        } }
      persistPlayer(p);
      sendFrame(socket, JSON.stringify({ type: 'missionComplete', reward: m.reward, money: p.money }));
      broadcastPlayers();
      console.log(`[$] ${p.name} خلّص مهمة وكسب ${m.reward}`);
    }
  } else if (msg.type === 'missionCancel') {
    p.mission = null;
    sendFrame(socket, JSON.stringify({ type: 'mission', mission: null }));
    broadcastPlayers();
  } else if (msg.type === 'payDebt') {
    const paid = Math.min(p.money, p.debt);
    p.money -= paid; p.debt -= paid; persistPlayer(p);
    sendFrame(socket, JSON.stringify({ type: 'debtPaid', paid, money: p.money, debt: p.debt }));
    broadcastPlayers();
  } else if (msg.type === 'ping') {
    sendFrame(socket, JSON.stringify({ type: 'pong', t: msg.t }));
  } else if (msg.type === 'faction') {
    // Join REQUEST only: a high rank of that faction must add him.
    const want = FACTIONS.includes(msg.faction) ? msg.faction : null;
    const me = accounts[usernameKey(p.name)];
    if (!want || !me) return joined;
    if (want === 'مدني') {
      const oldFaction = p.faction;
      const wasLeader = RANK_NAMES[oldFaction]
        && (factionState.factions[oldFaction] || {}).leader === p.name;
      p.faction = 'مدني'; me.joinRequest = null; me.factionJoinedAt = null; persistPlayer(p);
      broadcast({ type: 'faction', id, name: p.name, faction: p.faction, rank: '' });
      // Leader left: choose the next leader from remaining members now.
      if (wasLeader && factionMembers(oldFaction).length) runFactionElection(oldFaction);
      broadcastPlayers(); return joined;
    }
    if (p.faction === want) {
      sendFrame(socket, JSON.stringify({ type: 'factionRequest', faction: want,
        status: 'member', rank: rankName(me, want) }));
      return joined;
    }
    const canFound = !factionHasLeader(want)
      && (!FOUNDER_USERNAME || usernameKey(p.name) === FOUNDER_USERNAME);
    if (canFound) { // founding leader (جنرال) of a leaderless faction
      me.rankXp = me.rankXp || {};
      me.rankXp[want] = Math.max(rankXpOf(me, want), RANK_XP[6]);
      p.faction = want; me.joinRequest = null;
      me.factionJoinedAt = new Date().toISOString(); persistPlayer(p);
      // Founding starts the leader's first 3-month term.
      const foundedAt = new Date();
      factionState.factions[want] = { leader: p.name,
        lastElectionAt: foundedAt.toISOString(),
        nextElectionAt: addLeaderTerm(foundedAt).toISOString() };
      saveFactionState();
      broadcast({ type: 'faction', id, name: p.name, faction: want, rank: rankName(me, want) });
      broadcastPlayers();
      console.log(`[*] ${p.name} أسس ${want} بصفته ${rankName(me, want)}`);
      return joined;
    }
    me.joinRequest = want; saveAccounts();
    sendFrame(socket, JSON.stringify({ type: 'factionRequest', faction: want,
      status: 'pending',
      reason: 'طلبك وصل — لازم رتبة عليا في ' + want + ' تضيفك' }));
    for (const q of players.values()) {
      const qa = accounts[usernameKey(q.name)];
      if (q.faction === want && rankOf(qa, want) >= 3)
        sendFrame(q.ws, JSON.stringify({ type: 'factionJoinRequest',
          name: p.name, faction: want }));
    }
  } else if (msg.type === 'factionApprove' || msg.type === 'factionReject') {
    const me = accounts[usernameKey(p.name)];
    const targetName = String(msg.name || '');
    const target = accounts[usernameKey(targetName)];
    const want = target && target.joinRequest;
    if (!me || !target || !want || p.faction !== want || rankOf(me, want) < 3) {
      deny(socket, msg.type, 'القبول للرتبة العليا في الفصيلة فقط'); return joined;
    }
    target.joinRequest = null;
    if (msg.type === 'factionApprove') {
      target.faction = want;
      target.factionJoinedAt = new Date().toISOString();
      target.rankXp = target.rankXp || {};
      target.rankXp[want] = Math.max(rankXpOf(target, want), 50);
    }
    saveAccounts();
    for (const q of players.values()) if (usernameKey(q.name) === usernameKey(targetName)) {
      if (msg.type === 'factionApprove') q.faction = want;
      sendFrame(q.ws, JSON.stringify({ type: 'factionRequest', faction: want,
        status: msg.type === 'factionApprove' ? 'approved' : 'rejected',
        rank: rankName(target, want) }));
      if (msg.type === 'factionApprove')
        broadcast({ type: 'faction', id: q.id, name: q.name, faction: want,
          rank: rankName(target, want) });
    }
    checkFactionElections();
    broadcastPlayers();
  } else if (msg.type === 'promote') {
    // A high rank promotes someone below him in his faction.
    const me = accounts[usernameKey(p.name)];
    const targetName = String(msg.name || '');
    const target = accounts[usernameKey(targetName)];
    if (!me || !target || target.faction !== p.faction || !RANK_NAMES[p.faction]
        || rankOf(me, p.faction) < 3
        || rankOf(target, p.faction) >= rankOf(me, p.faction)) {
      deny(socket, 'promote', 'الترقية للرتبة العليا، ولمن هو أدنى منك في فصيلتك فقط');
      return joined;
    }
    const next = Math.min(RANK_XP.length - 1, rankOf(target, p.faction) + 1);
    target.rankXp = target.rankXp || {};
    target.rankXp[p.faction] = RANK_XP[next];
    saveAccounts();
    const ev = { type: 'promoted', name: target.username, faction: p.faction,
      rank: rankName(target, p.faction), by: p.name };
    broadcast(ev); broadcastPlayers();
    console.log(`[*] ${p.name} رقّى ${target.username} إلى ${ev.rank}`);
  } else if (msg.type === 'shoot') {
    // إطلاق نار على لاعب حقيقي قريب بقرار الخادم؛ الموت 10 ثوانٍ
    // ثم المستشفى، والطبيب ينعش قبل انتهاء المدة.
    if (p.deadUntil > nowMs) { deny(socket, 'shoot', 'أنت ميت'); return joined; }
    if (p.jailedUntil > nowMs) { deny(socket, 'shoot', 'لا تستطيع أثناء السجن'); return joined; }
    if (nowMs - (p.lastShootAt || 0) < 800) { deny(socket, 'shoot', 'انتظر لحظة قبل الطلقة التالية'); return joined; }
    const target = nearestTarget(p, msg.targetId, 300);
    if (!target) { deny(socket, 'shoot', 'لا يوجد لاعب حقيقي قريب'); return joined; }
    if (target.deadUntil > nowMs) { deny(socket, 'shoot', 'اللاعب ميت أصلًا'); return joined; }
    if (target.jailedUntil > nowMs) { deny(socket, 'shoot', 'اللاعب مسجون'); return joined; }
    p.lastShootAt = nowMs;
    target.health = Math.max(0, (target.health == null ? 100 : target.health) - 34);
    target.carCondition = Math.max(0, (target.carCondition == null ? 100 : target.carCondition) - 25); // car needs a mechanic
    broadcast({ type: 'shot', byId: id, byName: p.name, targetId: target.id,
      targetName: target.name, health: target.health });
    if (target.health <= 0) {
      target.deadUntil = nowMs + DEATH_MS;
      target.mission = null;
      broadcast({ type: 'death', byId: id, byName: p.name, targetId: target.id,
        targetName: target.name, deadUntil: target.deadUntil, deathMs: DEATH_MS });
      const deadAt = target.deadUntil;
      setTimeout(() => {
        if (players.get(target.id) !== target || target.deadUntil !== deadAt) return;
        target.deadUntil = 0; target.health = 100;
        const inJail = target.jailedUntil > Date.now();
        target.x = inJail ? JAIL.x : HOSPITAL.x;
        target.y = inJail ? JAIL.y : HOSPITAL.y;
        broadcast({ type: 'respawn', id: target.id, name: target.name,
          x: target.x, y: target.y, health: target.health, inJail });
        broadcastPlayers();
      }, DEATH_MS + 50).unref?.();
      console.log(`[!] ${p.name} قتل ${target.name} — ينعش أو ينتقل للمستشفى بعد ${DEATH_MS}ms`);
    }
    broadcastPlayers();
  } else if (msg.type === 'heal') {
    // الطبيب يعالج لاعبًا حقيقيًا قريبًا؛ العلاج أقوى مع رتبته.
    if (p.faction !== 'مستشفى') { deny(socket, 'heal', 'العلاج للأطباء في المستشفى فقط'); return joined; }
    if (p.deadUntil > nowMs) { deny(socket, 'heal', 'أنت ميت'); return joined; }
    if (p.jailedUntil > Date.now()) { deny(socket, 'heal', 'لا تستطيع أثناء السجن'); return joined; }
    if (nowMs - (p.lastHealAt || 0) < 3000) { deny(socket, 'heal', 'انتظر لحظة قبل العلاج التالي'); return joined; }
    const target = nearestTarget(p, msg.targetId, 260);
    if (!target) { deny(socket, 'heal', 'لا يوجد لاعب حقيقي قريب تعالجه'); return joined; }
    p.lastHealAt = nowMs;
    const amount = 20 + rankOf(accounts[usernameKey(p.name)], 'مستشفى') * 10;
    const revived = target.deadUntil > nowMs;
    if (revived) { target.deadUntil = 0; target.health = 50; }
    else target.health = Math.min(100, (target.health == null ? 100 : target.health) + amount);
    const me = accounts[usernameKey(p.name)];
    if (me) { me.rankXp = me.rankXp || {}; me.rankXp['مستشفى'] = rankXpOf(me, 'مستشفى') + 20; saveAccounts(); }
    broadcast({ type: 'heal', byId: id, byName: p.name, targetId: target.id,
      targetName: target.name, amount, health: target.health, revived });
    broadcastPlayers();
  } else if (msg.type === 'sellMedicine') {
    // أي ممرض يقدر يبيع علاجًا للاعب حقيقي قريب بقرار الخادم.
    if (p.faction !== 'تمريض') { deny(socket, 'sellMedicine', 'بيع العلاج للممرض في قسم التمريض فقط'); return joined; }
    if (p.deadUntil > nowMs) { deny(socket, 'sellMedicine', 'أنت ميت'); return joined; }
    if (p.jailedUntil > nowMs) { deny(socket, 'sellMedicine', 'لا تستطيع أثناء السجن'); return joined; }
    if ((p.medicineStock || 0) <= 0) { deny(socket, 'sellMedicine', 'ما عندك علاج في المخزون — ابقَ في قسمك بالمستشفى وتستلم دواء كل 5 ثوانٍ'); return joined; }
    const target = nearestTarget(p, msg.targetId, MEDICINE_RANGE);
    if (!target) { deny(socket, 'sellMedicine', 'لا يوجد لاعب حقيقي قريب تبيعه العلاج'); return joined; }
    if (target.deadUntil > nowMs) { deny(socket, 'sellMedicine', 'اللاعب ميت — الإنعاش للطبيب'); return joined; }
    if ((target.health == null ? 100 : target.health) >= 100) { deny(socket, 'sellMedicine', 'صحة اللاعب كاملة'); return joined; }
    const me = accounts[usernameKey(p.name)];
    const price = medicinePrice(me);
    if (target.money < price) { deny(socket, 'sellMedicine', 'اللاعب ما معه ' + price + ' ريال ثمن العلاج'); return joined; }
    const amount = 30 + rankOf(me, 'تمريض') * 5;
    p.medicineStock -= 1; p.medicineSold = (p.medicineSold || 0) + 1;
    target.money -= price; p.money += price;
    target.health = Math.min(100, (target.health == null ? 100 : target.health) + amount);
    if (me) { me.rankXp = me.rankXp || {}; me.rankXp['تمريض'] = rankXpOf(me, 'تمريض') + 20; }
    persistPlayer(p); persistPlayer(target);
    broadcast({ type: 'sellMedicine', byId: id, byName: p.name, targetId: target.id,
      targetName: target.name, price, amount, health: target.health,
      medicineStock: p.medicineStock, money: p.money, targetMoney: target.money });
    broadcastPlayers();
    console.log(`[*] ${p.name} باع علاجًا لـ ${target.name} بـ ${price} (مخزون ${p.medicineStock})`);
  } else if (msg.type === 'repairCar') {
    // الميكانيكي يصلح سيارة لاعب حقيقي قريب إلى 100٪ بقرار
    // الخادم؛ على كل سيارة فلوس وXP يرفع مستوى حسابه (حد 50).
    if (p.faction !== 'ميكانيكي') { deny(socket, 'repairCar', 'تصليح السيارات للميكانيكي في ورشته فقط'); return joined; }
    if (p.deadUntil > nowMs) { deny(socket, 'repairCar', 'أنت ميت'); return joined; }
    if (p.jailedUntil > nowMs) { deny(socket, 'repairCar', 'لا تستطيع أثناء السجن'); return joined; }
    if (nowMs - (p.lastRepairAt || 0) < 3000) { deny(socket, 'repairCar', 'انتظر لحظة قبل تصليح السيارة التالية'); return joined; }
    const target = nearestTarget(p, msg.targetId, 260);
    if (!target) { deny(socket, 'repairCar', 'لا يوجد لاعب حقيقي قريب تصلح سيارته'); return joined; }
    if (target.deadUntil > nowMs) { deny(socket, 'repairCar', 'اللاعب ميت'); return joined; }
    const before = Math.max(0, Math.min(100, Number(target.carCondition == null ? 100 : target.carCondition)));
    if (before >= 99.5) { deny(socket, 'repairCar', 'سيارة اللاعب سليمة 100٪'); return joined; }
    const me = accounts[usernameKey(p.name)];
    const dmg = 100 - before;
    const fee = 800 + Math.round(dmg * 25) + rankOf(me, 'ميكانيكي') * 300;
    const xpGain = 40 + Math.round(dmg) + rankOf(me, 'ميكانيكي') * 10;
    if (target.money < fee) { deny(socket, 'repairCar', 'اللاعب ما معه ' + fee + ' ريال أجرة التصليح'); return joined; }
    p.lastRepairAt = nowMs;
    target.money -= fee; p.money += fee;
    target.carCondition = 100;
    p.carsRepaired = (p.carsRepaired || 0) + 1;
    p.repairEarned = (p.repairEarned || 0) + fee;
    p.repairXpEarned = (p.repairXpEarned || 0) + xpGain;
    let level = accountLevel(me);
    if (me) {
      me.rankXp = me.rankXp || {};
      me.rankXp['ميكانيكي'] = rankXpOf(me, 'ميكانيكي') + 60 + Math.round(dmg);
      p.xp = Math.min(Math.max(0, Number(p.xp) || 0) + xpGain, xpForMaxLevel());
      me.xp = p.xp; level = accountLevel(me);
    }
    persistPlayer(p); persistPlayer(target);
    broadcast({ type: 'repairCar', byId: id, byName: p.name, targetId: target.id,
      targetName: target.name, fee, xpGain, before: Math.round(before),
      carCondition: 100, money: p.money, targetMoney: target.money,
      level, maxLevel: MAX_ACCOUNT_LEVEL, carsRepaired: p.carsRepaired });
    broadcastPlayers();
    console.log(`[*] ${p.name} صلّح سيارة ${target.name} بـ ${fee} و+${xpGain} XP (مستوى ${level}/${MAX_ACCOUNT_LEVEL})`);
  } else if (msg.type === 'arrest' || msg.type === 'fine') {
    handleEnforcement(id, socket, p, msg);
  }
  return joined;
}

function nearestTarget(actor, targetId, maxDist) {
  let target = targetId ? players.get(Number(targetId)) : null;
  if (!target) {
    let best = Infinity;
    for (const q of players.values()) {
      if (q.id === actor.id) continue;
      const d = Math.hypot(q.x - actor.x, q.y - actor.y);
      if (d < best) { best = d; target = q; }
    }
    if (best > maxDist) return null;
  }
  if (!target || target.id === actor.id) return null;
  if (Math.hypot(target.x - actor.x, target.y - actor.y) > maxDist) return null;
  return target;
}
function deny(socket, action, reason) {
  sendFrame(socket, JSON.stringify({ type: 'denied', action, reason }));
}
function handleEnforcement(id, socket, actor, msg) {
  const action = msg.type;
  if (actor.deadUntil > Date.now()) return deny(socket, action, 'أنت ميت');
  if (actor.jailedUntil > Date.now()) return deny(socket, action, 'لا تستطيع أثناء السجن');
  if (action === 'arrest' && !['شرطة', 'قوات خاصة'].includes(actor.faction))
    return deny(socket, action, 'الاعتقال للشرطة والقوات الخاصة فقط');
  if (action === 'fine' && !['شرطة', 'مرور'].includes(actor.faction))
    return deny(socket, action, 'المخالفات للشرطة والمرور فقط');
  const target = nearestTarget(actor, msg.targetId, action === 'arrest' ? 220 : 260);
  if (!target) return deny(socket, action, 'لا يوجد لاعب حقيقي قريب بما يكفي');
  if (action === 'arrest' && isSpeedingCase(msg))
    return deny(socket, action, 'تجاوز سرعة ' + SPEED_LIMIT_KMH + ' كم/س مخالفة فلوس فقط مو سجن — استخدم زر المخالفة');
  if (action === 'arrest') {
    if (target.jailedUntil > Date.now()) return deny(socket, action, 'اللاعب مسجون أصلًا');
    target.jailedUntil = Date.now() + JAIL_MS;
    target.health = Math.max(10, (target.health == null ? 100 : target.health) - 20);
    target.x = JAIL.x; target.y = JAIL.y;
    const ev = { type: 'arrest', byId: actor.id, byName: actor.name, targetId: target.id,
      targetName: target.name, jailedUntil: target.jailedUntil, x: target.x, y: target.y };
    broadcast(ev); broadcastPlayers();
    setTimeout(() => {
      if (players.get(target.id) === target && target.jailedUntil <= Date.now() + 50) {
        target.jailedUntil = 0;
        broadcast({ type: 'release', id: target.id, name: target.name });
        broadcastPlayers();
      }
    }, JAIL_MS + 50).unref?.();
    console.log(`[!] ${actor.name} اعتقل ${target.name}`);
  } else {
    const speeding = isSpeedingCase(msg);
    const amount = speeding ? speedingFine(msg)
      : Math.round(clamp(msg.amount, 100, 50000)) || 5000;
    const reason = cleanText(msg.reason, 80)
      || (speeding ? 'تجاوز سرعة ' + SPEED_LIMIT_KMH + ' كم/س — مخالفة فلوس فقط مو سجن' : 'مخالفة مرور');
    const paid = Math.min(target.money, amount);
    target.money -= paid; target.debt += amount - paid; target.fines += 1;
    persistPlayer(target);
    broadcast({ type: 'fine', byId: actor.id, byName: actor.name, byFaction: actor.faction,
      targetId: target.id, targetName: target.name, amount, paid, debt: target.debt,
      money: target.money, fines: target.fines, reason,
      speedLimitKmh: SPEED_LIMIT_KMH, speeding, jailed: false });
    broadcastPlayers();
    console.log(`[!] ${actor.name} خالف ${target.name}: ${amount}`);
  }
}
function publicPlayer(p) {
  const cc = countryOf(p.country); return { id: p.id, name: p.name, faction: p.faction, country: cc[0], countryAr: cc[1], countryEn: cc[2], countryFlag: cc[3], language: cleanLang(p.language),
    rank: rankName(accounts[usernameKey(p.name)], p.faction),
    x: p.x, y: p.y, dir: p.dir, color: p.color,
    money: p.money, debt: p.debt, fines: p.fines, jailedUntil: p.jailedUntil,
    talking: !!p.talking, state: p.state || 'idle', hasMission: !!p.mission,
    health: p.health == null ? 100 : p.health, deadUntil: p.deadUntil || 0,
    medicineStock: p.faction === 'تمريض' ? (p.medicineStock || 0) : undefined,
    xp: Math.min(Math.max(0, Number(p.xp) || 0), xpForMaxLevel()),
    level: accountLevel(accounts[usernameKey(p.name)]), maxLevel: MAX_ACCOUNT_LEVEL,
    carCondition: Math.max(0, Math.min(100, Number(p.carCondition == null ? 100 : p.carCondition))),
    carsRepaired: p.faction === 'ميكانيكي' ? (p.carsRepaired || 0) : undefined,
    abilities: rankAbilities(accounts[usernameKey(p.name)], p.faction) };
}
function broadcast(obj, exceptId) {
  const text = JSON.stringify(obj);
  for (const p of players.values()) if (p.id !== exceptId) sendFrame(p.ws, text);
}
let playersBroadcastTimer = null;
function broadcastPlayers() {
  // coalesce bursts into one players frame (efficient on small hosts)
  if (playersBroadcastTimer) return;
  playersBroadcastTimer = setTimeout(() => {
    playersBroadcastTimer = null;
    broadcast({ type: 'players', players: [...players.values()].map(publicPlayer) });
  }, 60);
  playersBroadcastTimer.unref?.();
}

// Nurse medicine stock: +1 every 5 seconds while he is in his
// hospital department (near HOSPITAL), capped by rank.
setInterval(() => {
  const now = Date.now(); let changed = false;
  for (const p of players.values()) {
    if (p.faction !== 'تمريض' || p.deadUntil > now || p.jailedUntil > now) {
      p.lastMedicineAt = now; continue;
    }
    if (Math.hypot(p.x - HOSPITAL.x, p.y - HOSPITAL.y) > 180) {
      p.lastMedicineAt = now; continue; // only in his department
    }
    const add = Math.floor((now - (p.lastMedicineAt || now)) / MEDICINE_MS);
    if (add > 0) {
      p.lastMedicineAt += add * MEDICINE_MS;
      const cap = medicineCap(accounts[usernameKey(p.name)]);
      if ((p.medicineStock || 0) < cap) {
        p.medicineStock = Math.min(cap, (p.medicineStock || 0) + add);
        persistPlayer(p); changed = true;
      }
    }
  }
  if (changed) broadcastPlayers();
}, 1000).unref?.();
externalInit().then(() => {
  checkFactionElections(); // catch up any due 3-month leader choice on startup/wake
  server.listen(PORT, HOST, () => {
    console.log(`خادم لمحة 1.0.0 يعمل على http://${HOST}:${PORT} (لمحة + شكاوى + إدارة + لعبة الحياة الواقعية${externalConfigured ? ' + حفظ خارجي' : ''})`);
  });
});
