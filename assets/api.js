'use strict';

if (location.protocol === 'file:') {
  location.replace('http://localhost:3000');
}

window.api = async function api(path, body) {
  const options = { credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('Не вдалося з’єднатися з сервером. Запустіть node server.js і відкрийте http://localhost:3000.');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Сервер повернув некоректну відповідь.');
  }
  if (!response.ok) throw new Error(data.error || `Помилка сервера (${response.status}).`);
  return data;
};
