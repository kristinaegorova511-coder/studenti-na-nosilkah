'use strict';

const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  patients: '<circle cx="9" cy="7" r="4"/><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M19 8v6m-3-3h6"/>',
  doctors: '<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/><path d="m18 11 3 3-3 3"/>',
  appointments: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="m8 15 2 2 5-5"/>',
  wards: '<path d="M3 21V4h18v17M3 10h18M7 21v-6h10v6"/><path d="M7 7h3m4 0h3"/>',
  reports: '<path d="M3 3v18h18M8 16v-4m5 4V7m5 9v-6"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H2m10-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>'
};


const app = document.querySelector('#app');
const empty = { user: null, doctors: [], patients: [], appointments: [], requests: [], wards: [] };
let state = empty;
let page = 'landing';
let notice = '';
let search = '';
let day = iso(new Date());

function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function icon(name) { return `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`; }
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
const code = (prefix, id) => `${prefix}-${String(id).padStart(5, '0')}`;
const P = id => code('P', id), A = id => code('A', id), Z = id => code('Z', id);
const role = () => state.user.role;
const office = () => ['admin', 'registry'].includes(role());
const $ = selector => app.querySelector(selector);
const on = (selector, event, handler) => app.querySelectorAll(selector).forEach(el => el.addEventListener(event, e => handler(el, e)));

async function api(path, body) {
  const response = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Помилка сервера.');
  return result;
}
async function refresh() { state = await api('/api/state'); }
async function act(path, body, message, next) {
  try {
    const result = await api(path, body);
    await refresh();
    notice = result.message || message;
    if (next) page = next;
    render();
    notice = '';
  } catch (error) { alert(error.message); }
}

