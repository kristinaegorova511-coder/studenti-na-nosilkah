'use strict';

const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  patients: '<circle cx="9" cy="7" r="4"/><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M19 8v6m-3-3h6"/>',
  doctors: '<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/><path d="m18 11 3 3-3 3"/>',
  appointments: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="m8 15 2 2 5-5"/>',
  wards: '<path d="M3 21V4h18v17M3 10h18M7 21v-6h10v6"/><path d="M7 7h3m4 0h3"/>',
  staff: '<circle cx="9" cy="8" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M16 4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 4 4v2"/>',
  reports: '<path d="M3 3v18h18M8 16v-4m5 4V7m5 9v-6"/>',
  logout: '<path d="M10 17l5-5-5-5m5 5H2m10-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>'
};


const app = document.querySelector('#app');
const empty = { user: null, doctors: [], patients: [], appointments: [], requests: [], wards: [], admissions: [] };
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

const statusDescriptions = {
  'Заплановано': 'Запис створено, очікується підтвердження.',
  'Підтверджено': 'Час запису підтверджено лікарнею.',
  'Завершено': 'Запис завершено, медична інформація збережена.',
  'Скасовано': 'Запис скасовано.',
  'На стаціонарі': 'Пацієнт розміщений у стаціонарі.',
  'Виписано': 'Пацієнта виписано зі стаціонару.',
  'Нова': 'Заявка очікує розгляду реєстратури.',
  'Оброблено': 'Заявку призначено до запису.',
  'Відхилено': 'Заявку відхилено.',
  'Вільні місця': 'У палаті є доступні місця.',
  'Заповнено': 'У палаті немає вільних місць.'
};
function badge(status) {
  const cls = /Заплановано/.test(status) ? 'amber' : /Завершено|Виписано|Вільні місця|Оброблено/.test(status) ? 'green' : /Заповнено|Скасовано|Відхилено/.test(status) ? 'red' : /Стаціонарі/.test(status) ? 'violet' : 'blue';
  return `<span class="badge ${cls}" title="${esc(statusDescriptions[status] || status)}"><span></span>${esc(status)}</span>`;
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
      <nav><a href="#about">Про лікарню</a><a href="#doctors">Лікарі</a><a href="#services">Послуги</a><button class="button secondary" type="button" data-public="${state.user ? 'account' : 'login'}">${state.user ? 'Повернутись до кабінету' : 'Увійти в кабінет'}</button></nav>
    </div></header>
    ${notice ? `<div class="public-notice">${esc(notice)}</div>` : ''}
    <main>
      <section class="public-hero"><div class="public-container hero-grid">
        <div class="hero-copy"><span class="hero-kicker">Сучасна медицина поруч</span><h1>Медична допомога,<br><span>якої ви заслуговуєте</span></h1><p>МедКабінет — сучасна багатопрофільна лікарня з досвідченими фахівцями, сучасним обладнанням і турботою про кожного пацієнта.</p>
          <div class="hero-actions"><button class="button primary" type="button" data-public="register">Записатися до лікаря</button><a class="button hero-secondary" href="#doctors">Обрати лікаря</a></div>
          <div class="hero-trust"><span><strong>24/7</strong> невідкладна допомога</span><span><strong>18+</strong> медичних спеціальностей</span><span><strong>12 років</strong> турботи про здоров’я</span></div>
        </div>
        <div class="hero-photo" role="img" aria-label="Сучасна медична клініка"><div class="hero-photo-card">${icon('heart')}<strong>Турбота про здоров’я</strong><span>Індивідуальний підхід до кожного пацієнта</span></div></div>
      </div></section>
      <section class="public-section" id="about"><div class="public-container"><div class="section-heading"><span>ПРО НАШУ ЛІКАРНЮ</span><h2>Медицина з людяним ставленням</h2><p>Ми поєднуємо професіоналізм, сучасні технології та уважне ставлення до пацієнта.</p></div>
        <div class="public-feature-grid">
          <article><span class="public-feature-icon">${icon('heart')}</span><h3>Досвідчені лікарі</h3><p>Команда фахівців із великим практичним досвідом та постійним професійним розвитком.</p></article>
          <article><span class="public-feature-icon">${icon('appointments')}</span><h3>Зручний запис</h3><p>Швидко оберіть лікаря та створіть запис онлайн.</p></article>
          <article><span class="public-feature-icon">${icon('wards')}</span><h3>Сучасне обладнання</h3><p>Точна діагностика та якісне лікування завдяки сучасним медичним технологіям.</p></article>
        </div>
      </div></section>
      <section class="public-section public-section-muted" id="doctors"><div class="public-container"><div class="section-heading"><span>НАША КОМАНДА</span><h2>Лікарі, яким можна довіряти</h2><p>Професійна допомога у різних напрямках медицини.</p></div><div class="doctor-grid">
        ${state.doctors.map((d, i) => `<article class="doctor-card"><div class="doctor-avatar doctor-avatar-${i + 1}">${esc(d.name.split(' ').map(x => x[0]).join('').slice(0, 2))}</div><h3>${esc(d.name)}</h3><p>${esc(d.specialty)}</p><span>${esc(d.office)} · записи за графіком</span><button class="text-link" type="button" data-public="register" data-doctor="${esc(d.name)}">Записатися</button></article>`).join('')}
      </div></div></section>
      <section class="public-section" id="services"><div class="public-container"><div class="section-heading"><span>НАШІ ПОСЛУГИ</span><h2>Комплексна турбота про здоров’я</h2></div><div class="service-list"><div><strong>Терапія</strong><span>Первинна консультація та профілактика</span></div><div><strong>Кардіологія</strong><span>Діагностика та лікування серцево-судинних захворювань</span></div><div><strong>Неврологія</strong><span>Допомога при захворюваннях нервової системи</span></div><div><strong>Лабораторна діагностика</strong><span>Аналізи та сучасні методи обстеження</span></div></div></div></section>
      <section class="public-cta"><div class="public-container"><div><span>ПОТУРБУЙТЕСЯ ПРО СВОЄ ЗДОРОВ’Я</span><h2>Створіть запис до лікаря прямо зараз</h2><p>Увійдіть у кабінет пацієнта та надішліть заявку. Картку пацієнта створює реєстратура.</p></div><button class="button primary" type="button" data-public="register">Записатися до лікаря</button></div></section>
    </main><footer class="public-footer"><div class="public-container"><span>© 2026 МедКабінет</span><span>м. Київ · вул. Медична, 12 · (044) 555-01-20</span></div></footer>`;

  on('[data-public]', 'click', el => {
    if (el.dataset.public === 'account') { page = 'dashboard'; render(); return; }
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

/* ---------- кабінет ---------- */
const canReg = () => office();
const canMed = a => role() === 'admin' || (role() === 'doctor' && a.doctor_id === state.user.doctor_id);
const DAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд'];
const dateUa = d => d ? d.split('-').reverse().join('.') : '—';
const active = () => state.admissions.filter(a => !a.discharged_at);
const info = items => `<span class="plate-grid">${items.map(([l, v]) => `<span><small>${l}</small>${v}</span>`).join('')}</span>`;
const plate = (q, head, body, attr = '') => `<details class="panel plate" data-q="${esc(q.toLowerCase())}" ${attr}><summary>${info(head)}</summary><div class="plate-body">${body}</div></details>`;
const list = (items, empty) => `<div class="plates">${items.join('') || `<p class="panel empty">${empty}</p>`}</div>`;
const searchPanel = (hint, extra = '') => `<div class="panel filters"><div class="search-input">${icon('search')}<input data-search placeholder="${hint}"></div>${extra}</div>`;
const area = (label, name, value = '', required = false) => `<label class="field">${label}<textarea name="${name}" rows="3" ${required ? 'required' : ''}>${esc(value)}</textarea></label>`;
const docOptions = () => state.doctors.map(d => [d.id, `${d.name} · ${d.specialty}`]);
const accountFields = (login = '', optional = false) => `<label class="field">Логін<input name="login" value="${esc(login)}" autocomplete="off" required></label><label class="field">${optional ? 'Новий пароль (порожньо — без змін)' : 'Пароль'}<input name="password" type="password" autocomplete="new-password" minlength="6" ${optional ? '' : 'required'}></label>`;
const isAdmin = () => role() === 'admin';
const patientOptions = () => state.patients.map(p => [p.id, `${P(p.id)} · ${p.name}`]);

function appointmentList(items) {
  return list(items.map(a => {
    const office_ = state.doctors.find(d => d.id === a.doctor_id)?.office || '—';
    const actions = (canReg() ? small('Редагувати', `data-edit="${a.id}"`) : '') +
      (canMed(a) ? small('Заключення', `data-medical="${a.id}"`, 'primary') + small('На стаціонар', `data-admit="${a.id}"`) : '');
    return plate(`${A(a.id)} ${P(a.patient_id)} ${a.patient}`, [
      ['Запис', A(a.id)], ['Пацієнт', `${esc(a.patient)}<br>${P(a.patient_id)}`], ['Лікар', esc(a.doctor)],
      ['Кабінет', esc(office_)], ['Дата й час', `${dateUa(a.date)} ${esc(a.time)}`], ['Статус', badge(a.status)]
    ], info([['Діагноз', esc(a.diagnosis || 'Ще не виставлений')], ['Лікування', esc(a.treatment || 'Ще не призначене')]]) + `<div class="plate-actions">${actions}</div>`);
  }), 'Записів поки немає.');
}

function requestList() {
  const items = state.requests.filter(r => r.status === 'Нова');
  return `<h2 class="block-title">Заяви на запис (${items.length})</h2>` + table(['Заява', 'Пацієнт', 'Лікар', 'Бажаний час', 'Дії'],
    items.map(r => [Z(r.id), `${esc(r.patient)}<br>${P(r.patient_id)}`, esc(r.doctor || 'Не вказано'), `${dateUa(r.date)} ${esc(r.time || '')}`,
      small('Переглянути й прийняти', `data-assign="${r.id}"`, 'primary') + ' ' + small('Відхилити', `data-reject="${r.id}"`)]));
}

function myRequestList() {
  return `<h2 class="block-title">Мої заяви (${state.requests.length})</h2>` + table(['Заява', 'Лікар', 'Бажаний час', 'Статус'],
    state.requests.map(r => [Z(r.id), esc(r.doctor || 'Не вказано'), `${dateUa(r.date)} ${esc(r.time || '')}`, badge(r.status)]));
}

const newestFirst = () => [...state.appointments].sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));

const own = a => a.doctor_id === state.user.doctor_id;

const views = {
  dashboard() {
    const s = state.stats, today = iso(new Date());
    const cards = [['Пацієнти', s.patients, 'blue', 'patients'], ['Лікарі', s.doctors, 'green', 'doctors'], ['Сьогоднішні записи', s.today, 'violet', 'appointments'], ['Вільні місця', s.free, 'amber', 'wards']];
    const line = s.line.map(([d, n]) => [new Date(`${d}T00:00`).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }), n]);
    const upcoming = newestFirst().reverse().filter(a => ['Заплановано', 'Підтверджено'].includes(a.status) && a.date >= today)
      .sort((a, b) => role() === 'doctor' ? own(b) - own(a) : 0).slice(0, 5);
    return heading('Огляд лікарні', 'Поточний стан установи.') +
      `<div class="overview-stats">${cards.map(([label, value, color, key]) => `<div class="panel overview-stat"><span class="overview-icon ${color}">${icon(key)}</span><span><strong>${value}</strong><span class="overview-stat-label">${label}</span></span></div>`).join('')}</div>
      <section class="analytics-grid"><div class="panel chart-panel"><div class="panel-heading"><div><h2>Навантаження записів</h2><p>За останні 5 днів</p></div></div><div class="line-chart"><canvas data-line='${esc(JSON.stringify(line))}'></canvas></div></div>
      <div class="panel status-panel"><div class="panel-heading"><div><h2>Стан пацієнтів</h2><p>На лікуванні: ${s.inCare}</p></div></div><div class="donut-zone"><canvas data-donut="[${s.inCare},${s.patients - s.inCare}]"></canvas><div class="donut-total"><strong>${s.patients}</strong><span>пацієнтів</span></div></div></div></section>` +
      (canReg() ? requestList() : '') + `<h2 class="block-title">${role() === 'patient' ? 'Мої найближчі записи' : 'Найближчі записи'}</h2>` + appointmentList(upcoming);
  },
  patients() {
    return heading('Пацієнти', 'Пошук за ПІБ або ідентифікаційним номером.', canReg() ? small('Додати пацієнта', 'data-new="patient"', 'primary') : '') + searchPanel('ПІБ або ідент. номер') +
      list(state.patients.map(p => {
        const adm = active().find(a => a.patient_id === p.id);
        const actions = canReg() ? small('Логін і пароль', `data-account="${p.id}"`) + (isAdmin() ? small('Видалити', `data-remove-patient="${p.id}"`) : '') : '';
        return `<article class="panel plate" data-q="${esc(`${p.name} ${P(p.id)}`.toLowerCase())}"><div class="plate-row">${info([
          ['Ідент. номер', P(p.id)], ['ПІБ', esc(p.name)], ['Вік', p.age], ['Телефон', esc(p.phone)],
          ['Проживання', esc(p.address || '—')], ['Відділення, палата', adm ? esc(adm.ward) : '—'], ['Статус', badge(p.status)], ...(canReg() ? [['Логін', esc(p.login || '—')]] : [])])}${actions ? `<div class="plate-actions">${actions}</div>` : ''}</div></article>`;
      }), 'Пацієнтів поки немає.');
  },
  doctors() {
    const admin = role() === 'admin';
    return heading('Лікарі', 'Натисніть на лікаря, щоб побачити вільні дні.', admin ? small('Додати лікаря', 'data-new="doctor"', 'primary') : '') +
      list(state.doctors.map(d => plate(d.name, [['ПІБ', esc(d.name)], ['Спеціальність', esc(d.specialty)], ['Кабінет', esc(d.office)],
        ['Робочі дні', d.work_days.split(',').map(n => DAYS[n - 1]).join(', ')], ['Години', `${esc(d.work_start)}–${esc(d.work_end)}`]],
      `<div data-calendar></div>${admin ? `<div class="plate-actions">${small('Редагувати', `data-doctor="${d.id}"`)}${small('Видалити', `data-remove-doctor="${d.id}"`)}</div>` : ''}`, `data-doc-id="${d.id}"`)), 'Лікарів поки немає.');
  },
  appointments() {
    const mine = role() === 'patient';
    const buttons = (mine || role() === 'admin' ? small('Подати заяву', 'data-new="request"', 'primary') : '') + (mine ? '' : small('Створити запис', 'data-new="appointment"', 'primary'));
    return heading(mine ? 'Мої записи' : 'Записи', 'Від найновішої дати до найстарішої.', `<div class="plate-actions">${buttons}</div>`) +
      (canReg() ? requestList() + '<h2 class="block-title">Усі записи</h2>' : '') +
      (mine ? myRequestList() + '<h2 class="block-title">Записи на прийом</h2>' : '') +
      (role() === 'doctor'
        ? `<h2 class="block-title">Мої записи</h2>${appointmentList(newestFirst().filter(own))}<h2 class="block-title">Записи інших лікарів</h2>${appointmentList(newestFirst().filter(a => !own(a)))}`
        : appointmentList(newestFirst()));
  },
  staff() {
    const names = { admin: 'Адміністратор', registry: 'Реєстратор', doctor: 'Лікар' };
    return heading('Персонал', 'Акаунти працівників. Лікарів додають у вкладці «Лікарі».', small('Додати працівника', 'data-new="staff"', 'primary')) +
      table(['ПІБ', 'Роль', 'Логін', ''], state.staff.map(u => [esc(u.name), names[u.role], esc(u.login),
        u.login === state.user.login ? 'Ваш акаунт' : small('Видалити', `data-remove-staff="${u.id}"`)]));
  },
  wards() {
    return heading('Палати', 'Натисніть на палату, щоб побачити пацієнтів.', role() === 'admin' ? small('Додати палату', 'data-new="ward"', 'primary') : '') +
      searchPanel('Відділення, палата, ПІБ або номер пацієнта', `<label class="only-free"><input type="checkbox" data-free><span class="switch" aria-hidden="true"></span>Лише вільні палати</label><span class="ward-count">Зайняті палати: <strong>${state.wards.filter(w => w.occupied > 0).length} / ${state.wards.length}</strong></span>`) +
      list(state.wards.map(w => {
        const [dept, room = '—'] = w.name.split(' · ');
        const lying = active().filter(a => a.ward_id === w.id).map(a => ({ ...a, p: state.patients.find(p => p.id === a.patient_id) || {} }));
        const free = w.capacity - w.occupied;
        const rows = lying.map(a => [P(a.patient_id), esc(a.patient), esc(a.doctor), dateUa(a.admitted_at.slice(0, 10)),
          role() === 'admin' || a.doctor_id === state.user.doctor_id ? small('Виписати', `data-discharge="${a.id}"`) : '']);
        return plate(`${w.name} ${lying.map(a => `${a.patient} ${P(a.patient_id)}`).join(' ')}`,
          [['Відділення', esc(dept)], ['Палата', esc(room)], ['Місця (зайняті / всього)', `${w.occupied} / ${w.capacity}`], ['Стан', badge(free > 0 ? 'Вільні місця' : 'Заповнено')]],
          table(['Ідент. номер', 'ПІБ', 'Лікар', 'З дати', ''], rows), `data-has-free="${free > 0 ? 1 : 0}"`);
      }), 'Палат поки немає.');
  }
};

function formPage(title, subtitle, fields, path, message, extra = {}, submit = 'Зберегти') {
  $('#main').innerHTML = heading(title, esc(subtitle)) + `<form class="panel form-panel" id="record-form"><div class="form-grid">${fields}</div><div data-slots class="slots-box"></div><div class="form-actions"><button class="button primary" type="submit">${submit}</button><button class="button secondary" type="button" id="cancel-form">Назад</button></div></form>`;
  const form = $('#record-form');
  on('#cancel-form', 'click', renderContent);
  form.addEventListener('submit', e => { e.preventDefault(); act(path, { ...Object.fromEntries(new FormData(form)), ...extra }, message); });
  return form;
}

// Поки пацієнт у палаті, статус змінюється тільки випискою.
function statusOptions(a, medical = false) {
  const stay = active().some(s => s.appointment_id === a.id);
  const list = stay ? [a.status, ...(medical ? ['Виписано'] : [])] : ['Заплановано', 'Підтверджено', 'Завершено', 'Скасовано', a.status];
  return [...new Set(list)].map(x => [x, x]);
}

function appointmentForm(appt, request) {
  const src = appt || request || {};
  const doctors = role() === 'doctor' ? docOptions().filter(d => d[0] === state.user.doctor_id) : docOptions();
  const form = formPage(appt ? `Запис ${A(appt.id)}` : request ? `Заява ${Z(request.id)}` : 'Новий запис', 'Перевірте дані та оберіть вільний час у таблиці.',
    select('Пацієнт', 'patient_id', patientOptions(), src.patient_id) + select('Лікар', 'doctor_id', role() === 'doctor' ? doctors : [['', 'Оберіть лікаря'], ...doctors], src.doctor_id) +
    field('Дата', 'date', 'date', src.date || day) + select('Час', 'time', [], '') + '<p data-hint></p>' +
    (appt ? select('Статус', 'status', statusOptions(appt), appt.status) : ''),
    '/api/appointments', 'Запис збережено.', { id: appt?.id, request_id: request?.id });
  const el = form.elements;
  let start = src.date || day;
  const load = async () => {
    const date = el.date.value, doctor = Number(el.doctor_id.value), wanted = el.time.value || src.time || '';
    if (!doctor) {
      el.time.innerHTML = '<option value="">Спочатку оберіть лікаря</option>';
      form.querySelector('[data-slots]').innerHTML = '';
      form.querySelector('[data-hint]').textContent = '';
      return;
    }
    let free = [];
    try {
      const cells = (await api(`/api/schedule?date=${date}`)).find(d => d.id === doctor)?.cells || {};
      const now = new Date(), current = `${iso(now)} ${now.toTimeString().slice(0, 5)}`;
      free = Object.keys(cells).filter(t => !cells[t].busy && `${date} ${t}` >= current);
    } catch (error) { alert(error.message); }
    if (appt && appt.date === date && appt.doctor_id === doctor && !free.includes(appt.time)) free.push(appt.time);
    free.sort();
    const min = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const best = wanted && [...free].sort((a, b) => Math.abs(min(a) - min(wanted)) - Math.abs(min(b) - min(wanted)))[0];
    el.time.innerHTML = free.length ? free.map(t => `<option>${t}</option>`).join('') : '<option value="">Немає вільного часу</option>';
    if (best) el.time.value = best;
    form.querySelector('[data-hint]').textContent = !free.length ? 'Лікар цього дня не працює або все зайнято. Оберіть іншу дату.'
      : wanted && best !== wanted ? `Бажаний час ${wanted} недоступний, обрано найближчий: ${best}.` : '';
    drawGrid(form.querySelector('[data-slots]'), doctor, start, (d, t, times) => {
      el.date.value = d;
      el.time.innerHTML = times.map(x => `<option>${x}</option>`).join('');
      el.time.value = t;
      form.querySelector('[data-hint]').textContent = '';
    }, `${date} ${el.time.value}`);
  };
  el.date.addEventListener('change', () => { start = el.date.value; });
  el.time.addEventListener('change', load);
  [el.date, el.doctor_id].forEach(i => i.addEventListener('change', load));
  load();
}

function medicalForm(a) {
  formPage(`Заключення по ${A(a.id)}`, `${a.patient}, ${dateUa(a.date)} ${a.time}`,
    area('Діагноз', 'diagnosis', a.diagnosis) + area('Лікування', 'treatment', a.treatment) +
    select('Статус', 'status', statusOptions(a, true), a.status),
    '/api/appointments/medical', 'Заключення збережено.', { id: a.id });
}

function withGrid(form) {
  const el = form.elements, box = form.querySelector('[data-slots]');
  const draw = () => {
    if (!el.doctor_id.value) { box.innerHTML = '<p>Оберіть лікаря, щоб побачити вільний час.</p>'; return; }
    drawGrid(box, el.doctor_id.value, el.date.value, (d, t) => {
      el.date.value = d;
      if (![...el.time.options].some(o => o.value === t)) el.time.add(new Option(t, t));
      el.time.value = t;
    }, `${el.date.value} ${el.time.value}`);
  };
  [el.doctor_id, el.date].forEach(i => i.addEventListener('change', draw));
  draw();
}

const forms = {
  patient: () => formPage('Новий пацієнт', 'Усі поля обов’язкові.', field('ПІБ', 'name') + field('Дата народження', 'birth_date', 'date') + field('Вік', 'age', 'number') + field('Телефон', 'phone', 'tel') + field('Місце проживання', 'address') + accountFields(), '/api/patients', 'Пацієнта додано.'),
  appointment: () => appointmentForm(),
  request: () => withGrid(formPage('Заява на прийом', 'Оберіть лікаря. Дату й час можна не вказувати.',
    (role() === 'admin' ? select('Пацієнт', 'patient_id', patientOptions(), '') : '') +
    select('Лікар', 'doctor_id', [['', 'Оберіть лікаря'], ...docOptions()], '') +
    `<label class="field">Дата<input name="date" type="date" min="${iso(new Date())}"></label>` + select('Час', 'time', [['', 'Не вказувати'], ...Array.from({ length: 20 }, (_, i) => { const t = `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`; return [t, t]; })], '', false),
    '/api/requests', 'Заяву надіслано.', {}, 'Подати заяву')),
  doctor: d => formPage(d ? 'Редагування лікаря' : 'Новий лікар', 'Робочі дні: 1 = пн … 7 = нд.', field('ПІБ', 'name', 'text', d?.name) + field('Спеціальність', 'specialty', 'text', d?.specialty) + field('Кабінет', 'office', 'text', d?.office) + field('Робочі дні', 'work_days', 'text', d?.work_days || '1,2,3,4,5') + field('Початок', 'work_start', 'time', d?.work_start || '09:00') + field('Кінець', 'work_end', 'time', d?.work_end || '17:00') + accountFields(d?.login, Boolean(d?.login)), '/api/doctors', 'Лікаря збережено.', { id: d?.id }),
  staff: () => formPage('Новий працівник', 'Акаунт адміністратора або реєстратора.', field('ПІБ', 'name') + select('Роль', 'role', [['registry', 'Реєстратор'], ['admin', 'Адміністратор']], 'registry') + accountFields(), '/api/staff', 'Працівника додано.'),
  ward: () => formPage('Нова палата', 'Назва у форматі «Відділення · Палата 5».', field('Назва', 'name') + field('Місткість', 'capacity', 'number'), '/api/wards', 'Палату додано.')
};

function patientAccountForm(p) {
  formPage('Акаунт пацієнта', `${p.name}, ${P(p.id)}`, accountFields(p.login, Boolean(p.login)), '/api/patients/account', 'Логін і пароль збережено.', { id: p.id });
}

function dischargeForm(stay) {
  const a = state.appointments.find(x => x.id === stay.appointment_id) || {};
  formPage(`Виписка: ${esc(stay.patient)}`, `${P(stay.patient_id)} · ${stay.ward}`,
    area('Діагноз', 'diagnosis', a.diagnosis, true) + area('Лікування', 'treatment', a.treatment, true),
    '/api/admissions/discharge', 'Пацієнта виписано.', { id: stay.id }, 'Виписати');
}

function admissionForm(a) {
  formPage(`Стаціонар: ${esc(a.patient)}`, 'Оберіть палату з вільним місцем.', select('Палата', 'ward_id', state.wards.filter(w => w.capacity > w.occupied).map(w => [w.id, w.name]), ''),
    '/api/admissions', 'Пацієнта покладено в палату.', { patient_id: a.patient_id, doctor_id: a.doctor_id, appointment_id: a.id });
}

async function drawGrid(box, doctorId, from = '', pick, chosen) {
  try {
    const days = await api(`/api/calendar?doctor_id=${doctorId}&from=${from}`);
    const times = [...new Set(days.flatMap(d => Object.keys(d.cells)))].sort();
    const names = { free: 'вільно', busy: 'зайнято', past: 'минув' };
    const cell = (d, t) => {
      const c = d.cells[t];
      if (pick && c === 'free') return `<button type="button" class="cal free ${chosen === `${d.date} ${t}` ? 'chosen' : ''}" data-d="${d.date}" data-t="${t}">вільно</button>`;
      return `<span class="cal ${c || 'off'}">${names[c] || 'вихідний'}</span>`;
    };
    box.innerHTML = times.length ? `<div class="schedule">${table(['День', ...times], days.map(d => [
      `<strong>${DAYS[(new Date(`${d.date}T00:00`).getDay() || 7) - 1]} ${dateUa(d.date).slice(0, 5)}</strong>`,
      ...times.map(t => cell(d, t))]))}</div>` : '<p>Робочих годин немає.</p>';
    box.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => {
      box.querySelectorAll('.chosen').forEach(x => x.classList.remove('chosen'));
      b.classList.add('chosen');
      const day = days.find(d => d.date === b.dataset.d);
      pick(day.date, b.dataset.t, Object.keys(day.cells).filter(t => day.cells[t] === 'free'));
    }));
  } catch (error) { box.textContent = error.message; }
}

function renderContent() {
  $('#main').innerHTML = (notice ? `<div class="notice"><span>${esc(notice)}</span></div>` : '') + views[page]();
  const find = (items, id) => items.find(x => x.id === Number(id));
  const filter = () => {
    const q = ($('[data-search]')?.value || '').trim().toLowerCase(), onlyFree = $('[data-free]')?.checked;
    app.querySelectorAll('.plate').forEach(p => { p.hidden = !p.dataset.q.includes(q) || (onlyFree && p.dataset.hasFree === '0'); });
  };
  on('[data-search]', 'input', filter);
  on('[data-free]', 'change', filter);
  on('[data-new]', 'click', el => forms[el.dataset.new]());
  on('[data-doctor]', 'click', el => forms.doctor(find(state.doctors, el.dataset.doctor)));
  on('[data-doc-id]', 'toggle', el => el.open && drawGrid(el.querySelector('[data-calendar]'), el.dataset.docId));
  on('[data-account]', 'click', el => patientAccountForm(find(state.patients, el.dataset.account)));
  on('[data-remove-patient]', 'click', el => confirm('Видалити пацієнта разом з акаунтом, записами, заявами та медичною історією? Це незворотно.') && act('/api/delete', { type: 'patients', id: el.dataset.removePatient }, 'Пацієнта видалено.'));
  on('[data-remove-doctor]', 'click', el => confirm('Видалити лікаря та його акаунт? Майбутні записи буде скасовано.') && act('/api/delete', { type: 'doctors', id: el.dataset.removeDoctor }, 'Лікаря видалено.'));
  on('[data-remove-staff]', 'click', el => confirm('Видалити акаунт працівника?') && act('/api/staff/delete', { id: el.dataset.removeStaff }, 'Працівника видалено.'));
  on('[data-edit]', 'click', el => appointmentForm(find(state.appointments, el.dataset.edit)));
  on('[data-assign]', 'click', el => appointmentForm(null, find(state.requests, el.dataset.assign)));
  on('[data-medical]', 'click', el => medicalForm(find(state.appointments, el.dataset.medical)));
  on('[data-admit]', 'click', el => admissionForm(find(state.appointments, el.dataset.admit)));
  on('[data-reject]', 'click', el => confirm('Відхилити заяву?') && act('/api/requests/reject', { id: el.dataset.reject }, 'Заяву відхилено.'));
  on('[data-discharge]', 'click', el => dischargeForm(find(state.admissions, el.dataset.discharge)));
  if (page === 'dashboard') drawCharts();
}

function go(next) { page = next; render(); }

function render() {
  if (!state.user) { if (page === 'landing') landingView(); else loginView(); return; }
  const nav = (role() === 'patient' ? ['dashboard', 'appointments'] : ['dashboard', 'patients', 'doctors', 'appointments', 'wards', ...(isAdmin() ? ['staff'] : [])])
    .map(id => [id, { dashboard: 'Огляд', patients: 'Пацієнти', doctors: 'Лікарі', appointments: 'Записи', wards: 'Палати', staff: 'Персонал' }[id]]);
  if (!nav.some(n => n[0] === page)) page = 'dashboard';
  const roleName = { admin: 'Адміністратор', registry: 'Реєстратор', doctor: 'Лікар', patient: 'Пацієнт' }[role()];
  app.innerHTML = `<div class="nav-overlay" aria-hidden="true" hidden></div>
    <aside class="sidebar" id="sidebar"><button class="icon-button sidebar-close" type="button" aria-label="Закрити меню" data-nav-close>${icon('close')}</button>
      <a class="brand" href="#" data-home><span class="brand-icon">${icon('heart')}</span><span><strong>МедКабінет</strong><small>Панель лікарні</small></span></a>
      <nav aria-label="Основна навігація">${nav.map(([id, label]) => `<a href="#${id}" data-page="${id}" class="${page === id ? 'current' : ''}">${icon(id)}<span>${label}</span></a>`).join('')}<button type="button" data-logout>${icon('logout')} Вийти</button></nav></aside>
    <div class="workspace"><header class="topbar"><div class="breadcrumb"><button class="icon-button mobile-toggle" type="button" aria-label="Відкрити меню" data-nav-toggle>${icon('menu')}</button><strong>${nav.find(n => n[0] === page)[1]}</strong></div>
      <div class="profile"><span class="avatar">${esc(state.user.name.split(' ').map(x => x[0]).join('').slice(0, 2))}</span><span class="profile-text"><strong>${esc(state.user.name)}</strong><small>${roleName}</small></span></div></header>
      <main id="main" class="main" tabindex="-1"></main></div>`;
  const setNav = open => { document.body.classList.toggle('nav-open', open); $('.nav-overlay').hidden = !open; $('.workspace').inert = open; };
  on('[data-nav-toggle]', 'click', () => setNav(true));
  on('[data-nav-close], .nav-overlay', 'click', () => setNav(false));
  on('#sidebar [data-page]', 'click', (el, e) => { e.preventDefault(); go(el.dataset.page); });
  on('[data-logout]', 'click', async () => { await api('/api/logout', {}); state = empty; page = 'login'; await refresh(); render(); });
  on('#sidebar [data-home]', 'click', (el, e) => { e.preventDefault(); go('dashboard'); });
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
  .catch(error => {
    app.innerHTML = `<main class="login-page"><section class="panel login-card"><h1>Не вдалося відкрити дані</h1><p>${esc(error.message)}</p><p>Відкрийте сайт через сервер: <a class="text-link" href="http://localhost:3000">http://localhost:3000</a>.</p></section></main>`;
  });
