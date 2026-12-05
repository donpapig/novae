const crypto = require('crypto');

const SERVICE_CATALOG = {
  fitness: { title: 'Private fitness session', price_cents: 18000, currency: 'EUR', duration: '60 min' },
  wellness: { title: 'Wellness and recovery', price_cents: 22000, currency: 'EUR', duration: '90 min' },
  hiking: { title: 'Hiking & outdoor activities', price_cents: 25000, currency: 'EUR', duration: 'Half day' },
  retreat: { title: 'Camps & retreats', price_cents: 120000, currency: 'EUR', duration: 'Multi-day' },
  consulting: { title: 'Business consultation', price_cents: 35000, currency: 'EUR', duration: '60 min' },
};

const localFallback = [];

function getEnv(key, fallback = '') {
  return (process.env[key] || fallback).trim();
}

function supabaseConfigured() {
  const url = getEnv('SUPABASE_URL');
  const key = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_PUBLISHABLE_KEY');
  return url.startsWith('https://') && Boolean(key);
}

async function supabaseFetch(method, path, payload) {
  const base = getEnv('SUPABASE_URL').replace(/\/+$/, '');
  const key = getEnv('SUPABASE_SERVICE_ROLE_KEY') || getEnv('SUPABASE_PUBLISHABLE_KEY');
  const res = await fetch(`${base}/rest/v1/${path.replace(/^\/+/, '')}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text}`);
  return text ? JSON.parse(text) : [];
}

function signSession(username) {
  const secret = getEnv('SESSION_SECRET', 'anvoll-dev-secret');
  const sig = crypto.createHmac('sha256', secret).update(username).digest('hex');
  return `${username}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes('.')) return false;
  const [username] = token.split('.', 1);
  const expected = signSession(username);
  return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}

function isAdmin(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)anvoll_admin=([^;]+)/);
  return Boolean(match && verifySession(decodeURIComponent(match[1])));
}

module.exports = async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  const send = (status, data, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(data));
  };

  if (req.method === 'GET' && path === '/api/config') {
    return send(200, {
      supabaseConfigured: supabaseConfigured(),
      storageMode: supabaseConfigured() ? 'supabase' : 'local',
      stripePublishableKey: getEnv('STRIPE_PUBLISHABLE_KEY'),
      services: SERVICE_CATALOG,
    });
  }

  if (req.method === 'GET' && path === '/api/admin/me') {
    return send(200, { authenticated: isAdmin(req) });
  }

  if (req.method === 'POST' && path === '/api/admin/login') {
    const password = String(req.body?.password || '');
    const expected = getEnv('ADMIN_PASSWORD', 'anvoll-admin-2026');
    if (password !== expected) return send(401, { error: 'Invalid password' });
    const token = signSession('admin');
    return send(200, { authenticated: true }, {
      'Set-Cookie': `anvoll_admin=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
    });
  }

  if (req.method === 'POST' && path === '/api/admin/logout') {
    return send(200, { authenticated: false }, {
      'Set-Cookie': 'anvoll_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    });
  }

  if (req.method === 'GET' && path === '/api/admin/stats') {
    if (!isAdmin(req)) return send(401, { error: 'Unauthorized' });
    try {
      const rows = supabaseConfigured()
        ? await supabaseFetch('GET', 'bookings?select=*&order=created_at.desc')
        : localFallback;
      return send(200, {
        total: rows.length,
        consultations: rows.filter((r) => r.service === 'consulting').length,
        confirmed: rows.filter((r) => r.status === 'confirmed').length,
        pending: rows.filter((r) => r.status === 'pending').length,
        revenue_cents: rows.filter((r) => r.payment_status === 'paid').reduce((s, r) => s + Number(r.amount_cents || 0), 0),
        currency: 'EUR',
        storageMode: supabaseConfigured() ? 'supabase' : 'local',
      });
    } catch (err) {
      return send(500, { error: err.message });
    }
  }

  if (req.method === 'GET' && path === '/api/bookings') {
    if (!isAdmin(req)) return send(401, { error: 'Unauthorized' });
    try {
      const rows = supabaseConfigured()
        ? await supabaseFetch('GET', 'bookings?select=*&order=created_at.desc')
        : localFallback;
      return send(200, { bookings: rows });
    } catch (err) {
      return send(500, { error: err.message });
    }
  }

  if (req.method === 'POST' && path === '/api/bookings') {
    try {
      const body = req.body || {};
      const service = String(body.service || '').trim();
      if (!SERVICE_CATALOG[service]) return send(400, { error: 'Invalid service' });
      const spec = SERVICE_CATALOG[service];
      const guests = Math.max(1, Number(body.guests || 1));
      const payment_method = ['card', 'bank_transfer', 'pay_on_arrival'].includes(body.payment_method)
        ? body.payment_method
        : 'card';
      const payment_status = payment_method === 'card' ? 'paid' : 'pending';
      const amount_cents = spec.price_cents * (service === 'consulting' || service === 'retreat' ? 1 : guests);

      const record = {
        reference_code: 'ANV-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
        service,
        preferred_date: String(body.preferred_date || '').trim(),
        guests,
        details: body.details || {},
        contact_name: String(body.contact_name || '').trim(),
        contact_email: String(body.contact_email || '').trim(),
        contact_phone: String(body.contact_phone || '').trim(),
        payment_method,
        payment_status,
        amount_cents,
        currency: spec.currency,
        payment_reference: payment_method === 'card' ? 'PAY-' + crypto.randomBytes(4).toString('hex').toUpperCase() : null,
        status: payment_status === 'paid' ? 'confirmed' : 'pending',
        admin_notes: '',
      };

      if (supabaseConfigured()) {
        const inserted = await supabaseFetch('POST', 'bookings', record);
        return send(201, { booking: inserted[0] || record });
      }
      record.id = crypto.randomBytes(16).toString('hex');
      record.created_at = new Date().toISOString();
      localFallback.unshift(record);
      return send(201, { booking: record });
    } catch (err) {
      return send(500, { error: err.message });
    }
  }

  if (req.method === 'PATCH' && path.startsWith('/api/bookings/')) {
    if (!isAdmin(req)) return send(401, { error: 'Unauthorized' });
    const id = decodeURIComponent(path.slice('/api/bookings/'.length).replace(/\/+$/, ''));
    const body = req.body || {};
    const patch = {};
    for (const k of ['status', 'payment_status', 'admin_notes']) {
      if (k in body) patch[k] = body[k];
    }
    try {
      if (supabaseConfigured()) {
        const updated = await supabaseFetch('PATCH', `bookings?id=eq.${encodeURIComponent(id)}`, patch);
        return send(200, { booking: updated[0] || null });
      }
      const row = localFallback.find((r) => r.id === id);
      if (!row) return send(404, { error: 'Not found' });
      Object.assign(row, patch);
      return send(200, { booking: row });
    } catch (err) {
      return send(500, { error: err.message });
    }
  }

  return send(404, { error: 'Not found' });
};