function badge(status) {
  const cls = /Заплановано/.test(status) ? 'amber' : /Завершено|Виписано|Вільні місця|Оброблено/.test(status) ? 'green' : /Заповнено|Скасовано|Відхилено/.test(status) ? 'red' : 'blue';
  return `<span class="badge ${cls}"><span></span>${esc(status)}</span>`;
}
const heading = (title, subtitle, action = '') => `<section class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${action}</section>`;
const addButton = (label, type) => `<button class="button primary" type="button" data-add="${type}">${icon('plus')} ${label}</button>`;
const small = (label, attr, cls = 'secondary') => `<button class="button ${cls} small" type="button" ${attr}>${label}</button>`;
const table = (headers, rows) => `<div class="panel"><div class="table-scroll"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty">Записів не знайдено.</td></tr>`}</tbody></table></div></div>`;
const searchBox = placeholder => `<div class="filters"><div class="search-input">${icon('search')}<input data-search placeholder="${placeholder}" value="${esc(search)}"></div></div>`;
const matches = (...values) => values.join(' ').toLowerCase().includes(search.trim().toLowerCase());
const field = (label, name, type = 'text', value = '') => `<label class="field">${label}<input name="${name}" type="${type}" value="${esc(value)}" required></label>`;
const select = (label, name, options, value, required = true) => `<label class="field">${label}<select name="${name}" ${required ? 'required' : ''}>${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

/* ---------- публічні сторінки ---------- */
function landingView() {
  app.innerHTML = `
    <header class="public-header"><div class="public-container public-nav">
      <a class="brand" href="#"><span class="brand-icon">${icon('heart')}</span><span><strong>МедКабінет</strong><small>Багатопрофільна лікарня</small></span></a>
      <nav><a href="#about">Про лікарню</a><a href="#doctors">Лікарі</a><a href="#services">Послуги</a><button class="button secondary" type="button" data-public="login">Увійти в кабінет</button></nav>
    </div></header>
    ${notice ? `<div class="public-notice">${esc(notice)}</div>` : ''}
    <main>
      <section class="public-hero"><div class="public-container hero-grid">
        <div class="hero-copy"><span class="hero-kicker">Сучасна медицина поруч</span><h1>Медична допомога,<br><span>якої ви заслуговуєте</span></h1><p>МедКабінет — сучасна багатопрофільна лікарня з досвідченими фахівцями, сучасним обладнанням і турботою про кожного пацієнта.</p>
          <div class="hero-actions"><button class="button primary" type="button" data-public="register">Записатися на прийом</button><a class="button hero-secondary" href="#doctors">Обрати лікаря</a></div>
          <div class="hero-trust"><span><strong>24/7</strong> невідкладна допомога</span><span><strong>18+</strong> медичних спеціальностей</span><span><strong>12 років</strong> турботи про здоров’я</span></div>
        </div>
        <div class="hero-photo" role="img" aria-label="Сучасна медична клініка"><div class="hero-photo-card">${icon('heart')}<strong>Турбота про здоров’я</strong><span>Індивідуальний підхід до кожного пацієнта</span></div></div>
      </div></section>
      <section class="public-section" id="about"><div class="public-container"><div class="section-heading"><span>ПРО НАШУ ЛІКАРНЮ</span><h2>Медицина з людяним ставленням</h2><p>Ми поєднуємо професіоналізм, сучасні технології та уважне ставлення до пацієнта.</p></div>
        <div class="public-feature-grid">
          <article><span class="public-feature-icon">${icon('heart')}</span><h3>Досвідчені лікарі</h3><p>Команда фахівців із великим практичним досвідом та постійним професійним розвитком.</p></article>
          <article><span class="public-feature-icon">${icon('appointments')}</span><h3>Зручний запис</h3><p>Швидко оберіть лікаря, запишіть прийом і отримуйте актуальний розклад онлайн.</p></article>
          <article><span class="public-feature-icon">${icon('wards')}</span><h3>Сучасне обладнання</h3><p>Точна діагностика та якісне лікування завдяки сучасним медичним технологіям.</p></article>
        </div>
      </div></section>
      <section class="public-section public-section-muted" id="doctors"><div class="public-container"><div class="section-heading"><span>НАША КОМАНДА</span><h2>Лікарі, яким можна довіряти</h2><p>Професійна допомога у різних напрямках медицини.</p></div><div class="doctor-grid">
        ${state.doctors.map((d, i) => `<article class="doctor-card"><div class="doctor-avatar doctor-avatar-${i + 1}">${esc(d.name.replace('Др. ', '').split(' ').map(x => x[0]).join('').slice(0, 2))}</div><h3>${esc(d.name)}</h3><p>${esc(d.specialty)}</p><span>${esc(d.office)} · прийом за записом</span><button class="text-link" type="button" data-public="register" data-doctor="${esc(d.name)}">Записатися</button></article>`).join('')}
      </div></div></section>
      <section class="public-section" id="services"><div class="public-container"><div class="section-heading"><span>НАШІ ПОСЛУГИ</span><h2>Комплексна турбота про здоров’я</h2></div><div class="service-list"><div><strong>Терапія</strong><span>Первинна консультація та профілактика</span></div><div><strong>Кардіологія</strong><span>Діагностика та лікування серцево-судинних захворювань</span></div><div><strong>Неврологія</strong><span>Допомога при захворюваннях нервової системи</span></div><div><strong>Лабораторна діагностика</strong><span>Аналізи та сучасні методи обстеження</span></div></div></div></section>
      <section class="public-cta"><div class="public-container"><div><span>ПОТУРБУЙТЕСЯ ПРО СВОЄ ЗДОРОВ’Я</span><h2>Запишіться на прийом прямо зараз</h2><p>Увійдіть у кабінет пацієнта та надішліть заявку. Картку пацієнта створює реєстратура.</p></div><button class="button primary" type="button" data-public="register">Записатися на прийом</button></div></section>
    </main><footer class="public-footer"><div class="public-container"><span>© 2026 МедКабінет</span><span>м. Київ · вул. Медична, 12 · (044) 555-01-20</span></div></footer>`;

  on('[data-public]', 'click', el => {
    page = el.dataset.public === 'register' ? 'login' : el.dataset.public;
    if (el.dataset.public === 'register') notice = 'Заявку подає зареєстрований пацієнт. Якщо у вас немає логіна, зверніться до реєстратури.';
    render();
  });
}
function loginView() {
  app.innerHTML = `<main class="login-page"><section class="panel login-card">
    <a class="brand" href="#"><span class="brand-icon">${icon('heart')}</span><span><strong>МедКабінет</strong><small>Панель управління лікарнею</small></span></a>
    <h1>Вхід до кабінету</h1><p>Пацієнти отримують логін і пароль у реєстратурі.</p>
    <form id="login-form" class="login-form">${notice ? `<div class="form-error" role="alert">${esc(notice)}</div>` : ''}
      <label class="field">Логін<input name="login" autocomplete="username" required autofocus></label>
      <label class="field">Пароль<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="button primary" type="submit">Увійти до кабінету</button></form>
    <a class="text-link" href="#" data-home>На головну сторінку</a>
    <div class="demo-label">Демо: admin / admin123 · registry / registry123 · doctor / doctor123 · patient / patient123</div>
  </section></main>`;
  on('[data-home]', 'click', (el, e) => { e.preventDefault(); page = 'landing'; notice = ''; render(); });
  on('#login-form', 'submit', async (form, e) => {
    e.preventDefault();
    try {
      await api('/api/login', Object.fromEntries(new FormData(form)));
      await refresh();
      page = 'dashboard'; notice = '';
    } catch (error) { notice = error.message; }
    render();
  });
}

/* ---------- таблиця вільного часу ---------- */
async function drawSchedule(box, date, doctorId, pick, selected) {
  if (!box) return;
  let list;
  try { list = await api(`/api/schedule?date=${encodeURIComponent(date)}`); }
  catch (error) { box.innerHTML = `<p class="empty">${esc(error.message)}</p>`; return; }
  if (doctorId) list = list.filter(d => d.id === Number(doctorId));
  const times = [...new Set(list.flatMap(d => Object.keys(d.cells)))].sort();
  const now = new Date(), current = `${iso(now)} ${now.toTimeString().slice(0, 5)}`;
  const cell = (d, t) => {
    const c = d.cells[t];
    if (!c) return '<span class="slot-off">—</span>';
    if (c.busy) return `<span class="slot busy">${c.patient ? `${esc(c.patient)}<small>${A(c.id)}</small>` : 'Зайнято'}</span>`;
    if (`${date} ${t}` < current) return '<span class="slot-off">минув</span>';
    return pick ? `<button type="button" class="slot free ${selected === `${d.id} ${t}` ? 'chosen' : ''}" data-doc="${d.id}" data-time="${t}">Вільно</button>` : '<span class="slot free">Вільно</span>';
  };
  box.innerHTML = times.length ? table(['Час', ...list.map(d => esc(d.name))], times.map(t => [t, ...list.map(d => cell(d, t))])) : '<p class="empty">Цього дня немає прийомних годин.</p>';
  box.querySelectorAll('[data-doc]').forEach(button => button.addEventListener('click', () => {
    box.querySelectorAll('.chosen').forEach(x => x.classList.remove('chosen'));
    button.classList.add('chosen');
    pick(Number(button.dataset.doc), button.dataset.time);
  }));
}

/* ---------- форми ---------- */
function formPage(title, subtitle, fields, extra, submit) {
  $('#main').innerHTML = heading(title, subtitle) + `<form class="panel form-panel" id="record-form"><div class="form-grid">${fields}</div>${extra}<div class="form-actions"><button class="button primary" type="submit">${submit}</button><button class="button secondary" type="button" id="cancel-form">Назад</button></div></form>`;
  on('#cancel-form', 'click', render);
  return $('#record-form');
}

function appointmentForm({ appt, request, doctorId, time } = {}) {
  const source = appt || request || {};
  const patient = state.patients.find(p => p.id === source.patient_id);
  const label = p => `${P(p.id)} · ${p.name}`;
  const form = formPage(appt ? `Прийом ${A(appt.id)}` : 'Новий прийом',
    request ? `Заявка ${Z(request.id)}${request.note ? `: ${esc(request.note)}` : ''}` : 'Оберіть пацієнта, лікаря та вільний час у таблиці.',
    `<label class="field">Пацієнт (ПІБ або номер)<input name="patient" list="patient-list" value="${patient ? esc(label(patient)) : ''}" ${request ? 'readonly' : ''} required autocomplete="off"><datalist id="patient-list">${state.patients.map(p => `<option value="${esc(label(p))}">`).join('')}</datalist></label>` +
    select('Лікар', 'doctor_id', state.doctors.map(d => [d.id, `${d.name} · ${d.specialty}`]), doctorId || source.doctor_id) +
    field('Дата', 'date', 'date', source.date || day) +
    `<label class="field">Час (з таблиці)<input name="time" value="${esc(time || source.time || '')}" readonly placeholder="Натисніть «Вільно»"></label>` +
    (appt ? select('Статус', 'status', ['Заплановано', 'Підтверджено', 'Завершено', 'Скасовано'].map(x => [x, x]), appt.status) : ''),
    '<div data-slots class="slots-box"></div>', 'Зберегти');
  const el = form.elements;
  const load = () => drawSchedule(form.querySelector('[data-slots]'), el.date.value, el.doctor_id.value, (d, t) => { el.time.value = t; }, `${el.doctor_id.value} ${el.time.value}`);
  [el.date, el.doctor_id].forEach(input => input.addEventListener('change', () => { el.time.value = ''; load(); }));
  load();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const typed = el.patient.value.trim().toLowerCase();
    const found = state.patients.filter(p => [label(p), P(p.id), p.name].some(v => v.toLowerCase() === typed));
    if (found.length !== 1) return alert('Оберіть пацієнта зі списку (за номером або ПІБ).');
    if (!el.time.value) return alert('Оберіть вільний час у таблиці.');
    act('/api/appointments', { ...Object.fromEntries(new FormData(form)), patient_id: found[0].id, id: appt?.id, request_id: request?.id }, 'Прийом збережено.', 'appointments');
  });
}

