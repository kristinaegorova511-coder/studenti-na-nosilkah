'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'medcabinet.db');
const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'medcabinet_session';
const SESSION_DAYS = 7;
const SLOT = 30;
const STAFF = ['admin', 'registry', 'doctor'];
const OFFICE = ['admin', 'registry'];
const STATUSES = ['Заплановано', 'Підтверджено', 'Завершено', 'Скасовано', 'На стаціонарі', 'Виписано'];

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    login TEXT NOT NULL UNIQUE,
    salt TEXT NOT NULL,
    hash TEXT NOT NULL,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    patient_id INTEGER UNIQUE,
    doctor_id INTEGER UNIQUE
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    age INTEGER NOT NULL,
    phone TEXT NOT NULL,
    diagnosis TEXT NOT NULL,
    status TEXT NOT NULL,
    identifier TEXT NOT NULL DEFAULT '',
    birth_date TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS doctors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    specialty TEXT NOT NULL,
    office TEXT NOT NULL,
    work_days TEXT NOT NULL,
    work_start TEXT NOT NULL,
    work_end TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    status TEXT NOT NULL,
    diagnosis TEXT NOT NULL DEFAULT '',
    treatment TEXT NOT NULL DEFAULT '',
    doctor_notes TEXT NOT NULL DEFAULT '',
    ward_id INTEGER,
    closed_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (patient_id) REFERENCES patients(id),
    FOREIGN KEY (doctor_id) REFERENCES doctors(id),
    FOREIGN KEY (ward_id) REFERENCES wards(id)
  );
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_id INTEGER,
    date TEXT,
    time TEXT,
    note TEXT NOT NULL,
    status TEXT NOT NULL,
    FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
    FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE SET NULL
  );
  CREATE TABLE IF NOT EXISTS wards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    occupied INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_appointments_slot ON appointments(doctor_id, date, time);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`);

function ensureColumn(table, column, definition) {
  const hasColumn = db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === column);
  if (!hasColumn) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

ensureColumn('users', 'doctor_id', 'INTEGER');
ensureColumn('doctors', 'deleted', 'INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_doctor ON users(doctor_id)');
ensureColumn('patients', 'identifier', "TEXT NOT NULL DEFAULT ''");
ensureColumn('patients', 'birth_date', "TEXT NOT NULL DEFAULT ''");
ensureColumn('patients', 'address', "TEXT NOT NULL DEFAULT ''");
ensureColumn('appointments', 'diagnosis', "TEXT NOT NULL DEFAULT ''");
ensureColumn('appointments', 'treatment', "TEXT NOT NULL DEFAULT ''");
ensureColumn('appointments', 'doctor_notes', "TEXT NOT NULL DEFAULT ''");
ensureColumn('appointments', 'ward_id', 'INTEGER');
ensureColumn('appointments', 'closed_at', "TEXT NOT NULL DEFAULT ''");

db.exec(`
  CREATE TABLE IF NOT EXISTS admissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id INTEGER NOT NULL,
    doctor_id INTEGER NOT NULL,
    ward_id INTEGER NOT NULL,
    appointment_id INTEGER,
    admitted_at TEXT NOT NULL,
    discharged_at TEXT,
    FOREIGN KEY (patient_id) REFERENCES patients(id),
    FOREIGN KEY (doctor_id) REFERENCES doctors(id),
    FOREIGN KEY (ward_id) REFERENCES wards(id),
    FOREIGN KEY (appointment_id) REFERENCES appointments(id)
  );
