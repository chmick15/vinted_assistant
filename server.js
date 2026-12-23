const http = require('node:http');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY_BYTES = 50 * 1024 * 1024;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const MAX_PHOTOS = 8;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PHOTO_NAME_PATTERN = /^[0-9a-f-]+\.(jpg|png|webp|heic|heif|avif)$/i;
const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif'
};
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif'
};

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw httpError(413, 'Requête trop volumineuse.');
    chunks.push(chunk);
  }

  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'JSON invalide.');
  }
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return cookies;
}

function contentTypeFor(filePath) {
  return CONTENT_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

async function sendFile(req, res, filePath, cacheControl = 'no-cache') {
  let stat;
  let data;
  try {
    stat = await fsp.stat(filePath);
    if (!stat.isFile()) throw httpError(404, 'Fichier introuvable.');
    data = await fsp.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') throw httpError(404, 'Fichier introuvable.');
    throw error;
  }

  res.writeHead(200, {
    'Content-Type': contentTypeFor(filePath),
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function createStore(dataDir) {
  const itemsDir = path.join(dataDir, 'items');
  const photosDir = path.join(dataDir, 'photos');

  function init() {
    fs.mkdirSync(itemsDir, { recursive: true });
    fs.mkdirSync(photosDir, { recursive: true });
  }

  async function listItems() {
    const files = await fsp.readdir(itemsDir);
    const items = [];
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const content = await fsp.readFile(path.join(itemsDir, file), 'utf8');
      items.push(JSON.parse(content));
    }
    return items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async function getItem(id) {
    if (!UUID_PATTERN.test(id)) return null;
    try {
      const content = await fsp.readFile(path.join(itemsDir, `${id}.json`), 'utf8');
      return JSON.parse(content);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function writeItem(item) {
    const target = path.join(itemsDir, `${item.id}.json`);
    const temporary = path.join(itemsDir, `.${item.id}.${crypto.randomUUID()}.tmp`);
    await fsp.writeFile(temporary, JSON.stringify(item, null, 2), 'utf8');
    await fsp.rename(temporary, target);
  }

  async function savePhoto(itemId, dataUrl) {
    if (typeof dataUrl !== 'string') throw httpError(400, 'Photo invalide.');
    const match = /^data:(image\/(?:jpeg|png|webp|heic|heif|avif));base64,(.+)$/s.exec(dataUrl);
    if (!match) throw httpError(400, 'Format de photo non pris en charge. Utilise JPEG, PNG, WebP, HEIC ou AVIF.');

    const buffer = Buffer.from(match[2], 'base64');
    if (!buffer.length) throw httpError(400, 'Photo vide.');
    if (buffer.length > MAX_PHOTO_BYTES) throw httpError(413, 'Une photo dépasse 12 Mo.');

    const id = crypto.randomUUID();
    const filename = `${id}.${MIME_EXTENSIONS[match[1]]}`;
    const directory = path.join(photosDir, itemId);
    await fsp.mkdir(directory, { recursive: true });
    await fsp.writeFile(path.join(directory, filename), buffer);
    return { id, url: `/photos/${itemId}/${filename}` };
  }

  async function removePhotos(itemId, keepIds) {
    const directory = path.join(photosDir, itemId);
    let files;
    try {
      files = await fsp.readdir(directory);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }

    for (const file of files) {
      const id = file.replace(/\.(jpg|png|webp)$/i, '');
      if (!keepIds.has(id)) await fsp.rm(path.join(directory, file), { force: true });
    }
  }

  async function saveItem(input, id = null) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw httpError(400, 'Corps de requête invalide.');
    const existing = id ? await getItem(id) : null;
    if (id && !existing) throw httpError(404, 'Article introuvable.');

    const title = cleanText(input.title, 120);
    if (!title) throw httpError(400, 'Le titre est obligatoire.');
    const price = input.price === '' || input.price == null ? 0 : Number(input.price);
    if (!Number.isFinite(price) || price < 0) throw httpError(400, 'Le prix doit être un nombre positif.');

    const now = new Date().toISOString();
    const existingPhotos = existing?.photos || [];
    const item = {
      id: existing?.id || crypto.randomUUID(),
      title,
      description: cleanText(input.description, 5000),
      category: cleanText(input.category, 100),
      subcategory: cleanText(input.subcategory, 100),
      gender: cleanText(input.gender, 30),
      size: cleanText(input.size, 40),
      brand: cleanText(input.brand, 80),
      condition: cleanText(input.condition, 80),
      colors: cleanText(input.colors, 120),
      pattern: cleanText(input.pattern, 80),
      material: cleanText(input.material, 120),
      price: Math.round(price * 100) / 100,
      ready: Boolean(input.ready),
      notes: cleanText(input.notes, 2000),
      photos: [],
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };

    const inputPhotos = Array.isArray(input.photos) ? input.photos : existingPhotos;
    if (inputPhotos.length > MAX_PHOTOS) throw httpError(400, `Tu peux ajouter au maximum ${MAX_PHOTOS} photos.`);
    const keepIds = new Set();

    try {
      for (const photo of inputPhotos) {
        if (photo?.dataUrl) {
          const saved = await savePhoto(item.id, photo.dataUrl);
          item.photos.push(saved);
          keepIds.add(saved.id);
          continue;
        }

        const existingPhoto = existingPhotos.find((entry) => entry.id === photo?.id);
        if (!existingPhoto) throw httpError(400, 'Photo invalide.');
        item.photos.push({ id: existingPhoto.id, url: existingPhoto.url });
        keepIds.add(existingPhoto.id);
      }

      await writeItem(item);
      if (existing) await removePhotos(item.id, keepIds);
      return item;
    } catch (error) {
      if (existing) {
        await removePhotos(item.id, new Set(existingPhotos.map((photo) => photo.id)));
      } else {
        await fsp.rm(path.join(photosDir, item.id), { recursive: true, force: true });
      }
      throw error;
    }
  }

  async function deleteItem(id) {
    if (!UUID_PATTERN.test(id)) throw httpError(404, 'Article introuvable.');
    await fsp.rm(path.join(itemsDir, `${id}.json`), { force: true });
    await fsp.rm(path.join(photosDir, id), { recursive: true, force: true });
  }

  function getPhotoPath(itemId, filename) {
    if (!UUID_PATTERN.test(itemId) || !PHOTO_NAME_PATTERN.test(filename)) {
      throw httpError(404, 'Photo introuvable.');
    }
    return path.join(photosDir, itemId, filename);
  }

  return { init, listItems, getItem, saveItem, deleteItem, getPhotoPath };
}

function createApp(options = {}) {
  const dataDir = path.resolve(options.dataDir || path.join(__dirname, 'data'));
  const accessCode = options.accessCode || '';
  const authEnabled = Boolean(accessCode);
  const store = createStore(dataDir);
  store.init();
  const sessionToken = authEnabled
    ? crypto.createHmac('sha256', accessCode).update('vinted-assistant-session').digest('base64url')
    : '';

  function isAuthenticated(req) {
    if (!authEnabled) return true;
    const provided = parseCookies(req.headers.cookie).vinted_auth || '';
    const providedBuffer = Buffer.from(provided);
    const expectedBuffer = Buffer.from(sessionToken);
    return providedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(providedBuffer, expectedBuffer);
  }

  function codeMatches(code) {
    const provided = Buffer.from(String(code || ''));
    const expected = Buffer.from(accessCode);
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
  }

  function setSessionCookie(req, res, value, maxAge) {
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `vinted_auth=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`);
  }

  async function exportItems(req) {
    const items = await store.listItems();
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host || 'localhost';
    return items.map((item) => ({
      ...item,
      photos: item.photos.map((photo) => ({
        ...photo,
        url: `${protocol}://${host}${photo.url}`
      }))
    }));
  }

  async function servePublic(req, res, pathname) {
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, relative);
    if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) throw httpError(403, 'Accès refusé.');
    await sendFile(req, res, filePath);
  }

  async function handler(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        throw httpError(400, 'Chemin invalide.');
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        return sendJson(res, 200, { authRequired: authEnabled });
      }

      if (pathname === '/api/login' && req.method === 'POST') {
        const body = await readJson(req);
        if (!codeMatches(body.code)) throw httpError(401, 'Code incorrect.');
        setSessionCookie(req, res, sessionToken, 2592000);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/logout' && req.method === 'POST') {
        setSessionCookie(req, res, '', 0);
        return sendJson(res, 200, { ok: true });
      }

      if ((pathname.startsWith('/api/') || pathname.startsWith('/photos/')) && !isAuthenticated(req)) {
        throw httpError(401, 'Authentification requise.');
      }

      if (pathname === '/api/items' && req.method === 'GET') {
        return sendJson(res, 200, await store.listItems());
      }

      if (pathname === '/api/items' && req.method === 'POST') {
        const body = await readJson(req);
        return sendJson(res, 201, await store.saveItem(body));
      }

      if (pathname === '/api/export.csv' && req.method === 'GET') {
        const items = await exportItems(req);
        const headers = [
          'ID', 'Titre', 'Description', 'Catégorie', 'Sous-catégorie', 'Pour', 'Taille', 'Marque',
          'État', 'Couleurs', 'Motif', 'Matière', 'Prix', 'Prêt à publier', 'Notes internes',
          'Photos', 'Créé le', 'Mis à jour le'
        ];
        const rows = items.map((item) => [
          item.id,
          item.title,
          item.description,
          item.category,
          item.subcategory,
          item.gender,
          item.size,
          item.brand,
          item.condition,
          item.colors,
          item.pattern,
          item.material,
          item.price,
          item.ready ? 'Oui' : 'Non',
          item.notes,
          item.photos.map((photo) => photo.url).join(' | '),
          item.createdAt,
          item.updatedAt
        ]);
        const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="vinted-articles.csv"',
          'Cache-Control': 'no-store'
        });
        return res.end(csv);
      }

      if (pathname === '/api/export.json' && req.method === 'GET') {
        res.setHeader('Content-Disposition', 'attachment; filename="vinted-articles.json"');
        return sendJson(res, 200, await exportItems(req));
      }

      const itemMatch = pathname.match(/^\/api\/items\/([0-9a-f-]+)$/i);
      if (itemMatch) {
        const id = itemMatch[1];
        if (req.method === 'GET') {
          const item = await store.getItem(id);
          if (!item) throw httpError(404, 'Article introuvable.');
          return sendJson(res, 200, item);
        }
        if (req.method === 'PUT') {
          const body = await readJson(req);
          return sendJson(res, 200, await store.saveItem(body, id));
        }
        if (req.method === 'DELETE') {
          const item = await store.getItem(id);
          if (!item) throw httpError(404, 'Article introuvable.');
          await store.deleteItem(id);
          return sendJson(res, 200, { ok: true });
        }
      }

      const photoMatch = pathname.match(/^\/photos\/([0-9a-f-]+)\/([0-9a-f-]+\.(?:jpg|png|webp|heic|heif|avif))$/i);
      if (photoMatch && (req.method === 'GET' || req.method === 'HEAD')) {
        const filePath = store.getPhotoPath(photoMatch[1], photoMatch[2]);
        return await sendFile(req, res, filePath, 'private, max-age=31536000, immutable');
      }

      if ((req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/') && !pathname.startsWith('/photos/')) {
        return await servePublic(req, res, pathname);
      }

      throw httpError(404, 'Route introuvable.');
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error(error);
      if (res.headersSent) return res.end();
      return sendJson(res, status, { error: status >= 500 ? 'Erreur serveur.' : error.message });
    }
  }

  return http.createServer(handler);
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const server = createApp({
    dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : undefined,
    accessCode: process.env.ACCESS_CODE || ''
  });
  server.listen(port, host, () => {
    const displayHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    console.log(`Vinted Assistant : http://${displayHost}:${port}`);
  });
}

module.exports = { createApp };
