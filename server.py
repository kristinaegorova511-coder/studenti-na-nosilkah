#!/usr/bin/env python3
"""МедКабінет: сервер (лише стандартна бібліотека Python 3.8+) та база SQLite."""
import hashlib, hmac, json, os, secrets, sqlite3, sys
from datetime import date, datetime, timedelta
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
DB = os.environ.get('MEDCAB_DB', os.path.join(ROOT, 'medcabinet.db'))
SLOT = 30
SESSIONS = {}
STAFF, OFFICE = ('admin', 'registry', 'doctor'), ('admin', 'registry')
STATUSES = ('Заплановано', 'Підтверджено', 'Завершено', 'Скасовано')
FILES = {'/': ('index.html', 'text/html'), '/index.html': ('index.html', 'text/html'),
         '/assets/app.js': ('assets/app.js', 'text/javascript'),
         '/assets/style.css': ('assets/style.css', 'text/css'),
         '/assets/chevron.svg': ('assets/chevron.svg', 'image/svg+xml')}

SCHEMA = """
CREATE TABLE IF NOT EXISTS patients(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  age INTEGER, phone TEXT, diagnosis TEXT, status TEXT);
CREATE TABLE IF NOT EXISTS doctors(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  specialty TEXT, office TEXT, work_days TEXT NOT NULL, work_start TEXT NOT NULL, work_end TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(login TEXT PRIMARY KEY, salt BLOB, hash BLOB, role TEXT, name TEXT,
  patient_id INTEGER REFERENCES patients(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id), doctor_id INTEGER NOT NULL REFERENCES doctors(id),
  date TEXT NOT NULL, time TEXT NOT NULL, status TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS busy_slot ON appointments(doctor_id, date, time) WHERE status <> 'Скасовано';
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id INTEGER REFERENCES doctors(id) ON DELETE SET NULL,
  date TEXT, time TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'Нова');
CREATE TABLE IF NOT EXISTS wards(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, capacity INTEGER, occupied INTEGER);
"""

class Fail(Exception):
    def __init__(self, message, code=400):
        super().__init__(message); self.code = code

def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys = ON')
    return db

def rows(db, sql, *args):
    return [dict(r) for r in db.execute(sql, args)]

def pw_hash(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.encode(), salt, 200_000)

def add_user(db, login, password, role, name, patient_id=None):
    salt = secrets.token_bytes(16)
    db.execute('INSERT INTO users VALUES(?,?,?,?,?,?)', (login, salt, pw_hash(password, salt), role, name, patient_id))

def init():
    db = connect()
    with db:
        db.executescript(SCHEMA)
        if not rows(db, 'SELECT 1 FROM users'):
            db.executemany('INSERT INTO patients(name,age,phone,diagnosis,status) VALUES(?,?,?,?,?)', [
                ('Олена Коваль', 34, '+380 67 123 45 67', 'Гострий бронхіт', 'На лікуванні'),
                ('Іван Петренко', 58, '+380 50 321 65 43', 'Гіпертонія', 'Амбулаторно'),
                ('Марія Савченко', 27, '+380 63 555 44 33', 'Планове обстеження', 'Виписано')])
            db.executemany('INSERT INTO doctors(name,specialty,office,work_days,work_start,work_end) VALUES(?,?,?,?,?,?)', [
                ('Др. Андрій Мороз', 'Терапевт', 'Кабінет 201', '1,2,3,4,5', '09:00', '17:00'),
                ('Др. Софія Романюк', 'Кардіолог', 'Кабінет 305', '1,2,3,4,5', '10:00', '18:00'),
                ('Др. Максим Лисенко', 'Невролог', 'Кабінет 408', '1,2,3,4,5', '08:00', '14:00')])
            today = date.today().isoformat()
            db.executemany('INSERT INTO appointments(patient_id,doctor_id,date,time,status) VALUES(?,?,?,?,?)', [
                (1, 1, today, '09:00', 'Заплановано'), (2, 2, today, '11:30', 'Підтверджено'),
                (3, 3, today, '10:00', 'Завершено')])
            db.executemany('INSERT INTO wards(name,capacity,occupied) VALUES(?,?,?)', [
                ('Терапія · Палата 12', 4, 3), ('Кардіологія · Палата 5', 2, 2), ('Неврологія · Палата 8', 3, 1)])
            add_user(db, 'admin', 'admin123', 'admin', 'Адміністратор системи')
            add_user(db, 'registry', 'registry123', 'registry', 'Реєстратор')
            add_user(db, 'doctor', 'doctor123', 'doctor', 'Лікар-терапевт')
            add_user(db, 'patient', 'patient123', 'patient', 'Олена Коваль', 1)
    db.close()