`);

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 200000, 32, 'sha256').toString('hex');
}

function makeUser(login, password, role, name, patientId = null, doctorId = null) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users (login, salt, hash, role, name, patient_id, doctor_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(login, salt, hashPassword(password, salt), role, name, patientId, doctorId);
}

function seed() {
  if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count) return;
  const now = new Date();
  // n-й робочий день від сьогодні (0 — сьогодні або найближчий понеділок)
  const workday = n => {
    const d = new Date(now), step = n < 0 ? -1 : 1;
    const weekend = () => d.getDay() === 0 || d.getDay() === 6;
    while (weekend()) d.setDate(d.getDate() + 1);
    for (let left = Math.abs(n); left > 0;) { d.setDate(d.getDate() + step); if (!weekend()) left--; }
    return localDay(d);
  };
  const age = birth => {
    const [y, m, d] = birth.split('-').map(Number);
    return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
  };
  const insertDoctor = db.prepare('INSERT INTO doctors (name, specialty, office, work_days, work_start, work_end) VALUES (?, ?, ?, ?, ?, ?)');
  [
    ['Мороз Андрій Вікторович', 'Терапевт', 'Кабінет 201', '09:00', '17:00', 'doctor', 'doctor123'],
    ['Романюк Софія Ігорівна', 'Кардіолог', 'Кабінет 305', '10:00', '18:00', 'doctor2', 'doctor123'],
    ['Лисенко Максим Олегович', 'Невролог', 'Кабінет 408', '08:00', '14:00', 'doctor3', 'doctor123']
  ].forEach(([name, specialty, office, start, end, login, password], i) => {
    insertDoctor.run(name, specialty, office, '1,2,3,4,5', start, end);
    makeUser(login, password, 'doctor', name, null, i + 1);
  });
  const insertPatient = db.prepare('INSERT INTO patients (name, birth_date, age, phone, address, diagnosis, status) VALUES (?, ?, ?, ?, ?, ?, ?)');
  [
    ['Коваль Олена Сергіївна', '1992-03-14', '+380 67 123 45 67', 'м. Київ, вул. Садова, 8, кв. 24', 'Гострий бронхіт', 'Амбулаторно', 'patient'],
    ['Петренко Іван Миколайович', '1968-07-02', '+380 50 321 65 43', 'м. Київ, пр. Перемоги, 41, кв. 7', 'Гіпертонічна хвороба II ст.', 'На стаціонарі', 'patient2'],
    ['Савченко Марія Андріївна', '1999-11-23', '+380 63 555 44 33', 'м. Ірпінь, вул. Центральна, 15', 'Мігрень без аури', 'Амбулаторно', 'patient3'],
    ['Бондаренко Тарас Юрійович', '1984-01-09', '+380 93 222 18 70', 'м. Бровари, вул. Київська, 102, кв. 56', 'Діагноз не встановлено', 'Амбулаторно', 'patient4']
  ].forEach(([name, birth, phone, address, diagnosis, status, login], i) => {
    insertPatient.run(name, birth, age(birth), phone, address, diagnosis, status);
    makeUser(login, 'patient123', 'patient', name, i + 1);
  });
  const insertWard = db.prepare('INSERT INTO wards (name, capacity, occupied) VALUES (?, ?, ?)');
  [['Терапія · Палата 12', 4, 0], ['Кардіологія · Палата 5', 2, 1], ['Неврологія · Палата 8', 3, 0]]
    .forEach(w => insertWard.run(...w));
  const insertAppointment = db.prepare('INSERT INTO appointments (patient_id, doctor_id, date, time, status, diagnosis, treatment, ward_id, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  [
    [1, 1, workday(-3), '09:00', 'Завершено', 'Гострий бронхіт', 'Амброксол 30 мг тричі на день, рясне пиття, 7 днів.', null, now.toISOString()],
    [2, 2, workday(-1), '11:30', 'На стаціонарі', 'Гіпертонічна хвороба II ст.', 'Контроль тиску двічі на день, еналаприл 10 мг.', 2, ''],
    [3, 3, workday(-2), '10:00', 'Завершено', 'Мігрень без аури', 'Ібупрофен 400 мг під час нападу, щоденник головного болю.', null, now.toISOString()],
    [1, 1, workday(2), '10:30', 'Підтверджено', '', '', null, ''],
    [4, 2, workday(3), '12:00', 'Заплановано', '', '', null, '']
  ].forEach(a => insertAppointment.run(...a));
  db.prepare('INSERT INTO admissions (patient_id, doctor_id, ward_id, appointment_id, admitted_at) VALUES (?, ?, ?, ?, ?)')
    .run(2, 2, 2, 2, `${workday(-1)}T12:00:00.000Z`);
  const insertRequest = db.prepare("INSERT INTO requests (patient_id, doctor_id, date, time, note, status) VALUES (?, ?, ?, ?, '', ?)");
  [[1, 2, workday(4), '11:00', 'Нова'], [4, 3, null, null, 'Нова'], [1, 1, workday(-3), '09:00', 'Оброблено'], [1, 3, workday(-5), '13:00', 'Відхилено']]
    .forEach(r => insertRequest.run(...r));
  makeUser('admin', 'admin123', 'admin', 'Гриценко Наталія Петрівна');
  makeUser('registry', 'registry123', 'registry', 'Ткаченко Юлія Василівна');
}

seed();
db.prepare("UPDATE users SET doctor_id = 1 WHERE login = 'doctor' AND role = 'doctor' AND doctor_id IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE doctor_id = 1)").run();

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function localDay(d) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function text(body, key) {
  const value = String(body[key] ?? '').trim().slice(0, 200);
  if (!value) fail('Заповніть усі обов’язкові поля.');
  return value;
}

function number(value) {
  const s = String(value ?? '').trim();
  if (!/^-?\d+$/.test(s)) fail('Потрібне число.');
  const n = Number(s);
  if (n < 0) fail('Число не може бути від’ємним.');
  return n;
}

function minutes(value) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
}

function slots(doctor, day) {
  const date = new Date(`${day}T00:00:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || isNaN(date) || localDay(date) !== day) fail('Некоректна дата.');
  if (!doctor.work_days.split(',').includes(String(date.getDay() || 7))) return [];
  const out = [];
  for (let t = minutes(doctor.work_start); t + SLOT <= minutes(doctor.work_end); t += SLOT) {
    out.push(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  }
  return out;
}

