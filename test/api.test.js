const test = require('node:test');
const assert = require('node:assert/strict');
const fsp = require('node:fs').promises;
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function withServer(options, run) {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vinted-assistant-'));
  const server = createApp({ dataDir, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    await run(base, dataDir);
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await fsp.rm(dataDir, { recursive: true, force: true });
  }
}

async function request(base, route, options = {}) {
  const response = await fetch(`${base}${route}`, options);
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { response, body };
}

function jsonOptions(method, payload, cookie) {
  return {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {})
    },
    body: JSON.stringify(payload)
  };
}

test('sert lapplication et gère le cycle complet dun article', async () => {
  await withServer({}, async (base) => {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /Vinted Assistant/);
    assert.match(html, /id="cameraInput" class="file-input"/);
    assert.match(html, /id="photoInput" class="file-input"/);
    assert.doesNotMatch(html, /id="cameraInput"[^>]*hidden/);
    assert.doesNotMatch(html, /id="photoInput"[^>]*hidden/);

    const script = await (await fetch(`${base}/app.js`)).text();
    assert.doesNotMatch(script, /crypto\.randomUUID/);

    const health = await request(base, '/api/health');
    assert.equal(health.response.status, 200);
    assert.deepEqual(health.body, { ok: true });

    const payload = {
      title: 'Sweat Nike',
      description: 'Sweat en très bon état',
      category: 'Sweats et pulls',
      subcategory: 'Sweat à capuche',
      gender: 'homme',
      size: 'L',
      brand: 'Nike',
      condition: 'Très bon état',
      colors: 'Noir',
      pattern: 'Uni',
      material: 'Coton',
      price: 25.5,
      ready: true,
      notes: 'Emballage d’origine',
      photos: [{ dataUrl: PNG_DATA_URL }]
    };

    const created = await request(base, '/api/items', jsonOptions('POST', payload));
    assert.equal(created.response.status, 201);
    assert.equal(created.body.title, 'Sweat Nike');
    assert.equal(created.body.price, 25.5);
    assert.equal(created.body.photos.length, 1);
    const item = created.body;

    const photo = await fetch(`${base}${item.photos[0].url}`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');

    const list = await request(base, '/api/items');
    assert.equal(list.response.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].id, item.id);

    const updated = await request(base, `/api/items/${item.id}`, jsonOptions('PUT', {
      ...payload,
      title: 'Sweat Nike révisé',
      price: 27,
      photos: [{ id: item.photos[0].id }]
    }));
    assert.equal(updated.response.status, 200);
    assert.equal(updated.body.title, 'Sweat Nike révisé');
    assert.equal(updated.body.createdAt, item.createdAt);
    assert.equal(updated.body.photos.length, 1);

    const csv = await request(base, '/api/export.csv');
    assert.equal(csv.response.status, 200);
    assert.match(csv.response.headers.get('content-type'), /text\/csv/);
    assert.match(csv.body, /Sweat Nike révisé/);
    assert.match(csv.body, /Nike/);

    const json = await request(base, '/api/export.json');
    assert.equal(json.response.status, 200);
    assert.equal(json.body.length, 1);
    assert.match(json.body[0].photos[0].url, /^http:\/\//);

    const removed = await request(base, `/api/items/${item.id}`, { method: 'DELETE' });
    assert.equal(removed.response.status, 200);

    const afterDelete = await request(base, '/api/items');
    assert.equal(afterDelete.body.length, 0);
    const deletedPhoto = await fetch(`${base}${item.photos[0].url}`);
    assert.equal(deletedPhoto.status, 404);
  });
});

test('refuse les articles invalides', async () => {
  await withServer({}, async (base) => {
    const missingTitle = await request(base, '/api/items', jsonOptions('POST', { title: '', price: 10 }));
    assert.equal(missingTitle.response.status, 400);

    const negativePrice = await request(base, '/api/items', jsonOptions('POST', { title: 'Test', price: -2 }));
    assert.equal(negativePrice.response.status, 400);

    const tooManyPhotos = await request(base, '/api/items', jsonOptions('POST', {
      title: 'Test',
      price: 10,
      photos: Array.from({ length: 9 }, () => ({ dataUrl: PNG_DATA_URL }))
    }));
    assert.equal(tooManyPhotos.response.status, 400);

    const list = await request(base, '/api/items');
    assert.equal(list.body.length, 0);
  });
});

test('accepte les photos HEIC envoyées par iPhone', async () => {
  await withServer({}, async (base) => {
    const created = await request(base, '/api/items', jsonOptions('POST', {
      title: 'Photo iPhone',
      price: 10,
      photos: [{ dataUrl: 'data:image/heic;base64,aGVpYw==' }]
    }));
    assert.equal(created.response.status, 201);
    assert.match(created.body.photos[0].url, /\.heic$/);

    const photo = await fetch(`${base}${created.body.photos[0].url}`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/heic');
  });
});

test('protège les données avec le code daccès', async () => {
  await withServer({ accessCode: 'secret-test' }, async (base) => {
    const config = await request(base, '/api/config');
    assert.equal(config.body.authRequired, true);

    const unauthorized = await request(base, '/api/items');
    assert.equal(unauthorized.response.status, 401);

    const wrongCode = await request(base, '/api/login', jsonOptions('POST', { code: 'wrong' }));
    assert.equal(wrongCode.response.status, 401);

    const login = await request(base, '/api/login', jsonOptions('POST', { code: 'secret-test' }));
    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.get('set-cookie').split(';')[0];

    const created = await request(base, '/api/items', jsonOptions('POST', {
      title: 'Article privé',
      price: 12,
      photos: [{ dataUrl: PNG_DATA_URL }]
    }, cookie));
    assert.equal(created.response.status, 201);

    const list = await request(base, '/api/items', { headers: { Cookie: cookie } });
    assert.equal(list.response.status, 200);
    assert.equal(list.body.length, 1);

    const photoUrl = created.body.photos[0].url;
    const photoWithoutCookie = await fetch(`${base}${photoUrl}`);
    assert.equal(photoWithoutCookie.status, 401);
    const photoWithCookie = await fetch(`${base}${photoUrl}`, { headers: { Cookie: cookie } });
    assert.equal(photoWithCookie.status, 200);
  });
});
