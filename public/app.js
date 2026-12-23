const CATEGORIES = [
  'Hauts et T-shirts',
  'Sweats et pulls',
  'Pantalons',
  'Jeans',
  'Robes',
  'Jupes',
  'Vestes et manteaux',
  'Costumes et blazers',
  'Vêtements de sport',
  'Sous-vêtements et pyjamas',
  'Chaussures',
  'Sacs et accessoires',
  'Bijoux et montres',
  'High-tech',
  'Maison',
  'Enfant',
  'Autre'
];

const state = {
  items: [],
  editingId: null,
  photos: [],
  authRequired: false,
  loggedIn: false
};

const byId = (id) => document.getElementById(id);
const els = {
  syncDot: byId('syncDot'),
  syncText: byId('syncText'),
  logoutButton: byId('logoutButton'),
  totalItems: byId('totalItems'),
  readyItems: byId('readyItems'),
  totalValue: byId('totalValue'),
  search: byId('search'),
  statusFilter: byId('statusFilter'),
  categoryFilter: byId('categoryFilter'),
  itemsGrid: byId('itemsGrid'),
  emptyState: byId('emptyState'),
  emptyText: byId('emptyText'),
  editorDialog: byId('editorDialog'),
  editorTitle: byId('editorTitle'),
  itemForm: byId('itemForm'),
  photoPreview: byId('photoPreview'),
  photoCount: byId('photoCount'),
  cameraInput: byId('cameraInput'),
  photoInput: byId('photoInput'),
  saveItemButton: byId('saveItemButton'),
  deleteItemButton: byId('deleteItemButton'),
  loginDialog: byId('loginDialog'),
  loginForm: byId('loginForm'),
  loginButton: byId('loginButton'),
  loginError: byId('loginError'),
  accessCode: byId('accessCode'),
  toast: byId('toast')
};

let toastTimer;
let loadSequence = 0;

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatPrice(value) {
  const number = Number(value);
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR'
  }).format(Number.isFinite(number) ? number : 0);
}

function setSync(status, text) {
  els.syncDot.className = `sync-dot ${status}`;
  els.syncText.textContent = text;
}

function showToast(message, type = 'success') {
  window.clearTimeout(toastTimer);
  const openDialog = [els.editorDialog, els.loginDialog].find((dialog) => dialog.open);
  const parent = openDialog || document.body;
  if (els.toast.parentElement !== parent) parent.append(els.toast);
  els.toast.textContent = message;
  els.toast.className = `toast ${type}`;
  els.toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, 3800);
}

function showLogin() {
  state.loggedIn = false;
  if (!els.loginDialog.open) els.loginDialog.showModal();
}

async function apiFetch(url, options = {}) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };
  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (response.status === 401 && state.authRequired) showLogin();
  if (!response.ok) throw new Error(data?.error || `Erreur ${response.status}`);
  return data;
}

function populateCategories() {
  const categorySelect = byId('category');
  for (const category of CATEGORIES) {
    categorySelect.append(make('option', '', category));
    categorySelect.lastChild.value = category;
    els.categoryFilter.append(make('option', '', category));
    els.categoryFilter.lastChild.value = category;
  }
}

function updateStats() {
  els.totalItems.textContent = String(state.items.length);
  els.readyItems.textContent = String(state.items.filter((item) => item.ready).length);
  const total = state.items.reduce((sum, item) => sum + (Number(item.price) || 0), 0);
  els.totalValue.textContent = formatPrice(total);
}

