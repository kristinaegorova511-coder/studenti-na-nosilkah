# МедКабінет

Запуск серверної версії:

```powershell
node server.js
```

Сайт буде доступний на `http://localhost:3000`. База SQLite створюється автоматично у `data/medcabinet.db`.

Демо-логіни:

- `admin` / `admin123`
- `registry` / `registry123`
- `doctor` / `doctor123`
- `patient` / `patient123`

Додаткові: `doctor2`, `doctor3` / `doctor123`; `patient2`–`patient4` / `patient123`.

Приклади даних створюються лише для порожньої бази. Щоб отримати їх у вже наявній, зупиніть сервер і видаліть `data/medcabinet.db` (усі внесені дані буде втрачено).