def slots(doctor, day):
    try: d = date.fromisoformat(day)
    except (ValueError, TypeError): raise Fail('Некоректна дата.')
    if str(d.isoweekday()) not in doctor['work_days'].split(','):
        return []
    t, end = (datetime.strptime(doctor[k], '%H:%M') for k in ('work_start', 'work_end'))
    out = []
    while t + timedelta(minutes=SLOT) <= end:
        out.append(t.strftime('%H:%M')); t += timedelta(minutes=SLOT)
    return out

def find(db, table, key):
    r = rows(db, f'SELECT * FROM {table} WHERE id=?', key)
    if not r: raise Fail('Запис не знайдено.', 404)
    return r[0]

def check_slot(db, doctor_id, day, time, own_id=None):
    doctor = find(db, 'doctors', doctor_id)
    if time not in slots(doctor, day):
        raise Fail('Лікар не працює в цей день або час.')
    if f'{day} {time}' < datetime.now().strftime('%Y-%m-%d %H:%M'):
        raise Fail('Цей час уже минув.')
    if rows(db, "SELECT 1 FROM appointments WHERE doctor_id=? AND date=? AND time=? AND status<>'Скасовано' AND id IS NOT ?",
            doctor_id, day, time, own_id):
        raise Fail('Цей час уже зайнятий.')

APPT = ('SELECT a.*, p.name patient, d.name doctor FROM appointments a '
        'JOIN patients p ON p.id=a.patient_id JOIN doctors d ON d.id=a.doctor_id ')
REQ = ('SELECT r.*, p.name patient, d.name doctor FROM requests r JOIN patients p ON p.id=r.patient_id '
       'LEFT JOIN doctors d ON d.id=r.doctor_id ')

def state(db, user):
    out = {'user': user, 'doctors': rows(db, 'SELECT * FROM doctors ORDER BY id'),
           'patients': [], 'wards': [], 'appointments': [], 'requests': []}
    if not user: return out
    if user['role'] == 'patient':
        pid = user['patient_id']
        out['appointments'] = rows(db, APPT + 'WHERE a.patient_id=? ORDER BY date,time', pid)
        out['requests'] = rows(db, REQ + 'WHERE r.patient_id=? ORDER BY r.id DESC', pid)
    else:
        out['patients'] = rows(db, 'SELECT * FROM patients ORDER BY id')
        out['wards'] = rows(db, 'SELECT * FROM wards ORDER BY id')
        out['appointments'] = rows(db, APPT + 'ORDER BY date,time')
        if user['role'] in OFFICE:
            out['requests'] = rows(db, REQ + 'ORDER BY r.id DESC')
    return out

def schedule(db, user, day):
    busy = {(a['doctor_id'], a['time']): a for a in rows(db, APPT + "WHERE date=? AND a.status<>'Скасовано'", day)}
    out = []
    for d in rows(db, 'SELECT * FROM doctors ORDER BY id'):
        cells = {}
        for t in slots(d, day):
            a = busy.get((d['id'], t))
            cell = {'busy': bool(a)}
            if a and user['role'] != 'patient':  # пацієнт не бачить чужих даних
                cell.update(id=a['id'], patient=a['patient'])
            cells[t] = cell
        out.append({'id': d['id'], 'name': d['name'], 'cells': cells})
    return out