function need(user, roles) {
  if (!user) fail('Увійдіть у кабінет.', 401);
  if (!roles.includes(user.role)) fail('Недостатньо прав.', 403);
}

function find(table, id) {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) fail('Запис не знайдено.');
  return row;
}

function checkSlot(doctorId, day, time, ownId = null) {
  const doctor = findDoctor(doctorId);
  if (!slots(doctor, day).includes(time)) fail('Лікар не працює в цей день або час.');
  const now = new Date();
  const current = `${localDay(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (`${day} ${time}` < current) fail('Цей час уже минув.');
  const query = ownId
    ? 'SELECT id FROM appointments WHERE doctor_id = ? AND date = ? AND time = ? AND status != ? AND id != ?'
    : 'SELECT id FROM appointments WHERE doctor_id = ? AND date = ? AND time = ? AND status != ?';
  const args = ownId ? [doctorId, day, time, 'Скасовано', ownId] : [doctorId, day, time, 'Скасовано'];
  if (db.prepare(query).get(...args)) fail('Цей час уже зайнятий.');
}

// Зайняті місця рахуються лише за пацієнтами, які зараз лежать у палаті.
const WARDS = `SELECT w.id, w.name, w.capacity,
  (SELECT COUNT(*) FROM admissions a WHERE a.ward_id = w.id AND a.discharged_at IS NULL) AS occupied
  FROM wards w`;

function stayOf(appointmentId) {
  return db.prepare('SELECT id FROM admissions WHERE appointment_id = ? AND discharged_at IS NULL').get(appointmentId);
}

// Статуси стаціонару змінюються лише через госпіталізацію та виписку.
function checkStay(old, status, patientId) {
  if (old && stayOf(old.id)) {
    if (status !== old.status || patientId !== old.patient_id) fail('Пацієнт лежить у палаті. Спочатку випишіть його.');
  } else if (['На стаціонарі', 'Виписано'].includes(status) && status !== old?.status) {
    fail('Цей статус встановлюється лише через стаціонар.');
  }
}

function publicUser(row) {
  return row ? { login: row.login, role: row.role, name: row.name, patient_id: row.patient_id, doctor_id: row.doctor_id } : null;
}

function currentUser(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  const session = db.prepare(`
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?
  `).get(token, Date.now());
  if (!session) return null;
  return session;
}

function state(user) {
  const doctors = db.prepare('SELECT * FROM doctors WHERE deleted = 0 ORDER BY id').all();
  if (user?.role === 'admin') doctors.forEach(d => { d.login = db.prepare('SELECT login FROM users WHERE doctor_id = ?').get(d.id)?.login || ''; });
  const out = { user: publicUser(user), doctors, patients: [], wards: [], appointments: [], requests: [], admissions: [] };
  if (!user) return out;
  const appointments = db.prepare(`
    SELECT a.*, p.name AS patient, d.name AS doctor
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctors d ON d.id = a.doctor_id
    ORDER BY a.date, a.time
  `).all();
  const requests = db.prepare(`
    SELECT r.*, p.name AS patient, d.name AS doctor
    FROM requests r JOIN patients p ON p.id = r.patient_id
    LEFT JOIN doctors d ON d.id = r.doctor_id
    ORDER BY r.id DESC
  `).all();
  out.admissions = db.prepare(`
    SELECT a.*, p.name AS patient, d.name AS doctor, w.name AS ward
    FROM admissions a
    JOIN patients p ON p.id = a.patient_id
    JOIN doctors d ON d.id = a.doctor_id
    JOIN wards w ON w.id = a.ward_id
    ORDER BY a.admitted_at DESC
  `).all();
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;
  const perDay = d => count("SELECT COUNT(*) AS n FROM appointments WHERE date = ? AND status != 'Скасовано'", d);
  const line = [4, 3, 2, 1, 0].map(n => { const d = new Date(); d.setDate(d.getDate() - n); return [localDay(d), perDay(localDay(d))]; });
  out.stats = {
    patients: count('SELECT COUNT(*) AS n FROM patients'), doctors: doctors.length, today: perDay(localDay(new Date())),
    free: count(`SELECT COALESCE(SUM(capacity - occupied), 0) AS n FROM (${WARDS})`),
    inCare: count("SELECT COUNT(*) AS n FROM patients WHERE status IN ('На лікуванні', 'На стаціонарі')"), line
  };
  if (user.role === 'patient') {
    out.appointments = appointments.filter(a => a.patient_id === user.patient_id);
    out.requests = requests.filter(r => r.patient_id === user.patient_id);
    out.admissions = [];
  } else {
    out.patients = db.prepare('SELECT * FROM patients ORDER BY id').all();
    if (OFFICE.includes(user.role)) out.patients.forEach(p => { p.login = db.prepare('SELECT login FROM users WHERE patient_id = ?').get(p.id)?.login || ''; });
    if (user.role === 'admin') out.staff = db.prepare("SELECT id, login, role, name, doctor_id FROM users WHERE role != 'patient' ORDER BY role, name").all();
    out.wards = db.prepare(`${WARDS} ORDER BY w.id`).all();
    out.appointments = appointments;
    if (OFFICE.includes(user.role)) out.requests = requests;
  }
  return out;
}

function calendar(user, doctorId, from) {
  need(user, [...STAFF, 'patient']);
  const doctor = findDoctor(doctorId);
  const today = localDay(new Date());
  const start = /^\d{4}-\d{2}-\d{2}$/.test(from) && from > today ? from : today;
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(`${start}T00:00:00`); d.setDate(d.getDate() + i);
    const date = localDay(d), all = slots(doctor, date), now = new Date();
    const taken = db.prepare("SELECT time FROM appointments WHERE doctor_id = ? AND date = ? AND status != 'Скасовано'").all(doctor.id, date).map(a => a.time);
    const past = date === today ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` : '';
    const cells = Object.fromEntries(all.map(t => [t, taken.includes(t) ? 'busy' : t < past ? 'past' : 'free']));
    return { date, cells };
  });
}

