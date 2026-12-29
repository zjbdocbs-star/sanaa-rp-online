// صنعاء رول بلاي — خادم الأونلاين (حسابات بريد + صوت قرباني + راديو فصائل + مهام)
// خادم WebSocket بلا أي مكتبات خارجية (Node.js فقط). الصوت نفسه WebRTC بين
// المتصفحات؛ الخادم يمرّر إشارات الاتصال فقط بين اللاعبين القريبين.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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
    if (token) sessions.delete(crypto.createHash('sha256').update(token).digest('hex'));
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
// when Render redeploys/restarts the service. Media is capped
// (image <=3MB, video <=8MB) and only the newest 200 posts are kept.
const LAMHA_FILE = process.env.LAMHA_FILE || path.join(path.dirname(ACCOUNTS_FILE), 'lamha.json');
let lamha = { users: {}, posts: [] };
try { const p = JSON.parse(fs.readFileSync(LAMHA_FILE, 'utf8')); if (p && p.users && Array.isArray(p.posts)) lamha = p; } catch (e) {}
const lamhaSessions = new Map(); // sha256(token) -> handleKey
function saveLamha() {
  fs.mkdirSync(path.dirname(LAMHA_FILE), { recursive: true });
  const tmp = LAMHA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(lamha), { mode: 0o600 });
  fs.renameSync(tmp, LAMHA_FILE);
  try { fs.chmodSync(LAMHA_FILE, 0o600); } catch (e) {}
}
function lamhaUser(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const key = crypto.createHash('sha256').update(m[1].trim()).digest('hex');
  const hk = lamhaSessions.get(key);
  return hk ? (lamha.users[hk] || null) : null;
}
function lamhaPublicPost(p, me) {
  return { id: p.id, handle: p.handle, name: p.name, cap: p.cap, tags: p.tags || '',
    kind: p.kind, media: p.media, at: p.at, likes: (p.likes || []).length,
    likedByMe: !!(me && (p.likes || []).includes(me.handle)),
    followingAuthor: !!(me && (me.following || []).includes(p.handle)),
    mine: !!(me && me.handle === p.handle),
    comments: (p.comments || []).map(c => ({ handle: c.handle, name: c.name, text: c.text, at: c.at })) };
}
function lamhaCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}
async function handleLamha(req, res, pathname) {
  lamhaCors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const me = lamhaUser(req);
  if (pathname === '/api/lamha/feed' && req.method === 'GET') {
    const posts = lamha.posts.slice().sort((a, b) => b.at - a.at).slice(0, 100)
      .map(p => lamhaPublicPost(p, me));
    return sendJson(res, 200, { ok: true, posts, users: Object.keys(lamha.users).length,
      me: me ? { handle: me.handle, name: me.name, following: me.following || [] } : null });
  }
  if ((pathname === '/api/lamha/register' || pathname === '/api/lamha/login') && req.method === 'POST') {
    if (authRateLimited(req)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة، انتظر شوي وحاول مرة ثانية' });
    let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
    const handle = String(body.handle || '').trim().replace(/^@/, '').replace(/\s+/g, '_');
    const name = cleanText(body.name || handle, 30) || handle;
    const password = String(body.password || '');
    if (!validUsername(handle)) return sendJson(res, 400, { ok: false, error: 'اسم المستخدم من 3 إلى 24 حرفًا أو رقمًا' });
    if (password.length < 6 || password.length > 72) return sendJson(res, 400, { ok: false, error: 'كلمة المرور 6 أحرف على الأقل' });
    const hk = usernameKey(handle);
    if (pathname === '/api/lamha/register') {
      if (lamha.users[hk]) return sendJson(res, 409, { ok: false, error: 'اسم المستخدم موجود، سجّل دخول أو اختر اسمًا ثانيًا' });
      lamha.users[hk] = { handle, name, password: await makePasswordRecord(password),
        following: [], createdAt: new Date().toISOString() };
      saveLamha();
    } else {
      const u = lamha.users[hk];
      if (!u || !(await verifyPassword(password, u.password)))
        return sendJson(res, 401, { ok: false, error: 'اسم المستخدم أو كلمة المرور خطأ' });
    }
    const u = lamha.users[hk];
    const token = crypto.randomBytes(32).toString('base64url');
    lamhaSessions.set(crypto.createHash('sha256').update(token).digest('hex'), hk);
    return sendJson(res, pathname.endsWith('register') ? 201 : 200,
      { ok: true, token, me: { handle: u.handle, name: u.name, following: u.following || [] } });
  }
  if (!me) return sendJson(res, 401, { ok: false, error: 'لازم تسجل دخول بحسابك في لمحة أولًا' });
  if (pathname === '/api/lamha/posts' && req.method === 'POST') {
    let body; try { body = await readJsonBody(req, 12000000); }
    catch (e) { return sendJson(res, 413, { ok: false, error: 'الملف كبير، الصورة حتى 3 ميجا والفيديو حتى 8 ميجا' }); }
    const kind = body.kind === 'video' ? 'video' : 'image';
    const media = String(body.media || '');
    const cap = cleanText(body.cap || '', 220) || 'منشوري على لمحة';
    const tags = cleanText(body.tags || '', 120);
    if (!media.startsWith('data:' + kind + '/'))
      return sendJson(res, 400, { ok: false, error: 'اختر فيديو أو صورة من جوالك' });
    const bytes = Math.floor(media.length * 3 / 4);
    if (bytes > (kind === 'video' ? 8 * 1024 * 1024 : 3 * 1024 * 1024))
      return sendJson(res, 413, { ok: false, error: 'الملف كبير، الصورة حتى 3 ميجا والفيديو حتى 8 ميجا' });
    const post = { id: 'p' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      handle: me.handle, name: me.name, cap, tags, kind, media, at: Date.now(), likes: [], comments: [] };
    lamha.posts.push(post);
    lamha.posts = lamha.posts.slice(-200);
    saveLamha();
    return sendJson(res, 201, { ok: true, post: lamhaPublicPost(post, me) });
  }
  const mLike = pathname.match(/^\/api\/lamha\/posts\/([\w-]+)\/(like|comment)$/);
  if (mLike && req.method === 'POST') {
    const post = lamha.posts.find(p => p.id === mLike[1]);
    if (!post) return sendJson(res, 404, { ok: false, error: 'المنشور مو موجود' });
    if (mLike[2] === 'like') {
      post.likes = post.likes || [];
      const i = post.likes.indexOf(me.handle);
      if (i >= 0) post.likes.splice(i, 1); else post.likes.push(me.handle);
    } else {
      let body; try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { ok: false, error: 'بيانات غير صحيحة' }); }
      const text = cleanText(body.text || '', 220);
      if (!text) return sendJson(res, 400, { ok: false, error: 'اكتب تعليقك أولًا' });
      post.comments = (post.comments || []).slice(-200);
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
    me.following = me.following || [];
    const i = me.following.indexOf(target.handle);
    if (i >= 0) me.following.splice(i, 1); else me.following.push(target.handle);
    saveLamha();
    return sendJson(res, 200, { ok: true, following: me.following });
  }
  return sendJson(res, 404, { ok: false, error: 'not found' });
}

const server = http.createServer(async (req, res) => {
  let pathname = '/'; let urlObj = null;
  try { urlObj = new URL(req.url, 'http://localhost'); pathname = urlObj.pathname; } catch (e) {}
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
    sendJson(res, 200, { ok: true, version: 'online-3', players: players.size,
      accounts: Object.keys(accounts).length, lamhaUsers: Object.keys(lamha.users).length, lamhaPosts: lamha.posts.length, factionLeaders: factionLeaders(),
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
checkFactionElections(); // catch up any due 3-month leader choice on startup/wake
server.listen(PORT, HOST, () => {
  console.log(`صنعاء رول بلاي — خادم الأونلاين online-3 يعمل على http://${HOST}:${PORT} (حساب بريد + صوت قرباني + مهام في مكانها + خدمات أكفأ)`);
});