function requestForm(doctorId = '') {
  const form = formPage('Заявка на прийом', 'Реєстратор призначить лікаря та час. Лікаря й бажаний час можна не вказувати.',
    select('Лікар (необов’язково)', 'doctor_id', [['', 'Не вказувати'], ...state.doctors.map(d => [d.id, `${d.name} · ${d.specialty}`])], doctorId, false) +
    `<label class="field">Бажана дата<input name="date" type="date" min="${iso(new Date())}"></label><label class="field">Бажаний час<input name="time" type="time"></label><label class="field">Скарги або побажання<textarea name="note" rows="3"></textarea></label>`,
    '<div data-slots class="slots-box"></div>', 'Надіслати заявку');
  const el = form.elements;
  const load = () => {
    const box = form.querySelector('[data-slots]');
    if (!el.date.value) { box.innerHTML = '<p class="empty">Вкажіть дату, щоб побачити вільний час.</p>'; return; }
    drawSchedule(box, el.date.value, el.doctor_id.value, (d, t) => { el.doctor_id.value = d; el.time.value = t; });
  };
  [el.date, el.doctor_id].forEach(input => input.addEventListener('change', () => { el.time.value = ''; load(); }));
  load();
  form.addEventListener('submit', e => { e.preventDefault(); act('/api/requests', Object.fromEntries(new FormData(form)), 'Заявку надіслано реєстратору.', 'dashboard'); });
}