function schedule(user, day) {
  need(user, [...STAFF, 'patient']);
  return db.prepare('SELECT * FROM doctors WHERE deleted = 0 ORDER BY id').all().map(doctor => {
    const cells = {};
    slots(doctor, day).forEach(time => {
      const appointment = db.prepare(`
        SELECT a.id, p.name AS patient FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        WHERE doctor_id = ? AND date = ? AND time = ? AND a.status != 'Скасовано'
      `).get(doctor.id, day, time);
      cells[time] = { busy: Boolean(appointment) };
      if (appointment && user.role !== 'patient') Object.assign(cells[time], appointment);
    });
    return { id: doctor.id, name: doctor.name, cells };
  });
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)')
    .run(token, userId, Date.now() + SESSION_DAYS * 86400000);
  return token;
}

function login(body) {
  const login = String(body.login || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE login = ?').get(login);
  if (!user || hashPassword(String(body.password || ''), user.salt) !== user.hash) {
    fail('Невірний логін або пароль.', 401);
  }
  return createSession(user.id);
}

// Створює або змінює акаунт лікаря чи пацієнта. Порожній пароль залишає старий.
function accountInput(body, userId = null) {
  const login = String(body.login || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!/^[\p{L}\p{N}._-]{3,30}$/u.test(login)) fail('Логін: 3–30 символів (літери, цифри, . _ -).');
  if (db.prepare('SELECT id FROM users WHERE login = ? AND id IS NOT ?').get(login, userId)) fail('Такий логін уже зайнятий.');
  if ((!userId || password) && (password.length < 6 || password.length > 200)) fail('Пароль має містити щонайменше 6 символів.');
  return { login, password };
}

function accountOf(column, id) {
  return db.prepare(`SELECT id FROM users WHERE ${column} = ?`).get(id)?.id ?? null;
}

function updateAccount(userId, { login, password }, name) {
  db.prepare('UPDATE users SET login = ?, name = ? WHERE id = ?').run(login, name, userId);
  if (!password) return;
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hashPassword(password, salt), userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

function findDoctor(id) {
  const doctor = find('doctors', id);
  if (doctor.deleted) fail('Лікаря видалено.');
  return doctor;
}

// Історія прийомів лишається, майбутні записи скасовуються.
function removeDoctor(id) {
  findDoctor(id);
  db.prepare("UPDATE appointments SET status = 'Скасовано' WHERE doctor_id = ? AND date >= ? AND status IN ('Заплановано', 'Підтверджено')")
    .run(id, localDay(new Date()));
  db.prepare("UPDATE requests SET doctor_id = NULL WHERE doctor_id = ? AND status = 'Нова'").run(id);
  db.prepare('DELETE FROM users WHERE doctor_id = ?').run(id);
  db.prepare('UPDATE doctors SET deleted = 1 WHERE id = ?').run(id);
}

function removePatient(id) {
  find('patients', id);
  ['admissions', 'appointments', 'requests'].forEach(t => db.prepare(`DELETE FROM ${t} WHERE patient_id = ?`).run(id));
  db.prepare('DELETE FROM users WHERE patient_id = ?').run(id);
  db.prepare('DELETE FROM patients WHERE id = ?').run(id);
}

function action(user, pathname, body) {
  if (pathname === '/api/requests') {
    need(user, ['patient', 'admin']);
    const patient = user.role === 'patient' ? user.patient_id : find('patients', number(body.patient_id)).id;
    if (!body.doctor_id) fail('Оберіть лікаря.');
    const doctor = number(body.doctor_id);
    const date = body.date || null;
    const time = body.time || null;
    if (date && date < localDay(new Date())) fail('Дата вже минула.');
    findDoctor(doctor);
    if (time && !/^([01]\d|2[0-3]):(00|30)$/.test(time)) fail('Оберіть час із кроком 30 хвилин.');
    db.prepare('INSERT INTO requests (patient_id, doctor_id, date, time, note, status) VALUES (?, ?, ?, ?, ?, ?)')
      .run(patient, doctor, date, time, '', 'Нова');
  } else if (pathname === '/api/requests/reject') {
    need(user, OFFICE);
    db.prepare("UPDATE requests SET status = 'Відхилено' WHERE id = ? AND status = 'Нова'").run(number(body.id));
  } else if (pathname === '/api/appointments') {
    const own = body.id ? number(body.id) : null;
    need(user, own || body.request_id ? OFFICE : STAFF);
    const patientId = number(body.patient_id);
    const doctorId = number(body.doctor_id);
    const date = text(body, 'date');
    const time = text(body, 'time');
    const status = body.status || 'Заплановано';
    if (user.role === 'doctor' && doctorId !== user.doctor_id) fail('Лікар створює записи лише до себе.', 403);
    if (!STATUSES.includes(status)) fail('Невідомий статус.');
    find('patients', patientId);
    find('doctors', doctorId);
    const old = own ? find('appointments', own) : null;
    checkStay(old, status, patientId);
    const moved = !old || old.status === 'Скасовано' || old.doctor_id !== doctorId || old.date !== date || old.time !== time;
    if (status !== 'Скасовано' && moved) checkSlot(doctorId, date, time, own);
    if (old) {
      db.prepare('UPDATE appointments SET patient_id = ?, doctor_id = ?, date = ?, time = ?, status = ? WHERE id = ?')
        .run(patientId, doctorId, date, time, status, own);
    } else {
      db.prepare('INSERT INTO appointments (patient_id, doctor_id, date, time, status) VALUES (?, ?, ?, ?, ?)')
        .run(patientId, doctorId, date, time, status);
    }
    if (body.request_id) {
      const requestId = number(body.request_id);
      const request = db.prepare("SELECT * FROM requests WHERE id = ? AND patient_id = ? AND status = 'Нова'")
        .get(requestId, patientId);
      if (!request) fail('Заявку вже оброблено.');
      db.prepare("UPDATE requests SET status = 'Оброблено' WHERE id = ?").run(requestId);
    }
  } else if (pathname === '/api/appointments/cancel') {
    need(user, OFFICE);
    const a = find('appointments', number(body.id));
    checkStay(a, 'Скасовано', a.patient_id);
    db.prepare("UPDATE appointments SET status = 'Скасовано' WHERE id = ?").run(a.id);
  } else if (pathname === '/api/appointments/medical') {
    need(user, ['doctor', 'admin']);
    const id = number(body.id);
    const a = find('appointments', id);
    if (user.role === 'doctor' && a.doctor_id !== user.doctor_id) fail('Запис належить іншому лікарю.', 403);
    const diagnosis = String(body.diagnosis || '').trim().slice(0, 1000);
    const treatment = String(body.treatment || '').trim().slice(0, 2000);
    const status = String(body.status || a.status);
    if (!STATUSES.includes(status)) fail('Невідомий статус.');
    const stay = stayOf(id);
    if (stay ? !['На стаціонарі', 'Виписано'].includes(status) : ['На стаціонарі', 'Виписано'].includes(status) && status !== a.status) {
      fail(stay ? 'Пацієнт лежить у палаті: залиште його на стаціонарі або випишіть.' : 'Цей статус встановлюється лише через стаціонар.');
    }
    const closed = status === 'Завершено' || status === 'Виписано';
    if (closed && !diagnosis) fail('Вкажіть діагноз.');
    if (a.status === 'Скасовано' && status !== 'Скасовано') checkSlot(a.doctor_id, a.date, a.time, id);
    db.prepare('UPDATE appointments SET diagnosis = ?, treatment = ?, status = ?, closed_at = ? WHERE id = ?')
      .run(diagnosis, treatment, status, closed ? new Date().toISOString() : '', id);
    const active = db.prepare('SELECT * FROM admissions WHERE patient_id = ? AND discharged_at IS NULL').get(a.patient_id);
    if (status === 'Виписано' && stay) {
      db.prepare('UPDATE admissions SET discharged_at = ? WHERE id = ?').run(new Date().toISOString(), stay.id);
    }
    if ((status === 'Виписано' && stay) || (status === 'Завершено' && !active)) {
      db.prepare('UPDATE patients SET status = ? WHERE id = ?').run(status === 'Виписано' ? 'Виписано' : 'Амбулаторно', a.patient_id);
    }
  } else if (pathname === '/api/admissions') {
    need(user, ['doctor', 'admin']);
    const patientId = number(body.patient_id);
    const wardId = number(body.ward_id);
    const doctorId = user.role === 'doctor' ? user.doctor_id : number(body.doctor_id);
    const ward = db.prepare(`${WARDS} WHERE w.id = ?`).get(wardId) || fail('Палату не знайдено.');
    if (ward.occupied >= ward.capacity) fail('У палаті немає вільних місць.');
    const active = db.prepare("SELECT id FROM admissions WHERE patient_id = ? AND discharged_at IS NULL").get(patientId);
    if (active) fail('Пацієнт уже перебуває на стаціонарі.');
    const appointmentId = body.appointment_id ? number(body.appointment_id) : null;
    const now = new Date().toISOString();
    db.prepare('INSERT INTO admissions (patient_id, doctor_id, ward_id, appointment_id, admitted_at) VALUES (?, ?, ?, ?, ?)')
      .run(patientId, doctorId, wardId, appointmentId, now);
    db.prepare("UPDATE patients SET status = 'На стаціонарі' WHERE id = ?").run(patientId);
    if (appointmentId) db.prepare("UPDATE appointments SET ward_id = ?, status = 'На стаціонарі' WHERE id = ?").run(wardId, appointmentId);
  } else if (pathname === '/api/admissions/discharge') {
    need(user, ['doctor', 'admin']);
    const id = number(body.id);
    const admission = find('admissions', id);
    if (user.role === 'doctor' && admission.doctor_id !== user.doctor_id) fail('Недостатньо прав.', 403);
    if (admission.discharged_at) fail('Пацієнта вже виписано.');
    const diagnosis = String(body.diagnosis || '').trim().slice(0, 1000);
    const treatment = String(body.treatment || '').trim().slice(0, 2000);
    if (!diagnosis || !treatment) fail('Для виписки вкажіть діагноз і лікування.');
    const now = new Date().toISOString();
    db.prepare('UPDATE admissions SET discharged_at = ? WHERE id = ?').run(now, id);
    db.prepare("UPDATE patients SET status = 'Виписано', diagnosis = ? WHERE id = ?").run(diagnosis, admission.patient_id);
    if (admission.appointment_id) db.prepare("UPDATE appointments SET status = 'Виписано', diagnosis = ?, treatment = ?, closed_at = ? WHERE id = ?")
      .run(diagnosis, treatment, now, admission.appointment_id);
  } else if (pathname === '/api/patients') {
    need(user, OFFICE);
    const name = text(body, 'name');
    const account = accountInput(body);
    const result = db.prepare('INSERT INTO patients (name, age, phone, diagnosis, status) VALUES (?, ?, ?, ?, ?)')
      .run(name, number(body.age), text(body, 'phone'), 'Діагноз не встановлено', 'Амбулаторно');
    db.prepare('UPDATE patients SET birth_date = ?, address = ? WHERE id = ?')
      .run(String(body.birth_date || '').trim(), String(body.address || '').trim().slice(0, 300), result.lastInsertRowid);
    makeUser(account.login, account.password, 'patient', name, result.lastInsertRowid);
  } else if (pathname === '/api/patients/account') {
    need(user, OFFICE);
    const patient = find('patients', number(body.id));
    const userId = accountOf('patient_id', patient.id);
    const account = accountInput(body, userId);
    if (userId) updateAccount(userId, account, patient.name);
    else makeUser(account.login, account.password, 'patient', patient.name, patient.id);
  } else if (pathname === '/api/staff') {
    need(user, ['admin']);
    if (!['admin', 'registry'].includes(body.role)) fail('Невідома роль.');
    const name = text(body, 'name');
    const account = accountInput(body);
    makeUser(account.login, account.password, body.role, name);
  } else if (pathname === '/api/staff/delete') {
    need(user, ['admin']);
    const target = find('users', number(body.id));
    if (target.id === user.id) fail('Не можна видалити власний акаунт.');
    if (target.role === 'patient') fail('Це акаунт пацієнта.');
    if (target.doctor_id) removeDoctor(target.doctor_id);
    else db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
  } else if (pathname === '/api/doctors') {
    need(user, ['admin']);
    const workStart = text(body, 'work_start');
    const workEnd = text(body, 'work_end');
    const workDays = text(body, 'work_days').replace(/ /g, '');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(workStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(workEnd) ||
        workStart >= workEnd || !workDays.split(',').every(d => /^[1-7]$/.test(d))) {
      fail('Перевірте робочі дні та години.');
    }
    const name = text(body, 'name');
    const fields = [name, text(body, 'specialty'), text(body, 'office'), workDays, workStart, workEnd];
    const id = body.id ? findDoctor(number(body.id)).id : null;
    const userId = id ? accountOf('doctor_id', id) : null;
    const account = accountInput(body, userId);
    let doctorId = id;
    if (id) {
      db.prepare('UPDATE doctors SET name = ?, specialty = ?, office = ?, work_days = ?, work_start = ?, work_end = ? WHERE id = ?')
        .run(...fields, id);
    } else {
      doctorId = db.prepare('INSERT INTO doctors (name, specialty, office, work_days, work_start, work_end) VALUES (?, ?, ?, ?, ?, ?)')
        .run(...fields).lastInsertRowid;
    }
    if (userId) updateAccount(userId, account, name);
    else makeUser(account.login, account.password, 'doctor', name, null, doctorId);
  } else if (pathname === '/api/wards') {
    need(user, ['admin']);
    const capacity = number(body.capacity);
    db.prepare('INSERT INTO wards (name, capacity, occupied) VALUES (?, ?, 0)').run(text(body, 'name'), capacity);
  } else if (pathname === '/api/delete') {
    const kind = body.type;
    if (!['patients', 'doctors', 'wards'].includes(kind)) fail('Невідомий тип.');
    need(user, ['admin']);
    const id = number(body.id);
    if (kind === 'patients') removePatient(id);
    else if (kind === 'doctors') removeDoctor(id);
    else db.prepare('DELETE FROM wards WHERE id = ?').run(id);
  } else {
    fail('Не знайдено.', 404);
  }
  return {};
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(part => {
    const index = part.indexOf('=');
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))];
  }).filter(pair => pair[0]));
}

