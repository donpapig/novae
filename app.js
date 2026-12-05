const form = document.getElementById('booking-form');
if (form) initializeBooking(form);

function initializeBooking(form) {
  const { t } = window.AnvollLocale;
  const byId = (id) => document.getElementById(id);
  const steps = [...form.querySelectorAll('[data-step]')];
  const indicators = [...document.querySelectorAll('.booking-steps li')];
  const service = byId('service');
  const guests = byId('guests');
  const questions = [...form.querySelectorAll('.service-questions')];
  const days = byId('calendar-days');
  const dateError = byId('date-error');
  const complete = byId('booking-complete');
  const config = window.anvollSupabase || {};
  const configured = true;
  const servicePrices = {
    fitness: 180,
    wellness: 220,
    hiking: 250,
    retreat: 1200,
    consulting: 350,
  };
  let submission = null;
  let sending = false;
  byId('setup-notice').hidden = true;
  const services = {
    fitness: { title: 'Private fitness', image: 'fitness' },
    wellness: { title: 'Wellness and recovery', image: 'wellness' },
    hiking: { title: 'Hiking and outdoor activities', image: 'experiences' },
    retreat: { title: 'Camps and retreats', image: 'experiences' },
    consulting: { title: 'Business consultation', image: 'consulting' },
  };
  const requestedService = new URLSearchParams(location.search).get('service');
  const preferredService = requestedService === 'experience' ? 'retreat' : requestedService;
  const dateLabel = (date) => new Intl.DateTimeFormat(window.AnvollLocale.locale, { dateStyle: 'full', timeZone: 'UTC' }).format(date);
  const monthLabel = (date) => new Intl.DateTimeFormat(window.AnvollLocale.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  const todayParts = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    timeZone: 'Africa/Casablanca',
  }).formatToParts();
  const datePart = (type) => Number(todayParts.find((part) => part.type === type).value);
  const today = new Date(Date.UTC(datePart('year'), datePart('month') - 1, datePart('day')));
  const firstMonth = today.getUTCFullYear() * 12 + today.getUTCMonth();
  let month = firstMonth;
  let chosenDate = null;
  let step = 0;

  function updateSummary() {
    const consulting = service.value === 'consulting';
    const spec = services[service.value] ?? { title: 'Your time in Marrakech', image: 'experiences' };
    const selectedTitle = service.value ? service.selectedOptions[0].textContent : t('Select a service');
    byId('booking-title').innerHTML = t(consulting ? 'Discuss a <em>project.</em>' : 'Plan your <em>experience.</em>');
    byId('booking-intro').textContent = t(consulting
      ? 'Tell us about your business, then choose a preferred date to talk.'
      : 'Tell us what you need, then choose a preferred date.');
    byId('guest-field').hidden = !service.value || consulting;
    byId('summary-guest-row').hidden = !service.value || consulting;
    byId('service-title').textContent = t(spec.title);
    byId('service-image').src = consulting
      ? 'assets/anvoll-consulting-editorial.jpg'
      : 'assets/anvoll-' + spec.image + '.webp';
    byId('summary-service').textContent = selectedTitle;
    byId('summary-date').textContent = chosenDate ? dateLabel(chosenDate) : t('Choose a date');
    byId('summary-guests').textContent = guests.value
      ? guests.value + t(Number(guests.value) === 1 ? ' guest' : ' guests')
      : t('Choose guests');
  }

  function renderCalendar() {
    const year = Math.floor(month / 12);
    const monthIndex = month % 12;
    const monthStart = new Date(Date.UTC(year, monthIndex, 1));
    const dayCount = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    byId('calendar-month').textContent = monthLabel(monthStart);
    form.querySelector('[data-month="-1"]').disabled = month <= firstMonth;
    form.querySelector('[data-month="1"]').disabled = month >= firstMonth + 12;
    days.replaceChildren();

    const offset = (monthStart.getUTCDay() + 6) % 7;
    for (let i = 0; i < offset; i++) {
      const empty = document.createElement('span');
      empty.setAttribute('aria-hidden', 'true');
      days.append(empty);
    }

    for (let day = 1; day <= dayCount; day++) {
      const date = new Date(Date.UTC(year, monthIndex, day));
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = day;
      button.disabled = date < today;
      button.setAttribute('aria-label', dateLabel(date));
      button.setAttribute('aria-pressed', String(chosenDate?.getTime() === date.getTime()));
      button.addEventListener('click', () => {
        days.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        chosenDate = date;
        button.setAttribute('aria-pressed', 'true');
        dateError.hidden = true;
        updateSummary();
      });
      days.append(button);
    }
  }

  function updateQuestions() {
    for (const group of questions) {
      const active = service.value === group.dataset.service;
      group.hidden = !active;
      group.disabled = !active;
    }
    guests.disabled = step !== 0 || !service.value || service.value === 'consulting';
    byId('guest-field').hidden = !service.value || service.value === 'consulting';
  }

  function showStep(index, focus = true) {
    step = index;
    steps.forEach((panel, i) => {
      panel.hidden = i !== index;
      panel.querySelectorAll('input, select, textarea').forEach((field) => {
        field.disabled = panel.hidden;
      });
    });
    indicators.forEach((indicator, i) => {
      if (i === index) indicator.setAttribute('aria-current', 'step');
      else indicator.removeAttribute('aria-current');
    });
    updateQuestions();
    if (focus) steps[index].querySelector('h2').focus();
  }

  function showReview() {
    const values = [
      [t('Service'), byId('summary-service').textContent],
      [t('Date'), byId('summary-date').textContent],
      [t('Name'), byId('name').value.trim()],
      [t('Email'), byId('email').value.trim()],
    ];
    if (service.value !== 'consulting') values.splice(2, 0, [t('Group size'), guests.value]);
    const questionnaire = questions.find((group) => group.dataset.service === service.value);
    for (const label of questionnaire.querySelectorAll('label')) {
      const field = byId(label.htmlFor);
      const title = [...label.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim();
      const value = field.type === 'date' && field.value
        ? dateLabel(new Date(field.value + 'T00:00:00Z'))
        : field.tagName === 'SELECT' && field.value ? field.selectedOptions[0].textContent : field.value.trim();
      values.push([title, value]);
    }
    values.push([t('Additional notes'), byId('notes').value.trim()]);

    const summary = byId('review-summary');
    summary.replaceChildren();
    for (const [label, value] of values.filter(([, value]) => value)) {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      row.append(term, detail);
      summary.append(row);
    }
  }

  function reset(focus = false) {
    form.reset();
    for (const field of form.querySelectorAll('input,select,textarea')) field.setCustomValidity('');
    if (Object.hasOwn(services, preferredService)) service.value = preferredService;
    form.hidden = false;
    complete.hidden = true;
    chosenDate = null;
    month = firstMonth;
    dateError.hidden = true;
    updateSummary();
    renderCalendar();
    showStep(0, focus);
    byId('save-error').hidden = true;
  }

  service.addEventListener('change', () => {
    updateQuestions();
    updateSummary();
  });
  guests.addEventListener('input', updateSummary);
  form.querySelectorAll('[data-guests]').forEach((button) => {
    button.addEventListener('click', () => {
      const current = guests.valueAsNumber || 1;
      guests.setCustomValidity('');
      guests.value = Math.max(+guests.min, Math.round(current) + Number(button.dataset.guests));
      updateSummary();
    });
  });
  form.querySelectorAll('[data-month]').forEach((button) => {
    button.addEventListener('click', () => {
      month += Number(button.dataset.month);
      renderCalendar();
      if (button.disabled) days.querySelector('button:not(:disabled)')?.focus();
    });
  });
  form.querySelectorAll('[data-back]').forEach((button) => {
    button.addEventListener('click', () => showStep(step - 1));
  });
  byId('restart').addEventListener('click', () => {
    submission = null;
    reset(true);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    if (step === 1 && !chosenDate) {
      dateError.hidden = false;
      days.querySelector('button:not(:disabled)')?.focus();
      return;
    }
    if (step === 2) {
      showReview();
      const base = servicePrices[service.value] || 0;
      const count = (service.value === 'consulting' || service.value === 'retreat') ? 1 : Number(guests.value || 1);
      const total = base * count;
      const totalEl = byId('payment-total');
      if (totalEl) totalEl.textContent = total ? `€${total.toLocaleString()}` : '—';
    }
    if (step < steps.length - 1) {
      showStep(step + 1);
      return;
    }
    if (!configured) return;
    const group = questions.find(item => item.dataset.service === service.value);
    const paymentMethod = form.querySelector('input[name="payment_method"]:checked')?.value || 'card';
    const payload = {
      service: service.value,
      preferred_date: chosenDate.toISOString().slice(0, 10),
      guests: service.value === 'consulting' ? 1 : Number(guests.value || 1),
      contact_name: byId('name').value.trim(),
      contact_email: byId('email').value.trim(),
      contact_phone: byId('phone')?.value.trim() || '',
      payment_method: paymentMethod,
      details: {
        notes: byId('notes').value.trim(),
        language: document.documentElement.lang,
        answers: Object.fromEntries([...group.querySelectorAll('input,select,textarea')].map(field => [field.id, field.value.trim()])),
      },
    };
    const fingerprint = JSON.stringify(payload);
    if (submission?.fingerprint !== fingerprint) submission = { fingerprint, id: crypto.randomUUID() };
    sending = true;
    const controls = steps[step].querySelectorAll('button');
    controls.forEach(button => button.disabled = true);
    form.setAttribute('aria-busy', 'true');
    byId('save-error').hidden = true;
    let createdBooking = null;
    try {
      const response = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error('Submission failed');
      const data = await response.json();
      createdBooking = data.booking || null;
    } catch {
      byId('save-error').hidden = false;
      return;
    } finally {
      sending = false;
      form.removeAttribute('aria-busy');
      controls.forEach(button => button.disabled = false);
    }
    form.hidden = true;
    complete.hidden = false;
    if (createdBooking) {
      const refEl = byId('complete-reference');
      const msgEl = byId('complete-message');
      if (refEl) {
        refEl.textContent = `Reference: ${createdBooking.reference_code} · Payment: ${createdBooking.payment_status.toUpperCase()} (€${((createdBooking.amount_cents || 0) / 100).toLocaleString()})`;
      }
      if (msgEl && createdBooking.payment_status === 'paid') {
        msgEl.textContent = 'Your payment is confirmed and your reservation is booked. Anvoll will send your confirmation details by email.';
      }
    }
    complete.querySelector('h2').focus();
  });
  function localizeValidation(field) {
    if (typeof field.setCustomValidity !== 'function') return;
    field.setCustomValidity('');
    const validity = field.validity;
    if (validity.valueMissing) field.setCustomValidity(t('Please complete this field.'));
    else if (validity.typeMismatch && field.type === 'email') field.setCustomValidity(t('Enter a valid email address.'));
    else if (validity.rangeOverflow || validity.rangeUnderflow || validity.stepMismatch || validity.badInput) {
      field.setCustomValidity(t(field.id === 'guests' ? 'Enter a whole number of at least one.' : 'Check this value.'));
    }
  }

  form.addEventListener('invalid', event => localizeValidation(event.target), true);
  form.addEventListener('input', event => {
    if (typeof event.target.setCustomValidity === 'function') event.target.setCustomValidity('');
  });
  form.addEventListener('change', event => {
    if (typeof event.target.setCustomValidity === 'function') event.target.setCustomValidity('');
  });
  document.addEventListener('anvoll-language', () => {
    for (const field of form.querySelectorAll('input,select,textarea')) field.setCustomValidity('');
    updateSummary();
    renderCalendar();
    if (step === 3) showReview();
  });
  reset();
  if (!configured) steps.at(-1).querySelector('button[type="submit"]').disabled = true;
}