def need(user, roles):
    if not user: raise Fail('Увійдіть у кабінет.', 401)
    if user['role'] not in roles: raise Fail('Недостатньо прав.', 403)

def text(body, key):
    value = str(body.get(key) or '').strip()
    if not value: raise Fail('Заповніть усі обов’язкові поля.')
    return value[:200]

def number(value):
    try: n = int(value)
    except (ValueError, TypeError): raise Fail('Потрібне число.')
    if n < 0: raise Fail('Число не може бути від’ємним.')
    return n

def action(db, user, path, b):
    if path == '/api/requests':
        need(user, ('patient',))
        doctor = number(b['doctor_id']) if b.get('doctor_id') else None
        day, time = b.get('date') or None, b.get('time') or None
        if day and day < date.today().isoformat(): raise Fail('Дата вже минула.')
        if doctor:
            find(db, 'doctors', doctor)
            if day and time: check_slot(db, doctor, day, time)
        db.execute('INSERT INTO requests(patient_id,doctor_id,date,time,note) VALUES(?,?,?,?,?)',
                   (user['patient_id'], doctor, day, time, str(b.get('note') or '')[:500]))
    elif path == '/api/requests/reject':
        need(user, OFFICE)
        db.execute("UPDATE requests SET status='Відхилено' WHERE id=? AND status='Нова'", (number(b.get('id')),))
    elif path == '/api/appointments':
        own = number(b['id']) if b.get('id') else None
        need(user, OFFICE if own or b.get('request_id') else STAFF)
        pid, did = number(b.get('patient_id')), number(b.get('doctor_id'))
        day, time, status = text(b, 'date'), text(b, 'time'), b.get('status') or 'Заплановано'
        if status not in STATUSES: raise Fail('Невідомий статус.')
        find(db, 'patients', pid)
        old = find(db, 'appointments', own) if own else None
        moved = not old or old['status'] == 'Скасовано' or (old['doctor_id'], old['date'], old['time']) != (did, day, time)
        if status != 'Скасовано' and moved: check_slot(db, did, day, time, own)
        values = (pid, did, day, time, status)
        if own:
            db.execute('UPDATE appointments SET patient_id=?,doctor_id=?,date=?,time=?,status=? WHERE id=?', values + (own,))
        else:
            db.execute('INSERT INTO appointments(patient_id,doctor_id,date,time,status) VALUES(?,?,?,?,?)', values)
        if b.get('request_id'):
            done = db.execute("UPDATE requests SET status='Оброблено' WHERE id=? AND patient_id=? AND status='Нова'",
                              (number(b['request_id']), pid))
            if not done.rowcount: raise Fail('Заявку вже оброблено.')
    elif path == '/api/appointments/cancel':
        need(user, OFFICE)
        db.execute("UPDATE appointments SET status='Скасовано' WHERE id=?", (number(b.get('id')),))
    elif path == '/api/patients':
        need(user, OFFICE)
        name = text(b, 'name')
        pid = db.execute('INSERT INTO patients(name,age,phone,diagnosis,status) VALUES(?,?,?,?,?)',
                         (name, number(b.get('age')), text(b, 'phone'), text(b, 'diagnosis'), text(b, 'status'))).lastrowid
        login, password = f'p-{pid:05d}', secrets.token_urlsafe(6)
        add_user(db, login, password, 'patient', name, pid)
        return {'message': f'Пацієнта додано. Логін: {login} · Пароль: {password} (запишіть, пароль показується лише раз).'}
    elif path == '/api/doctors':
        need(user, ('admin',))
        start, end, days = text(b, 'work_start'), text(b, 'work_end'), text(b, 'work_days').replace(' ', '')
        try: ok = datetime.strptime(start, '%H:%M') < datetime.strptime(end, '%H:%M')
        except ValueError: ok = False
        if not ok or not set(days.split(',')) <= set('1234567'): raise Fail('Перевірте робочі дні та години.')
        db.execute('INSERT INTO doctors(name,specialty,office,work_days,work_start,work_end) VALUES(?,?,?,?,?,?)',
                   (text(b, 'name'), text(b, 'specialty'), text(b, 'office'), days, start, end))
    elif path == '/api/wards':
        need(user, ('admin',))
        capacity, occupied = number(b.get('capacity')), number(b.get('occupied'))
        if occupied > capacity: raise Fail('Зайнято більше, ніж місць у палаті.')
        db.execute('INSERT INTO wards(name,capacity,occupied) VALUES(?,?,?)', (text(b, 'name'), capacity, occupied))
    elif path == '/api/delete':
        kind = b.get('type')
        if kind not in ('patients', 'doctors', 'wards'): raise Fail('Невідомий тип.')
        need(user, OFFICE if kind == 'patients' else ('admin',))
        db.execute(f'DELETE FROM {kind} WHERE id=?', (number(b.get('id')),))
    else:
        raise Fail('Не знайдено.', 404)
    return {}