function createItemCard(item) {
  const card = make('article', 'item-card');
  const imageWrap = make('div', 'item-image');

  if (item.photos?.length) {
    const image = document.createElement('img');
    image.src = item.photos[0].url;
    image.alt = item.title || 'Article';
    image.loading = 'lazy';
    imageWrap.append(image);
  } else {
    imageWrap.append(make('span', 'image-placeholder', 'Pas de photo'));
  }

  imageWrap.append(make(
    'span',
    `status-badge ${item.ready ? 'ready' : 'draft'}`,
    item.ready ? 'Prêt' : 'Brouillon'
  ));

  const content = make('div', 'item-content');
  content.append(make('h3', '', item.title || 'Sans titre'));
  const meta = [item.category, item.size, item.brand].filter(Boolean).join(' · ');
  content.append(make('p', 'item-meta', meta || 'Informations à compléter'));
  content.append(make('p', 'item-price', formatPrice(item.price)));

  const actions = make('div', 'item-actions');
  const editButton = make('button', 'button secondary small', 'Modifier');
  editButton.type = 'button';
  editButton.addEventListener('click', () => openEditor(item));
  actions.append(editButton);
  content.append(actions);
  card.append(imageWrap, content);
  return card;
}

function renderItems() {
  const query = els.search.value.trim().toLocaleLowerCase('fr');
  const status = els.statusFilter.value;
  const category = els.categoryFilter.value;
  const filtered = state.items.filter((item) => {
    const searchable = [
      item.title,
      item.description,
      item.category,
      item.subcategory,
      item.brand,
      item.colors,
      item.size
    ].filter(Boolean).join(' ').toLocaleLowerCase('fr');
    const matchesQuery = !query || searchable.includes(query);
    const matchesStatus = status === 'all' || (status === 'ready' ? item.ready : !item.ready);
    const matchesCategory = category === 'all' || item.category === category;
    return matchesQuery && matchesStatus && matchesCategory;
  }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  els.itemsGrid.replaceChildren(...filtered.map(createItemCard));
  const hasFilters = Boolean(query) || status !== 'all' || category !== 'all';
  els.emptyState.hidden = filtered.length > 0;
  els.emptyText.textContent = hasFilters
    ? 'Aucun article ne correspond à ta recherche.'
    : 'Commence par ajouter ton premier article.';
}

async function loadItems({ silent = false } = {}) {
  if (!state.loggedIn) return;
  const sequence = ++loadSequence;
  setSync('loading', 'Synchronisation…');

  try {
    const items = await apiFetch('/api/items');
    if (sequence !== loadSequence) return;
    state.items = items;
    renderItems();
    updateStats();
    const time = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    setSync('online', `Synchronisé à ${time}`);
  } catch (error) {
    if (sequence !== loadSequence) return;
    setSync('offline', 'Hors ligne');
    if (!silent) showToast(error.message, 'error');
  }
}

function renderPhotoPreviews() {
  els.photoPreview.replaceChildren();
  els.photoCount.textContent = `${state.photos.length} / 8`;

  state.photos.forEach((photo, index) => {
    const thumb = make('div', 'photo-thumb');
    const image = document.createElement('img');
    image.src = photo.dataUrl || photo.url;
    image.alt = `Photo ${index + 1}`;
    thumb.append(image);

    const actions = make('div', 'photo-thumb-actions');
    const coverButton = make('button', 'button ghost', index === 0 ? 'Couverture' : 'Définir couverture');
    coverButton.type = 'button';
    coverButton.disabled = index === 0;
    coverButton.addEventListener('click', () => {
      const [selected] = state.photos.splice(index, 1);
      state.photos.unshift(selected);
      renderPhotoPreviews();
    });

    const removeButton = make('button', 'button danger ghost', 'Retirer');
    removeButton.type = 'button';
    removeButton.addEventListener('click', () => {
      state.photos.splice(index, 1);
      renderPhotoPreviews();
    });

    actions.append(coverButton, removeButton);
    thumb.append(actions);
    els.photoPreview.append(thumb);
  });
}

function openEditor(item = null) {
  if (!state.loggedIn) {
    showLogin();
    return;
  }

  state.editingId = item?.id || null;
  state.photos = item?.photos?.map((photo) => ({ id: photo.id, url: photo.url })) || [];
  els.itemForm.reset();
  els.editorTitle.textContent = item ? 'Modifier l’article' : 'Nouvel article';
  els.deleteItemButton.hidden = !item;

  const values = {
    title: item?.title || '',
    category: item?.category || '',
    subcategory: item?.subcategory || '',
    gender: item?.gender || '',
    size: item?.size || '',
    brand: item?.brand || '',
    condition: item?.condition || '',
    colors: item?.colors || '',
    pattern: item?.pattern || '',
    material: item?.material || '',
    price: item?.price ?? '',
    description: item?.description || '',
    notes: item?.notes || ''
  };

  for (const [id, value] of Object.entries(values)) byId(id).value = value;
  byId('ready').checked = Boolean(item?.ready);
  renderPhotoPreviews();
  els.editorDialog.showModal();
  document.body.classList.add('dialog-open');
}

function closeEditor() {
  els.editorDialog.close();
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Image illisible'));
    image.src = source;
  });
}

