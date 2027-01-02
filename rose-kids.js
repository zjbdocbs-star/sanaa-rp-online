'use strict';
/*
 * روز كيدز — وحدة مدمجة داخل خادم اللعبة «الحياة الواقعية»
 * (خدمة sanaa-rp-online) تحت مسار /rose-kids/ بقرار محمد:
 * «اربطه با خادم العبه» و«كل تطبيقات الخمسة اربطه».
 * بلا تبعيات خارجية. الحفظ: JSON منفصل تمامًا عن بيانات اللعبة
 * في data/rose-kids.json (أو ROSE_DATA_FILE)، فلا يلمس حسابات
 * اللعبة ولا أونلاينها. يبدأ فارغًا بصدق: لا منتجات وهمية.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '1.4.0';
const DATA_FILE = process.env.ROSE_DATA_FILE
  ? path.resolve(process.env.ROSE_DATA_FILE)
  : path.join(__dirname, 'data', 'rose-kids.json');
const MAX_BODY = 8 * 1024 * 1024; // 8MB
const CATEGORIES = ['girls', 'jalabiyas'];
const ORDER_STATUSES = ['new', 'preparing', 'shipped', 'delivered', 'cancelled'];
const MAX_OWNER_DEVICES = 10; // تطبيقات محمد: دردشة/طلبات/منتجات/تواصل على جواله

// ---------- الحالة والحفظ ----------
function emptyData() {
  return {
    products: [],
    orders: [],
    conversations: [],
    settings: { phone: '', whatsappPhone: '', contactPhone: '', deliveryFee: 0, currency: 'ر.س', announcement: '' },
    ownerDevices: [], // [{deviceIdHash, tokenHash, createdAt}] — التوكن محفوظ مجزّأ فقط
    ownerSecret: crypto.randomBytes(32).toString('hex'),
    nextOrderNumber: 1001,
  };
}

let data = emptyData();
let onChange = null; // يُسجَّل من خادم اللعبة لحفظ روز كيدز خارجيًا
function normalize(parsed) {
  const base = emptyData();
  const d = {
    products: Array.isArray(parsed && parsed.products) ? parsed.products : [],
    orders: Array.isArray(parsed && parsed.orders) ? parsed.orders : [],
    conversations: Array.isArray(parsed && parsed.conversations) ? parsed.conversations : [],
    settings: Object.assign(base.settings, (parsed && parsed.settings) || {}),
    ownerDevices: Array.isArray(parsed && parsed.ownerDevices) ? parsed.ownerDevices : [],
    ownerSecret: parsed && typeof parsed.ownerSecret === 'string' && parsed.ownerSecret
      ? parsed.ownerSecret : base.ownerSecret,
    nextOrderNumber: parsed && Number.isInteger(parsed.nextOrderNumber) && parsed.nextOrderNumber > 0
      ? parsed.nextOrderNumber : 1001,
  };
  if (!d.settings.whatsappPhone && d.settings.phone) d.settings.whatsappPhone = d.settings.phone;
  if (!d.settings.contactPhone && d.settings.phone) d.settings.contactPhone = d.settings.phone;
  return d;
}
function load() {
  try {
    data = normalize(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      // محمد: «لزم يكون مسح أطلب ال من اشخص مو طلقاي» — ملف تالف
      // لا يُمسح ولا يُستبدل تلقائيًا؛ يُحفظ كما هو نسخةً جانبًا.
      console.error('تعذّرت قراءة ملف بيانات روز كيدز، حُفظ كما هو:', e.message);
      try { fs.renameSync(DATA_FILE, DATA_FILE + '.corrupt-' + Date.now()); } catch (e2) {}
    }
    data = emptyData();
    save(false);
  }
}
function save(notify) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
  if (notify !== false && onChange) { try { onChange(); } catch (e) {} }
}
function counts() {
  return { products: data.products.length, orders: data.orders.length,
    conversations: data.conversations.length };
}
function snapshot() { return JSON.parse(JSON.stringify(data)); }
function restore(snap) {
  if (!snap || typeof snap !== 'object') return false;
  const incoming = normalize(snap);
  const inCount = incoming.products.length + incoming.orders.length + incoming.conversations.length;
  const curCount = data.products.length + data.orders.length + data.conversations.length;
  // لا تصفير تلقائي أبدًا: نسخة خارجية فارغة لا تمسح بيانات موجودة،
  // وبيانات محلية موجودة لا تُستبدل بنسخة أقدم.
  if (inCount === 0 && curCount > 0) return false;
  if (curCount > 0) return false;
  data = incoming;
  save(false);
  return true;
}
function setOnChange(fn) { onChange = typeof fn === 'function' ? fn : null; }

// ---------- أدوات ----------
const sha256 = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const newId = () => crypto.randomUUID();
const newToken = () => crypto.randomBytes(32).toString('hex');
const now = () => new Date().toISOString();
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function tokenMatches(token, hash) {
  if (!token || !hash) return false;
  const a = Buffer.from(sha256(token), 'utf8');
  const b = Buffer.from(String(hash), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// توكن مالك ثابت لكل جهاز: مشتق بسرّ الخادم، ومحفوظ خادميًا مجزّأ فقط،
// فإعادة ربط الجهاز نفسه ترجع التوكن نفسه دون حفظه صريحًا.
function ownerTokenFor(deviceId) {
  return crypto.createHmac('sha256', data.ownerSecret)
    .update('owner-device:' + deviceId, 'utf8').digest('hex');
}
function isOwner(req) {
  const token = req.headers['x-owner-token'];
  if (!token || typeof token !== 'string') return false;
  return data.ownerDevices.some((d) => tokenMatches(token, d.tokenHash));
}
function validImage(v) {
  if (v === undefined || v === null || v === '') return true;
  if (typeof v !== 'string') return false;
  return /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/.test(v)
    || /^https?:\/\//.test(v);
}
function publicProduct(p) {
  return {
    id: p.id, name: p.name, category: p.category, price: p.price,
    colors: p.colors, sizes: p.sizes, image: p.image || '',
    description: p.description || '', active: p.active !== false,
    quantity: (p.quantity === null || p.quantity === undefined) ? null : p.quantity,
  };
}
function publicOrder(o) {
  return {
    id: o.id, number: o.number, name: o.name, phone: o.phone,
    address: o.address, city: o.city, items: o.items,
    subtotal: o.subtotal, deliveryFee: o.deliveryFee, total: o.total,
    status: o.status, createdAt: o.createdAt,
  };
}
function publicMessage(m) {
  return {
    id: m.id, from: m.from, text: m.text || '', image: m.image || '',
    createdAt: m.createdAt,
    readByOwner: !!m.readByOwner, readByCustomer: !!m.readByCustomer,
  };
}

function validateProductInput(input, existing) {
  const base = existing ? publicProduct(existing) : {
    name: '', category: '', price: 0, colors: [], sizes: [],
    image: '', description: '', active: true, quantity: null,
  };
  const p = Object.assign({}, base);
  if (input.name !== undefined) p.name = str(input.name, 200);
  if (input.category !== undefined) p.category = str(input.category, 50);
  if (input.price !== undefined) p.price = Number(input.price);
  if (input.description !== undefined) p.description = str(input.description, 2000);
  if (input.image !== undefined) p.image = typeof input.image === 'string' ? input.image : '';
  if (input.active !== undefined) p.active = !!input.active;
  if (input.quantity !== undefined) {
    if (input.quantity === null || input.quantity === '') p.quantity = null;
    else {
      const q = Number(input.quantity);
      if (!Number.isInteger(q) || q < 0 || q > 100000) return { error: 'الكمية يجب أن تكون رقمًا صحيحًا صفرًا أو أكثر' };
      p.quantity = q;
    }
  }
  if (input.colors !== undefined) {
    if (!Array.isArray(input.colors)) return { error: 'الألوان يجب أن تكون قائمة' };
    p.colors = [];
    for (const c of input.colors) {
      const name = str(c && c.name, 100);
      const hex = str(c && c.hex, 20);
      if (!name) return { error: 'كل لون يحتاج اسمًا' };
      if (hex && !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(hex)) {
        return { error: 'صيغة لون غير صحيحة: ' + hex };
      }
      p.colors.push({ name, hex: hex || '#000000' });
    }
  }
  if (input.sizes !== undefined) {
    if (!Array.isArray(input.sizes)) return { error: 'المقاسات يجب أن تكون قائمة' };
    p.sizes = input.sizes
      .map((s) => (typeof s === 'number' ? String(s) : str(s, 50)))
      .filter(Boolean);
  }
  if (!p.name) return { error: 'اسم المنتج مطلوب' };
  if (!CATEGORIES.includes(p.category)) {
    return { error: 'القسم يجب أن يكون girls أو jalabiyas فقط' };
  }
  if (!Number.isFinite(p.price) || p.price < 0) return { error: 'السعر غير صحيح' };
  p.price = round2(p.price);
  if (!validImage(p.image)) return { error: 'الصورة يجب أن تكون dataURL لصورة' };
  return { product: p };
}

// ---------- HTTP ----------
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, x-owner-token',
  });
  res.end(body);
}
const fail = (res, status, error) => send(res, status, { error });

function readBody(req, res) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY) {
        done = true;
        fail(res, 413, 'حجم الطلب أكبر من 8MB');
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        fail(res, 400, 'JSON غير صحيح');
        resolve(null);
      }
    });
    req.on('error', () => { if (!done) { done = true; resolve(null); } });
  });
}

async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method;

  if (method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, x-owner-token',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  // صحة الخادم
  if (method === 'GET' && (pathname === '/health' || pathname === '/')) {
    return send(res, 200, {
      ok: true, app: 'rose-kids', version: VERSION,
      products: data.products.length,
      orders: data.orders.length,
      conversations: data.conversations.length,
    });
  }

  // المتجر العام
  if (method === 'GET' && pathname === '/api/store') {
    return send(res, 200, {
      products: data.products.filter((p) => p.active !== false).map(publicProduct),
      settings: {
        phone: data.settings.contactPhone || data.settings.whatsappPhone || data.settings.phone || '',
        whatsappPhone: data.settings.whatsappPhone || '',
        contactPhone: data.settings.contactPhone || '',
        deliveryFee: round2(data.settings.deliveryFee || 0),
        currency: data.settings.currency || 'ر.س',
        announcement: data.settings.announcement || '',
      },
    });
  }

  // إنشاء طلب زبون — الأسعار تُحسب خادميًا من الكتالوج
  if (method === 'POST' && pathname === '/api/orders') {
    const body = await readBody(req, res);
    if (body === null) return;
    const name = str(body.name, 200);
    const phone = str(body.phone, 50);
    const address = str(body.address, 500);
    const city = str(body.city, 200);
    if (!name || !phone || !address || !city) {
      return fail(res, 400, 'الاسم ورقم الجوال والعنوان والمدينة كلها مطلوبة');
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return fail(res, 400, 'الطلب يحتاج قطعة واحدة على الأقل');
    }
    const items = [];
    let subtotal = 0;
    for (const raw of body.items) {
      const product = data.products.find((p) => p.id === (raw && raw.productId));
      if (!product || product.active === false) {
        return fail(res, 400, 'منتج غير موجود أو غير متاح');
      }
      const color = str(raw.color, 100);
      const size = typeof raw.size === 'number' ? String(raw.size) : str(raw.size, 50);
      const qty = Number(raw.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
        return fail(res, 400, 'الكمية غير صحيحة');
      }
      if (product.colors.length > 0 && !product.colors.some((c) => c.name === color)) {
        return fail(res, 400, 'اللون غير متاح لهذه القطعة: ' + (color || '(فارغ)'));
      }
      if (product.sizes.length > 0 && !product.sizes.includes(size)) {
        return fail(res, 400, 'المقاس غير متاح لهذه القطعة: ' + (size || '(فارغ)'));
      }
      if (product.quantity !== null && product.quantity !== undefined) {
        const already = items.filter((x) => x.productId === product.id)
          .reduce((a, x) => a + x.qty, 0);
        if (already + qty > product.quantity) {
          return fail(res, 400, 'الكمية المتوفرة من «' + product.name + '» هي ' + product.quantity + ' فقط');
        }
      }
      const price = round2(product.price);
      const total = round2(price * qty);
      subtotal = round2(subtotal + total);
      items.push({
        productId: product.id, name: product.name, color, size, qty, price, total,
      });
    }
    for (const it of items) {
      const prod = data.products.find((x) => x.id === it.productId);
      if (prod && prod.quantity !== null && prod.quantity !== undefined) {
        prod.quantity = Math.max(0, prod.quantity - it.qty);
      }
    }
    const deliveryFee = round2(data.settings.deliveryFee || 0);
    const token = newToken();
    const order = {
      id: newId(),
      number: data.nextOrderNumber++,
      name, phone, address, city, items,
      subtotal, deliveryFee, total: round2(subtotal + deliveryFee),
      status: 'new', createdAt: now(), tokenHash: sha256(token),
    };
    data.orders.push(order);
    save();
    return send(res, 201, { order: publicOrder(order), token });
  }

  // متابعة طلب الزبون بتوكنه
  let m = pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (method === 'GET' && m) {
    const order = data.orders.find((o) => o.id === decodeURIComponent(m[1]));
    if (!order) return fail(res, 404, 'الطلب غير موجود');
    const token = url.searchParams.get('token') || '';
    if (!tokenMatches(token, order.tokenHash)) return fail(res, 403, 'توكن الطلب غير صحيح');
    return send(res, 200, { order: publicOrder(order) });
  }

  // بدء دردشة زبون
  if (method === 'POST' && pathname === '/api/chat/start') {
    const body = await readBody(req, res);
    if (body === null) return;
    const name = str(body.name, 200);
    if (!name) return fail(res, 400, 'الاسم مطلوب لبدء الدردشة');
    const token = newToken();
    const conversation = {
      id: newId(), name, createdAt: now(), tokenHash: sha256(token), messages: [],
    };
    data.conversations.push(conversation);
    save();
    return send(res, 201, {
      conversation: { id: conversation.id, name: conversation.name, createdAt: conversation.createdAt },
      token,
    });
  }

  // رسائل دردشة الزبون
  m = pathname.match(/^\/api\/chat\/([^/]+)\/messages$/);
  if (m && (method === 'GET' || method === 'POST')) {
    const conversation = data.conversations.find((c) => c.id === decodeURIComponent(m[1]));
    if (!conversation) return fail(res, 404, 'المحادثة غير موجودة');
    let body = {};
    if (method === 'POST') {
      body = await readBody(req, res);
      if (body === null) return;
    }
    const token = (method === 'POST' ? str(body.token, 200) : '')
      || url.searchParams.get('token') || '';
    if (!tokenMatches(token, conversation.tokenHash)) {
      return fail(res, 403, 'توكن المحادثة غير صحيح');
    }
    if (method === 'GET') {
      // قراءة الزبون تعلّم ردود المالك مقروءة (علامات قراءة حقيقية)
      let changed = false;
      for (const msg of conversation.messages) {
        if (msg.from === 'owner' && !msg.readByCustomer) {
          msg.readByCustomer = true;
          changed = true;
        }
      }
      if (changed) save();
      return send(res, 200, { messages: conversation.messages.map(publicMessage) });
    }
    const text = str(body.text, 4000);
    const image = typeof body.image === 'string' ? body.image : '';
    if (!text && !image) return fail(res, 400, 'الرسالة فارغة');
    if (!validImage(image)) return fail(res, 400, 'الصورة يجب أن تكون dataURL لصورة');
    const message = {
      id: newId(), from: 'customer', text, image, createdAt: now(),
      readByOwner: false, readByCustomer: true,
    };
    conversation.messages.push(message);
    save();
    return send(res, 201, { message: publicMessage(message) });
  }

  // ربط جهاز المالك: أول 3 أجهزة مختلفة فقط
  if (method === 'POST' && pathname === '/api/owner/bind') {
    const body = await readBody(req, res);
    if (body === null) return;
    const deviceId = str(body.deviceId, 500);
    if (!deviceId || deviceId.length < 4) return fail(res, 400, 'معرّف الجهاز مطلوب');
    const deviceIdHash = sha256(deviceId);
    const existing = data.ownerDevices.find((d) => d.deviceIdHash === deviceIdHash);
    if (existing) return send(res, 200, { token: ownerTokenFor(deviceId) });
    if (data.ownerDevices.length >= MAX_OWNER_DEVICES) {
      return fail(res, 403, 'اكتمل عدد أجهزة المالك المربوطة (3)');
    }
    const token = ownerTokenFor(deviceId);
    data.ownerDevices.push({ deviceIdHash, tokenHash: sha256(token), createdAt: now() });
    save();
    return send(res, 201, { token });
  }

  // ---------- نقاط المالك (تتطلب x-owner-token) ----------
  if (pathname.startsWith('/api/owner/')) {
    if (!isOwner(req)) return fail(res, 401, 'توكن المالك مطلوب أو غير صحيح');

    if (pathname === '/api/owner/products' && method === 'GET') {
      return send(res, 200, { products: data.products.map(publicProduct) });
    }
    if (pathname === '/api/owner/products' && method === 'POST') {
      const body = await readBody(req, res);
      if (body === null) return;
      const { product, error } = validateProductInput(body, null);
      if (error) return fail(res, 400, error);
      const created = Object.assign({ id: newId() }, product);
      data.products.push(created);
      save();
      return send(res, 201, { product: publicProduct(created) });
    }
    m = pathname.match(/^\/api\/owner\/products\/([^/]+)$/);
    if (m && (method === 'PUT' || method === 'DELETE')) {
      const idx = data.products.findIndex((p) => p.id === decodeURIComponent(m[1]));
      if (idx === -1) return fail(res, 404, 'المنتج غير موجود');
      if (method === 'DELETE') {
        data.products.splice(idx, 1);
        save();
        return send(res, 200, { ok: true });
      }
      const body = await readBody(req, res);
      if (body === null) return;
      const { product, error } = validateProductInput(body, data.products[idx]);
      if (error) return fail(res, 400, error);
      data.products[idx] = Object.assign({ id: data.products[idx].id }, product);
      save();
      return send(res, 200, { product: publicProduct(data.products[idx]) });
    }

    if (pathname === '/api/owner/settings' && method === 'PUT') {
      const body = await readBody(req, res);
      if (body === null) return;
      const cleanPhone = (v) => str(v, 50).replace(/[^\d+]/g, '');
      const validPhone = (raw, v) => (v === '' && !/[A-Za-z]/.test(String(raw || '')))
        || /^\+?\d{7,15}$/.test(v);
      if (body.whatsappPhone !== undefined) {
        const v = cleanPhone(body.whatsappPhone);
        if (!validPhone(body.whatsappPhone, v)) return fail(res, 400, 'رقم الواتساب غير صحيح');
        data.settings.whatsappPhone = v;
      }
      if (body.contactPhone !== undefined) {
        const v = cleanPhone(body.contactPhone);
        if (!validPhone(body.contactPhone, v)) return fail(res, 400, 'رقم التواصل غير صحيح');
        data.settings.contactPhone = v;
      }
      if (body.phone !== undefined) {
        const v = cleanPhone(body.phone);
        if (!validPhone(body.phone, v)) return fail(res, 400, 'رقم الجوال غير صحيح');
        data.settings.phone = v;
        if (body.whatsappPhone === undefined) data.settings.whatsappPhone = v;
        if (body.contactPhone === undefined) data.settings.contactPhone = v;
      }
      data.settings.phone = data.settings.contactPhone || data.settings.whatsappPhone || '';
      if (body.announcement !== undefined) data.settings.announcement = str(body.announcement, 500);
      if (body.currency !== undefined) {
        data.settings.currency = str(body.currency, 20) || 'ر.س';
      }
      if (body.deliveryFee !== undefined) {
        const fee = Number(body.deliveryFee);
        if (!Number.isFinite(fee) || fee < 0) return fail(res, 400, 'رسوم التوصيل غير صحيحة');
        data.settings.deliveryFee = round2(fee);
      }
      save();
      return send(res, 200, { settings: data.settings });
    }

    if (pathname === '/api/owner/orders' && method === 'GET') {
      const orders = data.orders.slice().reverse().map(publicOrder); // الأحدث أولًا
      return send(res, 200, { orders });
    }
    m = pathname.match(/^\/api\/owner\/orders\/([^/]+)$/);
    if (m && method === 'PATCH') {
      const body = await readBody(req, res);
      if (body === null) return;
      const order = data.orders.find((o) => o.id === decodeURIComponent(m[1]));
      if (!order) return fail(res, 404, 'الطلب غير موجود');
      if (!ORDER_STATUSES.includes(body.status)) {
        return fail(res, 400, 'الحالة يجب أن تكون: ' + ORDER_STATUSES.join('|'));
      }
      if (order.status !== 'cancelled' && body.status === 'cancelled') {
        for (const it of order.items) {
          const prod = data.products.find((x) => x.id === it.productId);
          if (prod && prod.quantity !== null && prod.quantity !== undefined) prod.quantity += it.qty;
        }
      } else if (order.status === 'cancelled' && body.status !== 'cancelled') {
        for (const it of order.items) {
          const prod = data.products.find((x) => x.id === it.productId);
          if (prod && prod.quantity !== null && prod.quantity !== undefined) {
            if (prod.quantity < it.qty) return fail(res, 400, 'الكمية ما عادت تكفي لإرجاع الطلب');
          }
        }
        for (const it of order.items) {
          const prod = data.products.find((x) => x.id === it.productId);
          if (prod && prod.quantity !== null && prod.quantity !== undefined) prod.quantity -= it.qty;
        }
      }
      order.status = body.status;
      save();
      return send(res, 200, { order: publicOrder(order) });
    }

    if (pathname === '/api/owner/conversations' && method === 'GET') {
      const conversations = data.conversations.map((c) => {
        const last = c.messages[c.messages.length - 1];
        return {
          id: c.id,
          name: c.name,
          lastMessage: last ? (last.text || (last.image ? '[صورة]' : '')) : '',
          lastAt: last ? last.createdAt : c.createdAt,
          unread: c.messages.filter((x) => x.from === 'customer' && !x.readByOwner).length,
        };
      }).sort((a, b) => String(b.lastAt).localeCompare(String(a.lastAt)));
      return send(res, 200, { conversations });
    }
    m = pathname.match(/^\/api\/owner\/conversations\/([^/]+)\/messages$/);
    if (m && (method === 'GET' || method === 'POST')) {
      const conversation = data.conversations.find((c) => c.id === decodeURIComponent(m[1]));
      if (!conversation) return fail(res, 404, 'المحادثة غير موجودة');
      if (method === 'GET') {
        // قراءة المالك تعلّم رسائل الزبون مقروءة
        let changed = false;
        for (const msg of conversation.messages) {
          if (msg.from === 'customer' && !msg.readByOwner) {
            msg.readByOwner = true;
            changed = true;
          }
        }
        if (changed) save();
        return send(res, 200, { messages: conversation.messages.map(publicMessage) });
      }
      const body = await readBody(req, res);
      if (body === null) return;
      const text = str(body.text, 4000);
      const image = typeof body.image === 'string' ? body.image : '';
      if (!text && !image) return fail(res, 400, 'الرسالة فارغة');
      if (!validImage(image)) return fail(res, 400, 'الصورة يجب أن تكون dataURL لصورة');
      const message = {
        id: newId(), from: 'owner', text, image, createdAt: now(),
        readByOwner: true, readByCustomer: false,
      };
      conversation.messages.push(message);
      save();
      return send(res, 201, { message: publicMessage(message) });
    }

    return fail(res, 404, 'نقطة مالك غير موجودة');
  }

  return fail(res, 404, 'غير موجود');
}

load();

// يُستدعى من خادم اللعبة بعد تجريد بادئة /rose-kids من الرابط.
function handle(req, res) {
  handler(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) fail(res, 500, 'خطأ داخلي في الخادم');
  });
}
function health() {
  return {
    roseKids: true, roseKidsVersion: VERSION,
    roseKidsProducts: data.products.length,
    roseKidsOrders: data.orders.length,
    roseKidsConversations: data.conversations.length,
  };
}
module.exports = { handle, health, VERSION, snapshot, restore, counts, setOnChange };