function cookieHeader(token) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) fail('Запит занадто великий.', 413);
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { fail('Некоректний JSON.'); }
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      const user = currentUser(req);
      if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state(user));
      if (req.method === 'GET' && url.pathname === '/api/schedule') return sendJson(res, 200, schedule(user, url.searchParams.get('date') || ''));
      if (req.method === 'GET' && url.pathname === '/api/calendar') return sendJson(res, 200, calendar(user, number(url.searchParams.get('doctor_id')), url.searchParams.get('from') || ''));
      if (req.method !== 'POST') fail('Метод не підтримується.', 405);
      const body = await readJson(req);
      if (url.pathname === '/api/login') {
        const token = login(body);
        res.setHeader('Set-Cookie', cookieHeader(token));
        return sendJson(res, 200, {});
      }
      if (url.pathname === '/api/logout') {
        const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
        if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
        res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
        return sendJson(res, 200, {});
      }
      return sendJson(res, 200, action(user, url.pathname, body));
    }

    let relative = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    relative = relative.replace(/^\/+/, '');
    const file = path.resolve(ROOT, relative);
    if (file !== path.join(ROOT, 'index.html') && !file.startsWith(path.join(ROOT, 'assets') + path.sep)) fail('Файл не знайдено.', 404);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail('Файл не знайдено.', 404);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.status ? error.message : 'Внутрішня помилка сервера.' });
  }
});

server.listen(PORT, () => {
  console.log(`МедКабінет запущено: http://localhost:${PORT}`);
});