class Handler(BaseHTTPRequestHandler):
    def send(self, code, data, kind='application/json', cookie=None):
        body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', kind + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        if cookie: self.send_header('Set-Cookie', cookie)
        self.end_headers()
        self.wfile.write(body)

    def token(self):
        c = SimpleCookie(self.headers.get('Cookie', ''))
        return c['sid'].value if 'sid' in c else None

    def user(self, db):
        login = SESSIONS.get(self.token())
        r = rows(db, 'SELECT login,role,name,patient_id FROM users WHERE login=?', login)
        return r[0] if r else None

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in FILES:
            name, kind = FILES[url.path]
            with open(os.path.join(ROOT, name), 'rb') as f:
                return self.send(200, f.read(), kind)
        db = connect()
        try:
            user = self.user(db)
            if url.path == '/api/state':
                self.send(200, state(db, user))
            elif url.path == '/api/schedule':
                need(user, STAFF + ('patient',))
                self.send(200, schedule(db, user, parse_qs(url.query).get('date', [''])[0]))
            else:
                self.send(404, {'error': 'Не знайдено.'})
        except Fail as e:
            self.send(e.code, {'error': str(e)})
        finally:
            db.close()

    def do_POST(self):
        db = connect()
        try:
            if not self.headers.get('Content-Type', '').startswith('application/json'):
                raise Fail('Очікується JSON.', 415)
            size = int(self.headers.get('Content-Length') or 0)
            if not 0 <= size <= 20_000: raise Fail('Завеликий запит.', 413)
            b = json.loads(self.rfile.read(size) or b'{}')
            if self.path == '/api/login':
                r = rows(db, 'SELECT * FROM users WHERE login=?', str(b.get('login', '')).strip().lower())
                if not r or not hmac.compare_digest(r[0]['hash'], pw_hash(str(b.get('password', '')), r[0]['salt'])):
                    raise Fail('Невірний логін або пароль.', 401)
                sid = secrets.token_urlsafe(32)
                SESSIONS[sid] = r[0]['login']
                return self.send(200, {}, cookie=f'sid={sid}; Path=/; HttpOnly; SameSite=Strict')
            if self.path == '/api/logout':
                SESSIONS.pop(self.token(), None)
                return self.send(200, {}, cookie='sid=; Path=/; Max-Age=0')
            with db:  # транзакція
                result = action(db, self.user(db), self.path, b)
            self.send(200, result)
        except Fail as e:
            self.send(e.code, {'error': str(e)})
        except sqlite3.IntegrityError:
            self.send(409, {'error': 'Дію відхилено: час зайнятий або запис має пов’язані прийоми.'})
        except (ValueError, KeyError, AttributeError):
            self.send(400, {'error': 'Некоректний запит.'})
        finally:
            db.close()

if __name__ == '__main__':
    init()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    print(f'МедКабінет: http://127.0.0.1:{port}')
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