function recordForm(type) {
  if (type === 'appointments') return appointmentForm();
  const [title, fields] = {
    patients: ['Новий пацієнт', field('ПІБ пацієнта', 'name') + field('Вік', 'age', 'number') + field('Телефон', 'phone', 'tel') + field('Діагноз', 'diagnosis') + select('Статус', 'status', ['На лікуванні', 'Амбулаторно', 'Виписано'].map(x => [x, x]))],
    doctors: ['Новий лікар', field('ПІБ лікаря', 'name') + field('Спеціальність', 'specialty') + field('Кабінет', 'office') + field('Робочі дні (1 = пн … 7 = нд)', 'work_days', 'text', '1,2,3,4,5') + field('Початок дня', 'work_start', 'time', '09:00') + field('Кінець дня', 'work_end', 'time', '17:00')],
    wards: ['Нова палата', field('Назва палати', 'name') + field('Місткість', 'capacity', 'number') + field('Зайнято', 'occupied', 'number')]
  }[type];
  const form = formPage(title, 'Заповніть обов’язкові поля.', fields, '', 'Зберегти');
  form.addEventListener('submit', e => { e.preventDefault(); act(`/api/${type}`, Object.fromEntries(new FormData(form)), 'Запис збережено.', type); });
}

/* ---------- сторінки кабінету ---------- */
function requestsBlock() {
  const list = office() ? state.requests.filter(r => r.status === 'Нова') : state.requests;
  const rows = list.map(r => [Z(r.id), ...(office() ? [`${esc(r.patient)}<br><small>${P(r.patient_id)}</small>`] : []), esc(r.doctor || 'Не вказано'), esc(`${r.date || '—'} ${r.time || ''}`), esc(r.note || '—'),
    office() ? small('Призначити', `data-assign="${r.id}"`, 'primary') + ' ' + small('Відхилити', `data-reject="${r.id}"`) : badge(r.status)]);
  return `<h2 class="block-title">${office() ? `Нові заявки (${list.length})` : 'Мої заявки'}</h2>` + table(['Заявка', ...(office() ? ['Пацієнт'] : []), 'Лікар', 'Побажаний час', 'Примітка', office() ? 'Дії' : 'Статус'], rows);
}

