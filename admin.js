(() => {
  const byId = (id) => document.getElementById(id);
  const loginSection = byId('admin-login-section');
  const dashboard = byId('admin-dashboard');
  const loginForm = byId('admin-login-form');
  const loginError = byId('login-error');
  const tbody = byId('bookings-tbody');
  const modal = byId('detail-modal');
  const updateForm = byId('modal-update-form');
  const tabs = [...document.querySelectorAll('.admin-tab')];
  const paymentsBreakdown = byId('payments-breakdown');

  let allBookings = [];
  let activeBookingId = null;
  let activeTab = 'all';

  const serviceLabels = {
    fitness: 'Private fitness',
    wellness: 'Wellness & recovery',
    hiking: 'Hiking & outdoor',
    retreat: 'Camps & retreats',
    consulting: 'Business consultation',
  };

  async function checkAuth() {
    try {
      const res = await fetch('/api/admin/me');
      if (!res.ok) throw new Error('Auth check failed');
      const data = await res.json();
      if (data.authenticated) {
        loginSection.hidden = true;
        dashboard.hidden = false;
        await loadDashboard();
        return;
      }
    } catch {
      // Show login form if API is unavailable or unauthenticated
    }
    dashboard.hidden = true;
    loginSection.hidden = false;
  }

  async function loadDashboard() {
    const [statsRes, bookingsRes] = await Promise.all([
      fetch('/api/admin/stats'),
      fetch('/api/bookings'),
    ]);
    if (statsRes.status === 401 || bookingsRes.status === 401) {
      dashboard.hidden = true;
      loginSection.hidden = false;
      return;
    }
    const stats = await statsRes.json();
    const data = await bookingsRes.json();
    allBookings = data.bookings || [];

    byId('kpi-total').textContent = stats.total ?? 0;
    byId('kpi-consultations').textContent = stats.consultations ?? 0;
    byId('kpi-confirmed').textContent = stats.confirmed ?? 0;
    byId('kpi-pending-note').textContent = `${stats.pending ?? 0} pending review`;
    byId('kpi-revenue').textContent = `€${((stats.revenue_cents || 0) / 100).toLocaleString()}`;
    byId('storage-badge').textContent =
      stats.storageMode === 'supabase'
        ? 'Database: Connected to Supabase'
        : 'Database: Local JSON mode (add Supabase credentials to .env to sync)';

    renderBreakdowns();
    renderTable();
  }

  function renderBreakdowns() {
    const methodTotals = {};
    const serviceTotals = {};
    for (const b of allBookings) {
      const m = (b.payment_method || 'card').replace(/_/g, ' ');
      methodTotals[m] = (methodTotals[m] || 0) + (b.amount_cents || 0);
      const s = serviceLabels[b.service] || b.service;
      serviceTotals[s] = (serviceTotals[s] || 0) + (b.amount_cents || 0);
    }
    byId('breakdown-methods').innerHTML = Object.entries(methodTotals)
      .map(([k, v]) => `<div class="admin-bar-row"><span style="text-transform:capitalize;">${escapeHtml(k)}</span><strong>€${(v / 100).toLocaleString()}</strong></div>`)
      .join('') || '<p style="opacity:0.6;">No data yet.</p>';
    byId('breakdown-services').innerHTML = Object.entries(serviceTotals)
      .map(([k, v]) => `<div class="admin-bar-row"><span>${escapeHtml(k)}</span><strong>€${(v / 100).toLocaleString()}</strong></div>`)
      .join('') || '<p style="opacity:0.6;">No data yet.</p>';
  }

  function renderTable() {
    const q = byId('filter-search').value.trim().toLowerCase();
    const svc = byId('filter-service').value;
    const st = byId('filter-status').value;

    const filtered = allBookings.filter((b) => {
      if (activeTab === 'consulting' && b.service !== 'consulting') return false;
      if (svc && b.service !== svc) return false;
      if (st && b.status !== st) return false;
      if (q) {
        const hay = `${b.reference_code} ${b.contact_name} ${b.contact_email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:2.5rem;opacity:0.65;">No matching reservations found.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((b) => `
      <tr>
        <td style="font-family:monospace;">${escapeHtml(b.reference_code || '—')}</td>
        <td>
          <div>${escapeHtml(b.contact_name)}</div>
          <small style="opacity:0.65;">${escapeHtml(b.contact_email)}</small>
        </td>
        <td>${escapeHtml(serviceLabels[b.service] || b.service)}</td>
        <td>${escapeHtml(b.preferred_date)}</td>
        <td>€${((b.amount_cents || 0) / 100).toLocaleString()}</td>
        <td>
          <span class="badge badge-${escapeHtml(b.payment_status)}">${escapeHtml(b.payment_status)}</span>
          <small style="display:block;opacity:0.6;margin-top:0.2rem;text-transform:capitalize;">${escapeHtml((b.payment_method || '').replace(/_/g, ' '))}</small>
        </td>
        <td><span class="badge badge-${escapeHtml(b.status)}">${escapeHtml(b.status)}</span></td>
        <td style="white-space:nowrap;">
          ${b.status === 'pending' ? `<button type="button" class="admin-quick-btn" data-confirm="${escapeHtml(b.id)}">Confirm</button> ` : ''}
          <button type="button" class="text-link" data-open="${escapeHtml(b.id)}">Manage</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-open]').forEach((btn) => {
      btn.addEventListener('click', () => openModal(btn.dataset.open));
    });
    tbody.querySelectorAll('[data-confirm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await fetch(`/api/bookings/${encodeURIComponent(btn.dataset.confirm)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'confirmed' }),
        });
        await loadDashboard();
      });
    });
  }

  function openModal(id) {
    const b = allBookings.find((item) => item.id === id);
    if (!b) return;
    activeBookingId = id;
    byId('modal-ref').textContent = b.reference_code || id;
    byId('modal-title').textContent = b.contact_name;

    byId('modal-details').innerHTML = `
      <div><dt>Email</dt><dd>${escapeHtml(b.contact_email)}</dd></div>
      <div><dt>Phone</dt><dd>${escapeHtml(b.contact_phone || '—')}</dd></div>
      <div><dt>Service</dt><dd>${escapeHtml(serviceLabels[b.service] || b.service)}</dd></div>
      <div><dt>Preferred Date</dt><dd>${escapeHtml(b.preferred_date)}</dd></div>
      <div><dt>Guests</dt><dd>${escapeHtml(String(b.guests || 1))}</dd></div>
      <div><dt>Amount</dt><dd>€${((b.amount_cents || 0) / 100).toLocaleString()} (${escapeHtml((b.payment_method || '').replace(/_/g, ' '))})</dd></div>
    `;

    const details = b.details || {};
    const answers = details.answers || {};
    const answerLines = Object.entries(answers)
      .filter(([, v]) => v)
      .map(([k, v]) => `<div><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</div>`)
      .join('');
    const notesLine = details.notes ? `<div style="margin-top:0.5rem;"><strong>Client notes:</strong> ${escapeHtml(details.notes)}</div>` : '';
    byId('modal-answers').innerHTML = answerLines || notesLine ? `${answerLines}${notesLine}` : '<span style="opacity:0.6;">No additional questionnaire notes.</span>';

    byId('edit-status').value = b.status || 'pending';
    byId('edit-payment-status').value = b.payment_status || 'pending';
    byId('edit-notes').value = b.admin_notes || '';
    modal.hidden = false;
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      activeTab = tab.dataset.tab;
      paymentsBreakdown.hidden = activeTab !== 'payments';
      renderTable();
    });
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.hidden = true;
    const password = byId('admin-password').value;
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      byId('admin-password').value = '';
      await checkAuth();
    } else {
      loginError.hidden = false;
    }
  });

  byId('logout-btn').addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    await checkAuth();
  });

  byId('refresh-btn').addEventListener('click', loadDashboard);
  byId('filter-search').addEventListener('input', renderTable);
  byId('filter-service').addEventListener('change', renderTable);
  byId('filter-status').addEventListener('change', renderTable);
  byId('modal-close').addEventListener('click', () => { modal.hidden = true; });
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.hidden = true; });

  updateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeBookingId) return;
    const res = await fetch(`/api/bookings/${encodeURIComponent(activeBookingId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: byId('edit-status').value,
        payment_status: byId('edit-payment-status').value,
        admin_notes: byId('edit-notes').value,
      }),
    });
    if (res.ok) {
      modal.hidden = true;
      await loadDashboard();
    }
  });

  byId('export-csv').addEventListener('click', () => {
    const headers = ['Reference', 'Name', 'Email', 'Phone', 'Service', 'Preferred Date', 'Guests', 'Amount EUR', 'Payment Method', 'Payment Status', 'Status'];
    const rows = allBookings.map((b) => [
      b.reference_code,
      b.contact_name,
      b.contact_email,
      b.contact_phone || '',
      b.service,
      b.preferred_date,
      b.guests,
      ((b.amount_cents || 0) / 100).toFixed(2),
      b.payment_method,
      b.payment_status,
      b.status,
    ]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `anvoll-bookings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  checkAuth();
})();
