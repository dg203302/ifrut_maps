(function () {
  'use strict';

  const { CATEGORIES, blipSVG, waypointSVG } = window.IFRUT_ICONS;

  const KEYS = {
    markers: 'ifrut.markers.v1',
    hidden: 'ifrut.hidden.v1',
    waypoint: 'ifrut.waypoint.v1',
    seeded: 'ifrut.seeded.v1'
  };
  const DEFAULT_IMAGES = ['assets/map.jpg', 'assets/map.png', 'assets/map.webp'];
  const PLACEHOLDER = 'assets/placeholder-map.svg';

  // Etiquetas del mapa de reemplazo (coordenadas normalizadas 0..1)
  const PLACEHOLDER_LABELS = [
    { x: 0.72, y: 0.47, text: 'Puerto Coral' },
    { x: 0.38, y: 0.27, text: 'Norte Alto' },
    { x: 0.44, y: 0.47, text: 'Los Manglares' },
    { x: 0.50, y: 0.26, text: 'Lago Sereno' },
    { x: 0.45, y: 0.90, text: 'Cayos del Sol' },
    { x: 0.88, y: 0.45, text: 'Isla Esmeralda' }
  ];

  const DEMO_MARKERS = [
    { cat: 'tienda', name: 'Tienda 24h Avenida', x: 0.70, y: 0.35 },
    { cat: 'ropa', name: 'Boutique del centro', x: 0.74, y: 0.42 },
    { cat: 'armas', name: 'Armería del puerto', x: 0.76, y: 0.66 },
    { cat: 'gasolinera', name: 'Gasolinera ruta norte', x: 0.71, y: 0.22 },
    { cat: 'aeropuerto', name: 'Aeropuerto internacional', x: 0.54, y: 0.50 },
    { cat: 'puerto', name: 'Muelles', x: 0.79, y: 0.69 },
    { cat: 'bar', name: 'Club Neón', x: 0.77, y: 0.52 },
    { cat: 'playa', name: 'Playa larga', x: 0.82, y: 0.30 },
    { cat: 'hospital', name: 'Hospital central', x: 0.68, y: 0.55 },
    { cat: 'casa', name: 'Refugio', x: 0.36, y: 0.24, note: 'Casa segura en el norte.' },
    { cat: 'mision', name: 'Misión en el pantano', x: 0.46, y: 0.44 },
    { cat: 'coleccionable', name: 'Coleccionable #1', x: 0.40, y: 0.91 }
  ];

  // ---------- Estado ----------
  let markers = load(KEYS.markers, []);
  let hidden = new Set(load(KEYS.hidden, []));
  let waypoint = load(KEYS.waypoint, null);
  let imgW = 4096, imgH = 4096;
  let overlay = null;
  let isPlaceholder = true;
  let placing = false;
  let editing = null; // { id?, x, y }
  const leafletMarkers = new Map();
  let waypointMarker = null;
  const labelLayer = L.layerGroup();

  if (!localStorage.getItem(KEYS.seeded) && markers.length === 0) {
    markers = DEMO_MARKERS.map((m) => ({ id: uid(), note: '', ...m }));
    save(KEYS.markers, markers);
  }
  localStorage.setItem(KEYS.seeded, '1');

  // ---------- Mapa ----------
  const map = L.map('map', {
    crs: L.CRS.Simple,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    wheelPxPerZoomLevel: 90,
    attributionControl: false,
    zoomControl: false,
    doubleClickZoom: true,
    maxBoundsViscosity: 0.8
  });
  labelLayer.addTo(map);

  const toLatLng = (x, y) => L.latLng((1 - y) * imgH, x * imgW);
  const fromLatLng = (ll) => ({
    x: clamp(ll.lng / imgW, 0, 1),
    y: clamp(1 - ll.lat / imgH, 0, 1)
  });

  function setImage(url, placeholder) {
    return loadImage(url).then((img) => {
      imgW = img.naturalWidth || 4096;
      imgH = img.naturalHeight || 4096;
      isPlaceholder = placeholder;
      const bounds = [[0, 0], [imgH, imgW]];
      if (overlay) map.removeLayer(overlay);
      overlay = L.imageOverlay(url, bounds).addTo(map);
      overlay.bringToBack();

      // Quitar los límites antes de calcular, si no getBoundsZoom queda recortado a 0
      map.setMinZoom(-10);
      map.setMaxZoom(10);
      const fit = map.getBoundsZoom(bounds);
      map.setMinZoom(fit - 0.75);
      map.setMaxZoom(fit + 4);
      const pad = Math.max(imgW, imgH) * 0.15;
      map.setMaxBounds([[-pad, -pad], [imgH + pad, imgW + pad]]);
      map.fitBounds(bounds);

      renderLabels();
      renderAllMarkers();
      renderWaypoint();
    });
  }

  async function initImage() {
    const custom = await idbGet('map').catch(() => null);
    if (custom) {
      try { return await setImage(URL.createObjectURL(custom), false); } catch (e) { /* sigue */ }
    }
    for (const url of DEFAULT_IMAGES) {
      try { return await setImage(url, false); } catch (e) { /* probar siguiente */ }
    }
    return setImage(PLACEHOLDER, true);
  }

  function renderLabels() {
    labelLayer.clearLayers();
    if (!isPlaceholder) return;
    PLACEHOLDER_LABELS.forEach((l) => {
      L.tooltip({ permanent: true, direction: 'center', className: 'map-label', interactive: false })
        .setLatLng(toLatLng(l.x, l.y))
        .setContent(l.text)
        .addTo(labelLayer);
    });
  }

  // ---------- Marcadores ----------
  function blipIcon(cat) {
    return L.divIcon({
      className: 'blip-icon',
      html: blipSVG(cat),
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -14]
    });
  }

  function popupHTML(m) {
    const c = CATEGORIES[m.cat] || CATEGORIES.poi;
    return `
      <div class="pop-head">${blipSVG(m.cat)}
        <div><div class="pop-title">${esc(m.name)}</div><div class="pop-cat">${esc(c.label)}</div></div>
      </div>
      ${m.note ? `<p class="pop-note">${esc(m.note)}</p>` : ''}
      <div class="pop-actions">
        <button class="btn" data-act="edit" data-id="${m.id}">Editar</button>
        <button class="btn" data-act="route" data-id="${m.id}">Ruta</button>
        <button class="btn danger" data-act="delete" data-id="${m.id}">Borrar</button>
      </div>`;
  }

  function renderMarker(m) {
    let lm = leafletMarkers.get(m.id);
    const ll = toLatLng(m.x, m.y);
    if (!lm) {
      lm = L.marker(ll, { icon: blipIcon(m.cat), draggable: true, riseOnHover: true, title: m.name });
      lm.on('dragend', () => {
        const p = fromLatLng(lm.getLatLng());
        const cur = markers.find((x) => x.id === m.id);
        if (cur) { cur.x = p.x; cur.y = p.y; persist(); }
      });
      leafletMarkers.set(m.id, lm);
    } else {
      lm.setLatLng(ll);
      lm.setIcon(blipIcon(m.cat));
      lm.options.title = m.name;
    }
    lm.bindPopup(popupHTML(m), { closeButton: true, autoPanPadding: [60, 90] });
    if (hidden.has(m.cat)) lm.remove(); else if (!map.hasLayer(lm)) lm.addTo(map);
  }

  function renderAllMarkers() {
    for (const [id, lm] of leafletMarkers) {
      if (!markers.some((m) => m.id === id)) { lm.remove(); leafletMarkers.delete(id); }
    }
    markers.forEach(renderMarker);
    renderLegend();
    renderList();
  }

  function persist() {
    save(KEYS.markers, markers);
    renderLegend();
    renderList();
  }

  function upsertMarker(data) {
    let m = markers.find((x) => x.id === data.id);
    if (m) Object.assign(m, data);
    else { m = { id: uid(), ...data }; markers.push(m); }
    if (hidden.has(m.cat)) { hidden.delete(m.cat); save(KEYS.hidden, [...hidden]); renderAllMarkers(); }
    renderMarker(m);
    persist();
    return m;
  }

  function deleteMarker(id) {
    const m = markers.find((x) => x.id === id);
    if (!m) return;
    markers = markers.filter((x) => x.id !== id);
    const lm = leafletMarkers.get(id);
    if (lm) { lm.remove(); leafletMarkers.delete(id); }
    persist();
    toast(`"${m.name}" borrado`);
  }

  function focusMarker(id) {
    const m = markers.find((x) => x.id === id);
    if (!m) return;
    if (hidden.has(m.cat)) { hidden.delete(m.cat); save(KEYS.hidden, [...hidden]); renderAllMarkers(); }
    const lm = leafletMarkers.get(id);
    map.flyTo(lm.getLatLng(), Math.max(map.getZoom(), map.getMinZoom() + 2), { duration: 0.6 });
    map.once('moveend', () => {
      lm.openPopup();
      const el = lm.getElement();
      if (el) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
    });
  }

  // Acciones dentro del popup
  map.on('popupopen', (e) => {
    e.popup.getElement().querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        map.closePopup();
        if (btn.dataset.act === 'edit') {
          const m = markers.find((x) => x.id === id);
          if (m) openEditor(m);
        } else if (btn.dataset.act === 'delete') {
          deleteMarker(id);
        } else if (btn.dataset.act === 'route') {
          const m = markers.find((x) => x.id === id);
          if (m) setWaypoint({ x: m.x, y: m.y });
        }
      });
    });
  });

  // ---------- Punto de ruta ----------
  function setWaypoint(p) {
    waypoint = p;
    save(KEYS.waypoint, waypoint);
    renderWaypoint();
    toast(p ? 'Punto de ruta marcado' : 'Punto de ruta quitado');
  }

  function renderWaypoint() {
    if (waypointMarker) { waypointMarker.remove(); waypointMarker = null; }
    if (!waypoint) return;
    waypointMarker = L.marker(toLatLng(waypoint.x, waypoint.y), {
      icon: L.divIcon({ className: 'waypoint-icon', html: waypointSVG(), iconSize: [30, 40], iconAnchor: [15, 39] }),
      zIndexOffset: 1000,
      title: 'Punto de ruta (clic para quitar)'
    }).addTo(map);
    waypointMarker.on('click', () => setWaypoint(null));
  }

  // ---------- Interacción con el mapa ----------
  map.on('contextmenu', (e) => openEditor(fromLatLng(e.latlng)));

  map.on('click', (e) => {
    if (placing) {
      setPlacing(false);
      openEditor(fromLatLng(e.latlng));
    } else if (e.originalEvent.shiftKey) {
      setWaypoint(fromLatLng(e.latlng));
    }
  });

  const coordsEl = document.getElementById('coords');
  map.on('mousemove', (e) => {
    const p = fromLatLng(e.latlng);
    coordsEl.textContent = `X ${Math.round(p.x * imgW)} · Y ${Math.round(p.y * imgH)}`;
  });

  const placeBtn = document.getElementById('place-btn');
  function setPlacing(on) {
    placing = on;
    placeBtn.classList.toggle('active', on);
    document.getElementById('map').classList.toggle('placing', on);
    if (on) toast('Hacé clic en el mapa para colocar el marcador');
  }
  placeBtn.addEventListener('click', () => setPlacing(!placing));

  // ---------- Editor (modal) ----------
  const modal = document.getElementById('modal');
  const form = document.getElementById('marker-form');
  const fName = document.getElementById('f-name');
  const fNote = document.getElementById('f-note');
  const fCats = document.getElementById('f-cats');
  const fDelete = document.getElementById('f-delete');
  let selectedCat = 'poi';
  let lastCat = 'poi';

  Object.entries(CATEGORIES).forEach(([id, c]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat-opt';
    b.dataset.cat = id;
    b.title = c.label;
    b.innerHTML = blipSVG(id);
    b.addEventListener('click', () => selectCat(id));
    fCats.appendChild(b);
  });
  const catName = document.createElement('div');
  catName.className = 'cat-name';
  fCats.after(catName);

  function selectCat(id) {
    selectedCat = id;
    fCats.querySelectorAll('.cat-opt').forEach((b) => b.classList.toggle('selected', b.dataset.cat === id));
    catName.textContent = CATEGORIES[id].label;
  }

  function openEditor(m) {
    editing = m;
    const isNew = !m.id;
    document.getElementById('modal-title').textContent = isNew ? 'Nuevo marcador' : 'Editar marcador';
    fName.value = m.name || '';
    fNote.value = m.note || '';
    selectCat(m.cat || lastCat);
    fDelete.hidden = isNew;
    modal.hidden = false;
    setTimeout(() => fName.focus(), 0);
  }

  function closeEditor() {
    modal.hidden = true;
    editing = null;
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editing) return;
    const name = fName.value.trim() || CATEGORIES[selectedCat].label;
    lastCat = selectedCat;
    const m = upsertMarker({ ...editing, name, note: fNote.value.trim(), cat: selectedCat });
    closeEditor();
    toast(`"${m.name}" guardado`);
  });
  document.getElementById('f-cancel').addEventListener('click', closeEditor);
  fDelete.addEventListener('click', () => {
    if (editing && editing.id) deleteMarker(editing.id);
    closeEditor();
  });
  modal.addEventListener('mousedown', (e) => { if (e.target === modal) closeEditor(); });

  // ---------- Leyenda ----------
  const legend = document.getElementById('legend');
  const legendBody = document.getElementById('legend-body');
  const legendOpen = document.getElementById('legend-open');

  function renderLegend() {
    const counts = {};
    markers.forEach((m) => { counts[m.cat] = (counts[m.cat] || 0) + 1; });
    const groups = {};
    Object.entries(CATEGORIES).forEach(([id, c]) => { (groups[c.group] = groups[c.group] || []).push([id, c]); });

    legendBody.innerHTML = '';
    Object.entries(groups).forEach(([g, items]) => {
      const h = document.createElement('div');
      h.className = 'legend-group';
      h.textContent = g;
      legendBody.appendChild(h);
      items.forEach(([id, c]) => {
        const b = document.createElement('button');
        b.className = 'legend-item' + (hidden.has(id) ? ' off' : '');
        b.innerHTML = `${blipSVG(id)}<span class="label">${esc(c.label)}</span><span class="n">${counts[id] || 0}</span>`;
        b.addEventListener('click', () => toggleCat(id));
        legendBody.appendChild(b);
      });
    });
  }

  function toggleCat(id) {
    if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
    save(KEYS.hidden, [...hidden]);
    renderAllMarkers();
  }

  document.getElementById('show-all').addEventListener('click', () => {
    hidden.clear(); save(KEYS.hidden, []); renderAllMarkers();
  });
  document.getElementById('hide-all').addEventListener('click', () => {
    hidden = new Set(Object.keys(CATEGORIES)); save(KEYS.hidden, [...hidden]); renderAllMarkers();
  });

  function setLegend(open) {
    legend.hidden = !open;
    legendOpen.hidden = open;
  }
  document.getElementById('legend-toggle').addEventListener('click', () => setLegend(false));
  legendOpen.addEventListener('click', () => setLegend(true));

  // ---------- Lista ----------
  const listEl = document.getElementById('marker-list');
  const searchEl = document.getElementById('list-search');
  searchEl.addEventListener('input', renderList);

  function renderList() {
    const q = searchEl.value.trim().toLowerCase();
    const items = markers
      .filter((m) => !q || m.name.toLowerCase().includes(q) || (m.note || '').toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
    document.getElementById('list-count').textContent = markers.length;
    listEl.innerHTML = '';
    if (!items.length) {
      listEl.innerHTML = `<li class="empty">${markers.length ? 'Sin resultados' : 'Todavía no hay marcadores. Hacé clic derecho en el mapa.'}</li>`;
      return;
    }
    items.forEach((m) => {
      const li = document.createElement('li');
      li.innerHTML = `${blipSVG(m.cat)}<div class="info"><div class="name">${esc(m.name)}</div><div class="cat">${esc((CATEGORIES[m.cat] || CATEGORIES.poi).label)}</div></div>`;
      li.addEventListener('click', () => focusMarker(m.id));
      listEl.appendChild(li);
    });
  }

  // ---------- Pestañas ----------
  const panels = { lista: document.getElementById('panel-lista'), datos: document.getElementById('panel-datos') };
  document.querySelectorAll('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
      Object.entries(panels).forEach(([k, p]) => { p.hidden = k !== t.dataset.tab; });
      if (t.dataset.tab === 'lista') searchEl.focus();
    });
  });

  // ---------- Datos ----------
  document.getElementById('export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ version: 1, markers, waypoint }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ifrut-marcadores-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('import-json').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data.markers;
      if (!Array.isArray(list)) throw new Error('formato');
      const clean = list
        .filter((m) => typeof m.x === 'number' && typeof m.y === 'number')
        .map((m) => ({
          id: typeof m.id === 'string' ? m.id : uid(),
          cat: CATEGORIES[m.cat] ? m.cat : 'poi',
          name: String(m.name || 'Sin nombre').slice(0, 60),
          note: String(m.note || '').slice(0, 400),
          x: clamp(m.x, 0, 1), y: clamp(m.y, 0, 1)
        }));
      const ids = new Set(markers.map((m) => m.id));
      clean.forEach((m) => { if (ids.has(m.id)) m.id = uid(); });
      markers = markers.concat(clean);
      save(KEYS.markers, markers);
      renderAllMarkers();
      toast(`${clean.length} marcadores importados`);
    } catch (err) {
      toast('No se pudo leer el archivo JSON');
    }
  });

  document.getElementById('clear-all').addEventListener('click', () => {
    if (!markers.length) return;
    if (!confirm(`¿Borrar los ${markers.length} marcadores? Esto no se puede deshacer (exportalos antes si querés guardarlos).`)) return;
    markers = [];
    save(KEYS.markers, markers);
    renderAllMarkers();
    toast('Marcadores borrados');
  });

  document.getElementById('map-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      await setImage(URL.createObjectURL(file), false);
      await idbSet('map', file);
      toast('Imagen del mapa guardada');
    } catch (err) {
      toast('No se pudo cargar la imagen');
    }
  });

  document.getElementById('map-reset').addEventListener('click', async () => {
    await idbDel('map').catch(() => {});
    await initImage();
    toast('Mapa por defecto restaurado');
  });

  // ---------- Teclado ----------
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) {
      if (e.key === 'Escape') closeEditor();
      return;
    }
    if (e.key === 'Escape') { closeEditor(); setPlacing(false); map.closePopup(); }
    else if (e.key.toLowerCase() === 'l') setLegend(legend.hidden);
    else if (e.key.toLowerCase() === 'm') setPlacing(!placing);
    else if (e.key === '+' || e.key === '=') map.zoomIn();
    else if (e.key === '-') map.zoomOut();
  });

  // ---------- Reloj ----------
  const dayEl = document.getElementById('clock-day');
  const timeEl = document.getElementById('clock-time');
  function tick() {
    const d = new Date();
    dayEl.textContent = d.toLocaleDateString('es', { weekday: 'long' });
    timeEl.textContent = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  }
  tick();
  setInterval(tick, 10000);

  // ---------- Utilidades ----------
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  function load(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // IndexedDB mínimo para guardar la imagen del mapa
  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('ifrut-maps', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function idbTx(mode, fn) {
    return idb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const req = fn(tx.objectStore('files'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = () => reject(tx.error);
    }));
  }
  const idbGet = (k) => idbTx('readonly', (s) => s.get(k));
  const idbSet = (k, v) => idbTx('readwrite', (s) => s.put(v, k));
  const idbDel = (k) => idbTx('readwrite', (s) => s.delete(k));

  // ---------- Inicio ----------
  renderLegend();
  renderList();
  initImage();
  window.ifrutMap = map; // útil para depurar desde la consola
})();