function appointmentRows(list) {
  const patientView = role() === 'patient';
  return table(['Номер', ...(patientView ? [] : ['Пацієнт']), 'Лікар', 'Дата', 'Час', 'Статус', ...(office() ? ['Дії'] : [])],
    list.map(a => [`<strong>${A(a.id)}</strong>`, ...(patientView ? [] : [`<span class="cell-main">${esc(a.patient)}</span><br><small>${P(a.patient_id)}</small>`]), esc(a.doctor), esc(a.date), esc(a.time), badge(a.status),
      ...(office() ? [small('Змінити', `data-edit="${a.id}"`) + (a.status === 'Скасовано' || a.status === 'Завершено' ? '' : ' ' + small('Відмінити', `data-cancel="${a.id}"`, 'danger-outline'))] : [])]));
}

const views = {
  dashboard() {
    const today = iso(new Date());
    if (role() === 'patient') {
      return heading('Мій кабінет пацієнта', `${esc(state.user.name)} · ваш номер ${P(state.user.patient_id)}`, addButton('Подати заявку', 'request')) +
        requestsBlock() + '<h2 class="block-title">Заплановані прийоми</h2>' + appointmentRows(state.appointments.filter(a => ['Заплановано', 'Підтверджено'].includes(a.status) && a.date >= today));
    }
    const free = state.wards.reduce((s, w) => s + w.capacity - w.occupied, 0);
    const cards = [['Пацієнти', state.patients.length, 'blue', 'patients'], ['Лікарі', state.doctors.length, 'green', 'doctors'], ['Сьогоднішні прийоми', state.appointments.filter(a => a.date === today && a.status !== 'Скасовано').length, 'violet', 'appointments'], ['Вільні місця', free, 'amber', 'wards']];
    const line = [-4, -3, -2, -1, 0].map(n => { const d = new Date(); d.setDate(d.getDate() + n); return [d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }), state.appointments.filter(a => a.date === iso(d) && a.status !== 'Скасовано').length]; });
    const inCare = state.patients.filter(p => p.status === 'На лікуванні').length;
    return heading('Огляд лікарні', 'Поточний стан установи.', addButton('Новий прийом', 'appointments')) +
      `<div class="overview-stats">${cards.map(([label, value, color, target]) => `<a class="panel overview-stat" href="#${target}" data-page="${target}"><span class="overview-icon ${color}">${icon(target)}</span><span><strong>${value}</strong><span class="overview-stat-label">${label}</span><small>Поточні дані системи</small></span></a>`).join('')}</div>
      <section class="analytics-grid"><div class="panel chart-panel"><div class="panel-heading"><div><h2>Навантаження прийомів</h2><p>За останні 5 днів</p></div></div><div class="line-chart"><canvas data-line='${esc(JSON.stringify(line))}'></canvas></div></div>
      <div class="panel status-panel"><div class="panel-heading"><div><h2>Стан пацієнтів</h2><p>На лікуванні: ${inCare}</p></div></div><div class="donut-zone"><canvas data-donut="[${inCare},${state.patients.length - inCare}]"></canvas><div class="donut-total"><strong>${state.patients.length}</strong><span>пацієнтів</span></div></div></div></section>
      <h2 class="block-title">Заплановані прийоми</h2>` + appointmentRows(state.appointments.filter(a => ['Заплановано', 'Підтверджено'].includes(a.status) && a.date >= today).slice(0, 5));
  },
  appointments() {
    const list = state.appointments.filter(a => matches(A(a.id), P(a.patient_id), a.patient, a.doctor, a.date, a.status));
    const patientView = role() === 'patient';
    return heading(patientView ? 'Мої прийоми' : 'Прийоми', 'Вільний час лікарів і список прийомів.', patientView ? addButton('Подати заявку', 'request') : addButton('Новий прийом', 'appointments')) +
      (office() ? requestsBlock() : '') +
      `<div class="block-title"><h2>Розклад лікарів</h2><input type="date" id="day" value="${day}" aria-label="Дата розкладу"></div><div data-schedule class="slots-box"></div>
      <h2 class="block-title">Список прийомів</h2><div class="panel">${searchBox('Номер прийому (A-00001), пацієнта (P-00001) або ім’я')}</div><div data-list>${appointmentRows(list)}</div>`;
  },
  patients() {
    const list = state.patients.filter(p => matches(P(p.id), p.name, p.phone, p.diagnosis, p.status));
    return heading('Пацієнти', 'База пацієнтів.', office() ? addButton('Новий пацієнт', 'patients') : '') + `<div class="panel">${searchBox('Номер або ім’я пацієнта')}</div><div data-list>` +
      table(['Номер', 'ПІБ', 'Вік', 'Телефон', 'Діагноз', 'Статус', ...(office() ? [''] : [])], list.map(p => [`<strong>${P(p.id)}</strong>`, esc(p.name), esc(p.age), esc(p.phone), esc(p.diagnosis), badge(p.status), ...(office() ? [small('Видалити', `data-delete="patients" data-id="${p.id}"`)] : [])])) + '</div>';
  },
  doctors() {
    const admin = role() === 'admin';
    return heading('Лікарі', 'Спеціальності та робочі години.', admin ? addButton('Додати лікаря', 'doctors') : '') +
      table(['Лікар', 'Спеціальність', 'Кабінет', 'Робочі дні', 'Години', ...(admin ? [''] : [])], state.doctors.map(d => [esc(d.name), esc(d.specialty), esc(d.office), d.work_days.split(',').map(n => ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'][n - 1]).join(', '), `${esc(d.work_start)}–${esc(d.work_end)}`, ...(admin ? [small('Видалити', `data-delete="doctors" data-id="${d.id}"`)] : [])]));
  },
  wards() {
    const admin = role() === 'admin';
    return heading('Палати', 'Ємність і зайнятість.', admin ? addButton('Додати палату', 'wards') : '') +
      table(['Палата', 'Зайнято', 'Вільно', 'Статус', ...(admin ? [''] : [])], state.wards.map(w => [esc(w.name), `${w.occupied} / ${w.capacity}`, w.capacity - w.occupied, badge(w.occupied < w.capacity ? 'Вільні місця' : 'Заповнено'), ...(admin ? [small('Видалити', `data-delete="wards" data-id="${w.id}"`)] : [])]));
  },
  reports() {
    return heading('Звіти', 'Ключові показники.', '<button class="button secondary" type="button" id="export-csv">Експорт CSV</button>') + table(['Показник', 'Значення'], reportRows());
  }
};
const reportRows = () => [['Пацієнти', state.patients.length], ['Лікарі', state.doctors.length], ['Прийоми', state.appointments.length], ['Вільні місця', state.wards.reduce((s, w) => s + w.capacity - w.occupied, 0)]];

function exportCsv() {
  const url = URL.createObjectURL(new Blob(['\ufeff' + [['Показник', 'Значення'], ...reportRows()].map(r => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'medcabinet-report.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

function bindRows() {
  const byId = (list, id) => list.find(x => x.id === Number(id));
  on('[data-edit]', 'click', el => appointmentForm({ appt: byId(state.appointments, el.dataset.edit) }));
  on('[data-assign]', 'click', el => appointmentForm({ request: byId(state.requests, el.dataset.assign) }));
  on('[data-reject]', 'click', el => confirm('Відхилити заявку?') && act('/api/requests/reject', { id: el.dataset.reject }, 'Заявку відхилено.'));
  on('[data-cancel]', 'click', el => confirm('Відмінити прийом?') && act('/api/appointments/cancel', { id: el.dataset.cancel }, 'Прийом відмінено.'));
  on('[data-delete]', 'click', el => confirm('Видалити цей запис?') && act('/api/delete', { type: el.dataset.delete, id: el.dataset.id }, 'Запис видалено.'));
}

function renderContent() {
  $('#main').innerHTML = (notice ? `<div class="notice"><span>${esc(notice)}</span></div>` : '') + views[page]();
  bindRows();
  on('[data-add]', 'click', el => el.dataset.add === 'request' ? requestForm() : recordForm(el.dataset.add));
  on('#main [data-page]', 'click', (el, e) => { e.preventDefault(); go(el.dataset.page); });
  on('#export-csv', 'click', exportCsv);
  on('[data-search]', 'input', el => {
    search = el.value;
    // оновлюємо лише список, щоб не втрачати фокус у полі пошуку
    const temp = document.createElement('div');
    temp.innerHTML = views[page]();
    $('[data-list]').innerHTML = temp.querySelector('[data-list]').innerHTML;
    bindRows();
  });
  const load = () => drawSchedule($('[data-schedule]'), day, '', role() === 'patient' ? null : (doctorId, time) => appointmentForm({ doctorId, time }));
  on('#day', 'change', el => { day = el.value; load(); });
  load();
  if (page === 'dashboard' && role() !== 'patient') drawCharts();
}

function go(next) { page = next; search = ''; render(); }

function render() {
  if (!state.user) { if (page === 'landing') landingView(); else loginView(); return; }
  const nav = role() === 'patient'
    ? [['dashboard', 'Мій кабінет'], ['appointments', 'Мої прийоми']]
    : [['dashboard', 'Огляд'], ['patients', 'Пацієнти'], ['doctors', 'Лікарі'], ['appointments', 'Прийоми'], ['wards', 'Палати'], ['reports', 'Звіти']];
  if (!nav.some(n => n[0] === page)) page = 'dashboard';
  const roleName = { admin: 'Адміністратор', registry: 'Реєстратор', doctor: 'Лікар', patient: 'Пацієнт' }[role()];
  app.innerHTML = `<div class="nav-overlay" aria-hidden="true" hidden></div>
    <aside class="sidebar" id="sidebar"><button class="icon-button sidebar-close" type="button" aria-label="Закрити меню" data-nav-close>${icon('close')}</button>
      <a class="brand" href="#"><span class="brand-icon">${icon('heart')}</span><span><strong>МедКабінет</strong><small>Панель лікарні</small></span></a>
      <nav aria-label="Основна навігація">${nav.map(([id, label]) => `<a href="#${id}" data-page="${id}" class="${page === id ? 'current' : ''}">${icon(id)}<span>${label}</span></a>`).join('')}<button type="button" data-logout>${icon('logout')} Вийти</button></nav></aside>
    <div class="workspace"><header class="topbar"><div class="breadcrumb"><button class="icon-button mobile-toggle" type="button" aria-label="Відкрити меню" data-nav-toggle>${icon('menu')}</button><strong>${nav.find(n => n[0] === page)[1]}</strong></div>
      <div class="profile"><span class="avatar">${esc(state.user.name.split(' ').map(x => x[0]).join('').slice(0, 2))}</span><span class="profile-text"><strong>${esc(state.user.name)}</strong><small>${roleName}</small></span></div></header>
      <main id="main" class="main" tabindex="-1"></main></div>`;
  const setNav = open => { document.body.classList.toggle('nav-open', open); $('.nav-overlay').hidden = !open; $('.workspace').inert = open; };
  on('[data-nav-toggle]', 'click', () => setNav(true));
  on('[data-nav-close], .nav-overlay', 'click', () => setNav(false));
  on('#sidebar [data-page]', 'click', (el, e) => { e.preventDefault(); go(el.dataset.page); });
  on('[data-logout]', 'click', async () => { await api('/api/logout', {}); state = empty; page = 'login'; await refresh(); render(); });
  setNav(false);
  renderContent();
}

function drawCharts() {
  document.querySelectorAll('[data-line]').forEach(canvas => {
    const values = JSON.parse(canvas.dataset.line);
    const ctx = canvas.getContext('2d');
    const max = Math.max(4, Math.ceil(Math.max(...values.map(v => v[1] ?? 0)) / 4) * 4);
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);
    const w = rect.width, h = rect.height, left = 32, bottom = h - 28;
    ctx.strokeStyle = '#e5ebf6';
    ctx.fillStyle = '#647289';
    ctx.font = '12px system-ui';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = 12 + (bottom - 12) * i / 4;
      ctx.beginPath(); ctx.moveTo(left,y); ctx.lineTo(w-10,y); ctx.stroke();
      ctx.fillText(String(max-max*i/4), 4, y+4);
    }
    const points = values.map((v,i) => [left + (w-left-10)*i/(values.length-1), bottom-(v[1]/max)*(bottom-12)]);
    ctx.beginPath(); points.forEach((p,i)=> i ? ctx.lineTo(...p) : ctx.moveTo(...p));
    ctx.strokeStyle = '#4264f3'; ctx.lineWidth = 3; ctx.stroke();
  });
  document.querySelectorAll('[data-donut]').forEach(canvas => {
    const values = JSON.parse(canvas.dataset.donut);
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);
    const r = Math.min(rect.width, rect.height)/2 - 14, cx = rect.width/2, cy = rect.height/2;
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#edf1f7';
    ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.stroke();
    const total = values.reduce((a,b)=>a+b,0) || 1;
    let angle = -Math.PI/2;
    values.forEach((v,i)=> {
      ctx.strokeStyle = i ? '#c2ccdf' : '#4264f3';
      ctx.beginPath(); ctx.arc(cx,cy,r,angle,angle+v/total*Math.PI*2); ctx.stroke();
      angle += v/total*Math.PI*2;
    });
  });
}


refresh().then(() => { if (state.user) page = 'dashboard'; render(); })
  .catch(() => { app.textContent = 'Немає зв’язку із сервером. Запустіть: python server.py — і відкрийте http://127.0.0.1:8080'; });