function mimeFromFile(file) {
  if (file.type?.startsWith('image/')) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  const mimeByExtension = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    heic: 'image/heic',
    heif: 'image/heif',
    avif: 'image/avif'
  };
  return mimeByExtension[extension] || file.type || '';
}

function withMime(dataUrl, mime) {
  if (!mime) return dataUrl;
  return dataUrl.replace(/^data:[^;]*/, `data:${mime}`);
}

async function resizeImage(source) {
  const image = await loadImage(source);
  const maxSize = 1600;
  const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

async function preparePhoto(file) {
  const source = withMime(await readAsDataUrl(file), mimeFromFile(file));
  try {
    return await resizeImage(source);
  } catch {
    return source;
  }
}

async function handleFiles(fileList) {
  const files = Array.from(fileList);
  if (!files.length) return;

  if (state.photos.length + files.length > 8) {
    showToast('Tu peux ajouter au maximum 8 photos par article.', 'error');
    return;
  }

  let failed = 0;
  for (const file of files) {
    const supported = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(file.name);
    if (!supported) {
      failed += 1;
      continue;
    }

    try {
      const dataUrl = await preparePhoto(file);
      state.photos.push({
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        dataUrl,
        name: file.name
      });
    } catch {
      failed += 1;
    }
  }

  renderPhotoPreviews();
  if (failed) showToast(`${failed} photo(s) n’ont pas pu être traitées.`, 'error');
}

function generateListing() {
  const brand = byId('brand').value.trim();
  const category = byId('category').value;
  const subcategory = byId('subcategory').value.trim();
  const size = byId('size').value.trim();
  const colors = byId('colors').value.trim();
  const condition = byId('condition').value;
  const material = byId('material').value.trim();
  const pattern = byId('pattern').value.trim();
  const generatedTitle = [
    brand,
    subcategory || category,
    size ? `taille ${size}` : '',
    colors
  ].filter(Boolean).join(' ');

  if (generatedTitle) byId('title').value = generatedTitle;
  const lines = [generatedTitle || byId('title').value.trim()];
  if (size) lines.push(`Taille : ${size}`);
  if (colors) lines.push(`Couleurs : ${colors}`);
  if (condition) lines.push(`État : ${condition}`);
  if (material) lines.push(`Matière : ${material}`);
  if (pattern) lines.push(`Motif : ${pattern}`);
  byId('description').value = lines.filter(Boolean).join('\n');
  showToast('Titre et description générés.');
}

async function saveItem(event) {
  event.preventDefault();
  const editingId = state.editingId;
  const payload = {
    title: byId('title').value.trim(),
    category: byId('category').value,
    subcategory: byId('subcategory').value.trim(),
    gender: byId('gender').value,
    size: byId('size').value.trim(),
    brand: byId('brand').value.trim(),
    condition: byId('condition').value,
    colors: byId('colors').value.trim(),
    pattern: byId('pattern').value.trim(),
    material: byId('material').value.trim(),
    price: Number(byId('price').value),
    ready: byId('ready').checked,
    description: byId('description').value.trim(),
    notes: byId('notes').value.trim(),
    photos: state.photos.map((photo) => photo.dataUrl
      ? { dataUrl: photo.dataUrl }
      : { id: photo.id })
  };

  els.saveItemButton.disabled = true;
  els.saveItemButton.textContent = 'Enregistrement…';

  try {
    await apiFetch(editingId ? `/api/items/${editingId}` : '/api/items', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    closeEditor();
    showToast(editingId ? 'Article mis à jour.' : 'Article ajouté.');
    await loadItems();
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    els.saveItemButton.disabled = false;
    els.saveItemButton.textContent = 'Enregistrer';
  }
}

async function deleteCurrentItem() {
  if (!state.editingId) return;
  const item = state.items.find((entry) => entry.id === state.editingId);
  if (!window.confirm(`Supprimer « ${item?.title || 'cet article'} » ?`)) return;

  try {
    await apiFetch(`/api/items/${state.editingId}`, { method: 'DELETE' });
    closeEditor();
    showToast('Article supprimé.');
    await loadItems();
  } catch (error) {
    showToast(error.message, 'error');
  }
}

async function login(event) {
  event.preventDefault();
  els.loginError.hidden = true;
  els.loginButton.disabled = true;

  try {
    await apiFetch('/api/login', {
      method: 'POST',
      body: JSON.stringify({ code: els.accessCode.value })
    });
    state.loggedIn = true;
    els.accessCode.value = '';
    els.loginDialog.close();
    await loadItems();
  } catch (error) {
    els.loginError.textContent = error.message;
    els.loginError.hidden = false;
  } finally {
    els.loginButton.disabled = false;
  }
}

async function logout() {
  try {
    await apiFetch('/api/logout', { method: 'POST' });
  } catch (error) {
    showToast(error.message, 'error');
  }
  state.items = [];
  renderItems();
  updateStats();
  setSync('offline', 'Verrouillé');
  showLogin();
}

function bindEvents() {
  byId('newItemButton').addEventListener('click', () => openEditor());
  byId('emptyNewButton').addEventListener('click', () => openEditor());
  byId('closeEditorButton').addEventListener('click', closeEditor);
  byId('cancelEditorButton').addEventListener('click', closeEditor);
  byId('generateButton').addEventListener('click', generateListing);
  els.deleteItemButton.addEventListener('click', deleteCurrentItem);
  els.itemForm.addEventListener('submit', saveItem);
  els.loginForm.addEventListener('submit', login);
  els.logoutButton.addEventListener('click', logout);
  els.search.addEventListener('input', renderItems);
  els.statusFilter.addEventListener('change', renderItems);
  els.categoryFilter.addEventListener('change', renderItems);

  for (const input of [els.cameraInput, els.photoInput]) {
    input.addEventListener('change', async () => {
      await handleFiles(input.files);
      input.value = '';
    });
  }

  els.editorDialog.addEventListener('close', () => {
    state.editingId = null;
    state.photos = [];
    document.body.classList.remove('dialog-open');
  });

  els.loginDialog.addEventListener('cancel', (event) => event.preventDefault());
}

async function init() {
  populateCategories();
  bindEvents();

  try {
    const config = await apiFetch('/api/config');
    state.authRequired = Boolean(config.authRequired);
    state.loggedIn = !state.authRequired;
    els.logoutButton.hidden = !state.authRequired;

    if (state.authRequired) {
      showLogin();
    } else {
      await loadItems();
    }
  } catch (error) {
    setSync('offline', 'Serveur inaccessible');
    showToast(error.message, 'error');
  }

  window.setInterval(() => {
    if (state.loggedIn && !els.editorDialog.open) loadItems({ silent: true });
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.loggedIn && !els.editorDialog.open) loadItems({ silent: true });
  });
}

init();
