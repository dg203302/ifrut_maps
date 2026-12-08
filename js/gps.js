(function () {
  'use strict';

  const { CATEGORIES, blipSVG } = window.IFRUT_ICONS;
  const { Fusion, Geo, Simulator } = window.IFRUT_SENSORS;

  const DEFAULT_CENTER = [-80.1918, 25.7743]; // Miami
  // Speed (km/h) → camera zoom / pitch, per theme
  const CAMERA = {
    // Minimap: very close, at street level, and steeply tilted
    mini: {
      // Measured from gameplay: only 1 or 2 streets visible, the road takes almost half the width
      zoom: [[0, 21.2], [20, 21.0], [40, 20.7], [60, 20.4], [90, 20.0], [120, 19.7], [150, 19.4]],
      pitch: [[0, 50], [60, 54], [120, 57]],
      padTop: 0.52
    }
  };
  localStorage.removeItem('ifrut.gps.theme'); // the night theme was removed
  const MARKERS_KEY = 'ifrut.gps.markers.v1';
  const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
  const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

  const S = {
    source: null,          // 'gps' | 'demo' | null
    follow: false,
    headingUp: true,
    view3d: true,
    fix: null,             // { pos:[lng,lat], t, heading }
    pos: null,             // smoothed position that gets drawn
    heading: 0,
    cam: { zoom: 16, pitch: 55, bearing: 0 },
    userZoomUntil: 0,
    route: null,           // { line, length, duration, dest, name }
    offRouteCount: 0,
    lastReroute: 0,
    sim: null,
    watchId: null,
    wakeLock: null,
    theme: 'mini',
    routeLeft: 0
  };
  document.body.classList.toggle('mini', S.theme === 'mini');

  // The minimap switches to the purple night palette by time of day, like in the game.
  // Settings can pin it to day or night; the expanded map is always dark.
  const MAP_TIMES = ['Auto', 'Day', 'Night'];
  S.mapTime = Math.min(2, Math.max(0, load('ifrut.gps.mapTime', 0) | 0));
  const isNight = () => {
    if (S.mapTime) return S.mapTime === 2;
    const h = new Date().getHours(); return h >= 19 || h < 7;
  };
  const palette = () => (S.fullmap ? 'mapa' : isNight() ? 'miniNoche' : 'mini');
  S.palette = palette();
  S.buildings3d = load('ifrut.gps.buildings3d', false);
  window.IFRUT_SET_BUILDINGS_3D(S.buildings3d);
  // Icon size (settings): map icons, player arrow, north and destination markers
  const ICON_SIZES = [['Small', 0.8], ['Normal', 1], ['Large', 1.35]];
  S.iconSize = Math.min(2, Math.max(0, load('ifrut.gps.iconSize', 1) | 0));
  S.iconScale = ICON_SIZES[S.iconSize][1];
  document.documentElement.style.setProperty('--icon-scale', S.iconScale);
  window.IFRUT_SET_ICON_SCALE(S.iconScale);

  // ---------- Map ----------
  const map = new maplibregl.Map({
    container: 'map',
    style: window.IFRUT_STYLE(S.palette),
    center: DEFAULT_CENTER,
    zoom: 14.5,
    pitch: 50,
    maxPitch: 80,
    maxZoom: 22,
    attributionControl: false,
    fadeDuration: 150
  });
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: '© OpenStreetMap · OpenFreeMap' }), 'bottom-right');
  window.ifrutMap = map;

  const PLAYER_SVG = {
    // Minimap: dark circle with a white border and a white arrow
    mini: `<svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="17" fill="#2b2c30" stroke="#fff" stroke-width="2.5"/>
      <path d="M22 11 30 30 22 25.5 14 30z" fill="#fff" stroke-linejoin="round"/></svg>`
  };
  const playerEl = document.createElement('div');
  playerEl.className = 'player';
  const player = new maplibregl.Marker({ element: playerEl, rotationAlignment: 'map', pitchAlignment: 'map' });


  // 'style.load', not 'load': with a tilted camera 'load' waits for every tile up to
  // the horizon to download, and the route took too long to appear.
  map.once('style.load', async () => {
    map.addSource('route', { type: 'geojson', data: S.route ? routeGeo(S.route.line) : emptyLine() });
    map.addSource('dest', { type: 'geojson', data: destGeo() });
    await addBlipImages();
    window.IFRUT_OVERLAY(S.palette).forEach((l) => map.addLayer(l));
    window.IFRUT_APPLY_THEME(map, S.palette); // in case the palette changed while loading
    renderSavedMarkers();
    // Map attribution collapsed into the (i) icon so it doesn't cover the HUD
    setTimeout(() => document.querySelectorAll('.maplibregl-ctrl-attrib').forEach((el) => el.classList.remove('maplibregl-compact-show')), 500);
  });
  const destGeo = () => (S.route
    ? { type: 'Feature', geometry: { type: 'Point', coordinates: S.route.line[S.route.line.length - 1] } }
    : { type: 'FeatureCollection', features: [] });
  const routeGeo = (coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords } });

  // ---------- Themes ----------
  function applyThemeUi() {
    const mini = S.theme === 'mini';
    document.body.classList.toggle('mini', mini);
    playerEl.innerHTML = PLAYER_SVG[S.theme];
    // On the minimap the arrow "stands up" facing the camera, like in the game
    player.setPitchAlignment(mini ? 'viewport' : 'map');
    player.setRotationAlignment(mini ? 'viewport' : 'map');
    if (!mini) {
      savedEls.forEach((m) => { m.getElement().style.visibility = ''; });
      edgePool.forEach((el) => { el.hidden = true; });
    }
    if (S.follow) setFollow(true);
    setTimeout(() => { map.resize(); measureHud(); }, 50);
  }

  function refreshPalette(force) {
    const p = palette();
    if (!force && p === S.palette) return;
    S.palette = p;
    document.body.classList.toggle('night', p === 'miniNoche');
    if (map.getLayer('bg')) { window.IFRUT_APPLY_THEME(map, p); if (isWaypoint()) applyRouteColor(); }
  }
  document.body.classList.toggle('night', S.palette === 'miniNoche');
  setInterval(() => refreshPalette(false), 60000);

  /** Turns the SVG icons into map images. */
  function addBlipImages() {
    const jobs = Object.keys(CATEGORIES).map((id) => new Promise((resolve) => {
      const img = new Image(128, 128);
      img.onload = () => { if (!map.hasImage('blip-' + id)) map.addImage('blip-' + id, img, { pixelRatio: 4 }); resolve(); };
      img.onerror = resolve;
      const svg = blipSVG(id).replace('<svg ', '<svg width="128" height="128" ');
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }));
    return Promise.all(jobs);
  }

  // ---------- Startup: GPS starts on its own, no start screen ----------
  window.addEventListener('devicemotion', (e) => { if (S.source === 'gps') Fusion.onMotion(e); });
  // iOS only asks for accelerometer access after a tap: ask on the first one
  document.addEventListener('pointerdown', async () => {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') toast('No accelerometer: zoom will use GPS only');
      }
    } catch (e) { /* no permission */ }
  }, { once: true });
  setTimeout(startGps, 0);

  // ---------- GPS ----------
  function startGps() {
    stopDemo();
    if (!('geolocation' in navigator)) { toast('This browser has no GPS'); return; }
    if (!window.isSecureContext) { toast('GPS needs https'); return; }
    S.source = 'gps';
    Fusion.reset();
    setFollow(true);
    requestWakeLock();
    if (S.watchId != null) navigator.geolocation.clearWatch(S.watchId);
    S.watchId = navigator.geolocation.watchPosition(onFix, (err) => {
      toast(err.code === 1 ? 'Location permission denied' : 'Could not get your location');
      // No location: leave the map at a normal zoom so it can be explored
      if (!S.pos && S.source === 'gps') {
        if (err.code === 1) stopGps();
        setFollow(false);
        map.easeTo({ zoom: 15, pitch: 0, bearing: 0, duration: 800 });
      }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    toast('Searching for GPS signal…');
  }

  function onFix(p) {
    const c = p.coords;
    const pos = [c.longitude, c.latitude];
    const t = Date.now();
    const prev = S.fix;
    let speed = c.speed;
    if ((speed == null || isNaN(speed)) && prev) {
      const dt = (t - prev.t) / 1000;
      speed = dt > 0 ? Geo.distance(prev.pos, pos) / dt : 0;
    }
    let heading = prev ? prev.heading : 0;
    if (c.heading != null && !isNaN(c.heading) && (speed || 0) > 1) heading = c.heading;
    else if (prev && Geo.distance(prev.pos, pos) > 4) heading = Geo.bearing(prev.pos, pos);

    S.fix = { pos, t, heading };
    Fusion.onGps(speed || 0, t);
    if (!S.pos) {
      S.pos = pos.slice();
      S.heading = heading;
      player.setLngLat(pos).addTo(map);
      if (S.follow) map.jumpTo({ center: pos, zoom: 16.5 });
      toastDone();
    }
    updateRouteProgress(pos);
  }

  // ---------- Demo mode ----------
  async function startDemo() {
    stopGps();
    stopDemo();
    S.source = 'demo';
    Fusion.reset();
    Fusion.axis = null; Fusion.axisConf = 0; // relearn the axis from scratch
    setFollow(true);
    let line = S.route && S.route.line;
    if (!line) {
      const from = S.pos || map.getCenter().toArray();
      const to = Geo.destination(from, Math.random() * 360, 2500);
      toast('Planning demo drive…');
      const r = await fetchRoute(from, to).catch(() => null);
      line = r ? r.line : [from, Geo.destination(from, 45, 1500), Geo.destination(from, 90, 2500)];
      if (r) setRoute({ ...r, dest: line[line.length - 1], name: 'Demo drive' });
    }
    S.pos = null; S.fix = null;
    S.sim = Simulator(line, onFix, (e) => Fusion.onMotion(e), () => { toast('Demo drive finished'); stopDemo(); startGps(); });
    S.sim.start();
    document.getElementById('btn-demo').textContent = 'Stop demo';
  }

  function stopDemo() {
    if (S.sim) S.sim.stop();
    S.sim = null;
    if (S.source === 'demo') S.source = null;
    document.getElementById('btn-demo').textContent = 'Demo mode';
  }
  function stopGps() {
    if (S.watchId != null) navigator.geolocation.clearWatch(S.watchId);
    S.watchId = null;
    if (S.source === 'gps') S.source = null;
  }

  // ---------- Camera loop ----------
  const interp = (curve, x) => {
    if (x <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) {
      if (x <= curve[i][0]) {
        const [x0, y0] = curve[i - 1], [x1, y1] = curve[i];
        return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      }
    }
    return curve[curve.length - 1][1];
  };
  const angleLerp = (a, b, t) => { const d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };
  const ease = (dt, rate) => 1 - Math.exp(-dt * rate);

  let lastFrame = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    Fusion.tick(dt);

    if (S.fix && S.pos) {
      // Prediction between GPS fixes using the fused speed
      const since = Math.min(1.5, (Date.now() - S.fix.t) / 1000);
      const target = Geo.destination(S.fix.pos, S.fix.heading, Fusion.v * since);
      const k = ease(dt, 5);
      S.pos = [S.pos[0] + (target[0] - S.pos[0]) * k, S.pos[1] + (target[1] - S.pos[1]) * k];
      S.heading = angleLerp(S.heading, S.fix.heading, ease(dt, 4));
      const mini = S.theme === 'mini';
      // Snap the arrow to the route when close (GPS is off by a few meters)
      let draw = S.pos;
      if (S.route) {
        const near = Geo.nearestOnLine(S.route.line, S.pos);
        S.near = near;
        // Up to 20 m: on the route with its bearing. From 20 to 40 m: blend.
        const t = near.dist < 20 ? 1 : Math.max(0, 1 - (near.dist - 20) / 20);
        if (t > 0) {
          draw = [S.pos[0] + (near.point[0] - S.pos[0]) * t, S.pos[1] + (near.point[1] - S.pos[1]) * t];
          const l = S.route.line;
          const segBearing = Geo.bearing(l[near.index], l[near.index + 1]);
          S.heading = angleLerp(S.heading, segBearing, ease(dt, 6) * t);
        }
      }
      S.drawPos = draw;
      player.setLngLat(draw).setRotation(mini ? S.heading - map.getBearing() : S.heading);

      if (S.follow) {
        const kmh = Fusion.v * 3.6;
        const opts = { center: S.drawPos };
        if (Date.now() > S.userZoomUntil) {
          S.cam.zoom += (interp(CAMERA[S.theme].zoom, kmh) - S.cam.zoom) * ease(dt, 1.2);
          opts.zoom = S.cam.zoom;
        } else {
          S.cam.zoom = map.getZoom();
        }
        const pitchTarget = S.view3d ? interp(CAMERA[S.theme].pitch, kmh) : 0;
        S.cam.pitch += (pitchTarget - S.cam.pitch) * ease(dt, 2);
        S.cam.bearing = angleLerp(S.cam.bearing, S.headingUp ? S.heading : 0, ease(dt, 2.5));
        opts.pitch = S.cam.pitch;
        opts.bearing = S.cam.bearing;
        map.jumpTo(opts);
      }
    }
    updateHud();
    updateFrameHud();
    trimRoute(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function setFollow(on) {
    S.follow = on;
    document.getElementById('btn-recenter').hidden = on || !S.source;
    // While following, pinching can't twist the map (the camera owns the heading)
    if (on) map.touchZoomRotate.disableRotation(); else map.touchZoomRotate.enableRotation();
    if (on) {
      S.cam.zoom = map.getZoom();
      S.cam.pitch = map.getPitch();
      S.cam.bearing = map.getBearing();
      map.setPadding({ top: Math.round(map.getContainer().clientHeight * CAMERA[S.theme].padTop), bottom: 0, left: 0, right: 0 });
    } else {
      map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    }
  }
  window.addEventListener('resize', () => { if (S.follow) setFollow(true); });

  // ---------- Minimap frame: distance, destination and north on the edge ----------
  const frameEl = document.getElementById('frame');
  const fDist = document.getElementById('frame-dist');
  const fDest = document.getElementById('frame-dest');
  const fNorth = document.getElementById('frame-north');

  /** Point where a ray from `o` heading `angle` (degrees, 0 = up) hits the edge. */
  function edgePoint(o, angle, W, H, m) {
    const a = (angle * Math.PI) / 180;
    const dx = Math.sin(a), dy = -Math.cos(a);
    const tx = dx > 0 ? (W - m - o.x) / dx : dx < 0 ? (m - o.x) / dx : Infinity;
    const ty = dy > 0 ? (H - m - o.y) / dy : dy < 0 ? (m - o.y) / dy : Infinity;
    const t = Math.max(0, Math.min(tx, ty));
    return avoidHud({ x: o.x + dx * t, y: o.y + dy * t }, W, H, m);
  }

  // Edge areas taken by the speedometer and buttons: indicators steer around them
  let hudRects = [];
  function measureHud() {
    const f = frameEl.getBoundingClientRect();
    hudRects = ['#speedo', '#btn-menu', '#turn-card', '#frame-dist']
      .map((sel) => document.querySelector(sel).getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left - f.left - 14, r: r.right - f.left + 14, t: r.top - f.top - 14, b: r.bottom - f.top + 14 }));
  }
  window.addEventListener('resize', measureHud);
  function avoidHud(p, W, H, m) {
    for (const z of hudRects) {
      if (p.x < z.l || p.x > z.r || p.y < z.t || p.y > z.b) continue;
      const onSide = p.x <= m + 1 || p.x >= W - m - 1;
      if (onSide) p.y = z.t < H / 2 ? z.b : z.t;                // on a side: go below or above
      else p.x = z.l < W / 2 && z.l <= m ? z.r : z.l;          // at the bottom: shift to the free side
    }
    return p;
  }

  function updateFrameHud() {
    if (S.theme !== 'mini') return;
    if (!hudRects.length) measureHud();
    const W = frameEl.clientWidth, H = frameEl.clientHeight;
    const here = S.drawPos || S.pos || map.getCenter().toArray();
    const o = map.project(here);
    if (!isFinite(o.x)) return;
    const bearing = map.getBearing();

    // North
    const n = edgePoint(o, -bearing, W, H, 22 * S.iconScale);
    fNorth.style.transform = `translate(${n.x}px, ${n.y}px)`;

    // Distance and destination
    if (S.route) {
      const m = S.routeLeft;
      fDist.hidden = false;
      fDist.firstChild.textContent = m >= 1000 ? (m / 1000).toFixed(2) + ' km' : Math.round(m) + ' m';
      const d = map.project(S.route.dest);
      const near = Geo.distance(here, S.route.dest) < 600;
      const inside = d.x > 16 && d.x < W - 16 && d.y > 16 && d.y < H - 16;
      if (near && inside) {
        fDest.hidden = true;
      } else {
        const p = edgePoint(o, Geo.bearing(here, S.route.dest) - bearing, W, H, 22 * S.iconScale);
        fDest.hidden = false;
        fDest.style.transform = `translate(${p.x}px, ${p.y}px)`;
      }
    } else {
      fDist.hidden = true;
      fDest.hidden = true;
    }

    // Nearby user markers that are off screen: pinned to the edge
    let used = 0;
    for (const m of saved) {
      const ll = [m.lng, m.lat];
      const dist = Geo.distance(here, ll);
      if (dist > 2500) continue;
      const p = map.project(ll);
      const inside = p.x > 20 && p.x < W - 20 && p.y > 20 && p.y < H - 20 && dist < 500;
      const mk = savedEls.get(m.id);
      if (mk) mk.getElement().style.visibility = inside ? '' : 'hidden';
      if (inside) continue;
      let el = edgePool[used];
      if (!el) { el = document.createElement('div'); el.className = 'frame-blip'; frameEl.appendChild(el); edgePool.push(el); }
      if (el.dataset.cat !== m.cat) { el.innerHTML = blipSVG(m.cat); el.dataset.cat = m.cat; }
      const e = edgePoint(o, Geo.bearing(here, ll) - bearing, W, H, 16 * S.iconScale);
      el.style.transform = `translate(${e.x}px, ${e.y}px)`;
      el.hidden = false;
      used++;
    }
    for (let i = used; i < edgePool.length; i++) edgePool[i].hidden = true;
  }
  const edgePool = [];

  // Saved marker names, like the map's place names, only appear when zoomed in close
  function updateMarkerNames() {
    document.body.classList.toggle('show-names', map.getZoom() >= window.IFRUT_LABEL_ZOOM);
  }
  map.on('zoom', updateMarkerNames);
  updateMarkerNames();
  document.getElementById('btn-clear-route').addEventListener('click', () => clearRoute());

  // If the user drags the map, stop following. A two-finger pinch only zooms:
  // MapLibre also reports it as a drag/rotate, which used to drop follow mode
  // and show "Recenter" every time you zoomed while navigating.
  const pinch = (e) => {
    const t = e.originalEvent && e.originalEvent.touches;
    return !!(t && t.length > 1);
  };
  map.on('dragstart', (e) => { if (e.originalEvent && S.follow && !pinch(e)) setFollow(false); });
  map.on('rotatestart', (e) => { if (e.originalEvent && S.follow && !pinch(e)) setFollow(false); });
  map.on('zoomstart', (e) => { if (e.originalEvent && S.follow) S.userZoomUntil = Date.now() + 8000; });
  map.on('wheel', () => { if (S.follow) S.userZoomUntil = Date.now() + 8000; });
  document.getElementById('btn-recenter').addEventListener('click', () => setFollow(true));

  // ---------- HUD ----------
  const speedNum = document.getElementById('speed-num');
  const speedSrc = document.getElementById('speed-src');
  const debugEl = document.getElementById('debug');
  let lastDebug = 0;

  function updateHud() {
    speedNum.textContent = S.source ? Math.round(Fusion.v * 3.6) : '–';
    const imu = Fusion.active();
    speedSrc.textContent = !S.source ? 'NO GPS' : S.source === 'demo' ? (imu ? 'DEMO+IMU' : 'DEMO') : imu ? 'GPS+IMU' : 'GPS';
    speedSrc.classList.toggle('imu', imu);

    const now = performance.now();
    if (!debugEl.hidden && now - lastDebug > 200) {
      lastDebug = now;
      const ax = Fusion.axis ? Fusion.axis.map((c) => c.toFixed(2)).join(', ') : '—';
      debugEl.textContent =
        `source     ${S.source || '—'}\n` +
        `v GPS      ${(Fusion.vGps * 3.6).toFixed(1)} km/h\n` +
        `v fused    ${(Fusion.v * 3.6).toFixed(1)} km/h\n` +
        `a long.    ${Fusion.aLong.toFixed(2)} m/s²\n` +
        `IMU        ${Fusion.imu ? 'yes' : 'no'} · axis ${Fusion.active() ? 'learned' : `learning (${Fusion.axisConf}/2)`}\n` +
        `axis       ${ax}\n` +
        `still      ${Fusion.still ? 'yes' : 'no'}\n` +
        `zoom       ${map.getZoom().toFixed(2)}  pitch ${map.getPitch().toFixed(0)}°`;
    }
  }

  // ---------- Routing ----------
  const emptyLine = () => ({ type: 'FeatureCollection', features: [] });

  async function fetchRoute(from, to) {
    const url = `${OSRM}${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson&steps=true`;
    // With a timeout: the public OSRM server sometimes doesn't answer
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error('ruta');
    const data = await r.json();
    const route = data.routes && data.routes[0];
    if (!route) throw new Error('sin ruta');
    const steps = route.legs.flatMap((l) => l.steps).map((st) => ({
      type: st.maneuver.type, mod: st.maneuver.modifier, exit: st.maneuver.exit, loc: st.maneuver.location, name: st.name
    }));
    return { line: route.geometry.coordinates, length: route.distance, duration: route.duration, steps };
  }

  /** Route to `dest`. `cat` is set when the destination is a waypoint (an icon). */
  async function goTo(dest, name, cat) {
    const from = S.pos || (S.fix && S.fix.pos) || map.getCenter().toArray();
    try {
      const r = await fetchRoute(from, dest);
      setRoute({ ...r, dest, name, cat: cat || null });
      toastDone();
      if (S.fullmap) {
        fitFullmap();
      } else if (!S.source) {
        const b = r.line.reduce((bb, c) => bb.extend(c), new maplibregl.LngLatBounds(r.line[0], r.line[0]));
        map.fitBounds(b, { padding: { top: 140, bottom: 140, left: 60, right: 60 }, pitch: 40 });
      } else {
        setFollow(true);
      }
    } catch (e) {
      toast('Could not calculate the route');
    }
  }

  function setRoute(r) {
    // Place each maneuver along the route to know how far it is
    (r.steps || []).forEach((st) => { st.along = Geo.nearestOnLine(r.line, st.loc).along; });
    S.route = r;
    S.offRouteCount = 0;
    const src = map.getSource('route');
    r.drawLine = roundCorners(r.line);
    r.drawIdx = 0;
    if (src) src.setData(routeGeo(r.drawLine));
    // Destination: a dot on the street, or the waypoint icon with a ring
    map.getSource('dest')?.setData(destGeo());
    showWaypointDest();
    document.getElementById('btn-clear-route').hidden = false;
    document.getElementById('route-card').hidden = false;
    document.getElementById('route-name').textContent = r.name || 'Destination';
    showRouteMeta(r.length, r.duration);
    showTurn(r, 0);
  }

  // ---------- Waypoint destination ----------
  // Routes to a waypoint are drawn cyan and the waypoint gets a still
  // circle of four cyan arcs around its icon (also on the minimap edge pin).
  const WAYPOINT_ROUTE = '#46e8dc';
  // Circle of four still arcs (top, right, bottom, left), with some room
  // between it and the icon's tile.
  const RING_SVG = `<svg class="wp-ring" viewBox="0 0 48 48">
    <circle cx="24" cy="24" r="21" fill="none" stroke="rgba(10,30,34,.55)" stroke-width="6.5"/>
    <circle cx="24" cy="24" r="21" fill="none" stroke="${WAYPOINT_ROUTE}" stroke-width="3.6"
      stroke-linecap="round" pathLength="100" stroke-dasharray="17 8" stroke-dashoffset="8.5"/></svg>`;
  const wpEl = document.createElement('div');
  wpEl.className = 'wp-dest';
  const wpMarker = new maplibregl.Marker({ element: wpEl });
  const isWaypoint = () => !!(S.route && S.route.cat);

  function applyRouteColor() {
    if (!map.getLayer('route-line')) return;
    if (isWaypoint()) map.setPaintProperty('route-line', 'line-color', WAYPOINT_ROUTE);
    else window.IFRUT_APPLY_THEME(map, S.palette);  // back to the theme's pink
  }
  function showWaypointDest() {
    applyRouteColor();
    if (map.getLayer('dest-dot')) map.setLayoutProperty('dest-dot', 'visibility', isWaypoint() ? 'none' : 'visible');
    fDest.classList.toggle('wp', isWaypoint());
    if (isWaypoint()) {
      const html = RING_SVG + blipSVG(S.route.cat);
      wpEl.innerHTML = html;
      fDest.innerHTML = html;
      wpMarker.setLngLat(S.route.dest).addTo(map);
    } else {
      wpMarker.remove();
      fDest.innerHTML = '';
    }
  }

  function clearRoute() {
    S.route = null;
    S.near = null;
    const src = map.getSource('route');
    if (src) src.setData(emptyLine());
    map.getSource('dest')?.setData(destGeo());
    showWaypointDest();
    document.getElementById('btn-clear-route').hidden = true;
    document.getElementById('route-card').hidden = true;
    showTurn(null);
  }
  document.getElementById('route-clear').addEventListener('click', clearRoute);

  function showRouteMeta(meters, seconds) {
    S.routeLeft = meters;
    document.getElementById('route-dist').textContent = meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : Math.round(meters / 10) * 10 + ' m';
    const min = Math.max(1, Math.round(seconds / 60));
    const eta = new Date(Date.now() + seconds * 1000).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' });
    document.getElementById('route-eta').textContent = `${min} min · arrive ${eta}`;
  }

  // Trims the part already driven from the smoothed (drawn) position, so the route
  // leaves right from the arrow even though GPS arrives once per second.
  let lastTrim = 0;
  function trimRoute(now) {
    const r = S.route;
    if (!r || !S.drawPos || now - lastTrim < 30) return;
    lastTrim = now;
    // Only search near the last segment so each frame stays cheap
    const dl = r.drawLine;
    const from = Math.max(0, (r.drawIdx || 0) - 5);
    const part = dl.slice(from, from + 250);
    const near = Geo.nearestOnLine(part, S.drawPos);
    if (near.dist > 40) { r.drawIdx = Geo.nearestOnLine(dl, S.drawPos).index; return; }
    r.drawIdx = from + near.index;
    let rest = [near.point, ...dl.slice(r.drawIdx + 1)];
    if (rest.length < 2) return;

    // The line starts ahead of the arrow: find the route point that is, on screen,
    // (arrow radius + cap radius + a margin) away from the marker.
    const o = map.project(S.drawPos);
    const z = map.getZoom();
    const capR = routeWidthPx(z) / 2 * Math.cos((map.getPitch() * Math.PI) / 180) + 2;
    const want = 17 + capR + 3;
    let lo = 0, hi = 60;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      const q = map.project(Geo.alongLine(rest, mid).point);
      if (Math.hypot(q.x - o.x, q.y - o.y) < want) lo = mid; else hi = mid;
    }
    const start = Geo.alongLine(rest, hi);
    rest = start.end ? [] : [start.point, ...rest.slice(start.index + 1)];

    const src = map.getSource('route');
    if (src) src.setData(rest.length > 1 ? routeGeo(rest) : emptyLine());
  }

  // Same width as the 'route-line' layer (exponential interpolation, base 1.8)
  const ROUTE_W = [[12, 3], [16, 8], [18, 18], [20, 42], [21, 64], [22, 96]];
  function routeWidthPx(z) {
    if (z <= ROUTE_W[0][0]) return ROUTE_W[0][1];
    for (let i = 1; i < ROUTE_W.length; i++) {
      const [z0, w0] = ROUTE_W[i - 1], [z1, w1] = ROUTE_W[i];
      if (z <= z1) { const t = (Math.pow(1.8, z - z0) - 1) / (Math.pow(1.8, z1 - z0) - 1); return w0 + (w1 - w0) * t; }
    }
    return ROUTE_W[ROUTE_W.length - 1][1];
  }

  /** Rounds the route corners with curves of up to `radius` meters, like in the game. */
  function roundCorners(line, radius = 10) {
    if (line.length < 3) return line;
    const out = [line[0]];
    for (let i = 1; i < line.length - 1; i++) {
      const p = line[i - 1], v = line[i], n = line[i + 1];
      const dPrev = Geo.distance(p, v), dNext = Geo.distance(v, n);
      const r = Math.min(radius, dPrev * 0.45, dNext * 0.45);
      if (r < 0.5) { out.push(v); continue; }
      const a = [v[0] + (p[0] - v[0]) * (r / dPrev), v[1] + (p[1] - v[1]) * (r / dPrev)];
      const b = [v[0] + (n[0] - v[0]) * (r / dNext), v[1] + (n[1] - v[1]) * (r / dNext)];
      for (let k = 0; k <= 6; k++) {               // quadratic Bézier curve a → v → b
        const t = k / 6, u = 1 - t;
        out.push([u * u * a[0] + 2 * u * t * v[0] + t * t * b[0], u * u * a[1] + 2 * u * t * v[1] + t * t * b[1]]);
      }
    }
    out.push(line[line.length - 1]);
    return out;
  }

  function updateRouteProgress(pos) {
    const r = S.route;
    if (!r) return;
    const near = Geo.nearestOnLine(r.line, pos);
    const left = Math.max(0, r.length - near.along);
    showRouteMeta(left, r.duration * (left / r.length));
    showTurn(r, near.along);

    if (left < 30) { toast('You have arrived'); clearRoute(); return; }
    // Reroute when we leave the route (real GPS only)
    if (S.source === 'gps') {
      S.offRouteCount = near.dist > 60 ? S.offRouteCount + 1 : 0;
      if (S.offRouteCount >= 3 && Date.now() - S.lastReroute > 15000) {
        S.lastReroute = Date.now();
        toast('Rerouting…');
        goTo(r.dest, r.name, r.cat);
      }
    }
  }

  // ---------- Turn card ----------
  const turnCard = document.getElementById('turn-card');
  const turnText = document.getElementById('turn-text');
  const turnDist = document.getElementById('turn-dist');
  const turnIcon = document.getElementById('turn-icon');
  const ARROWS = {
    left: 'M16 21V10.5a2.5 2.5 0 0 0-2.5-2.5H6.5M10 4.5 6.5 8l3.5 3.5',
    right: 'M8 21V10.5A2.5 2.5 0 0 1 10.5 8h7M14 4.5 17.5 8 14 11.5',
    'slight left': 'M15 21v-6.5L8.5 8M8 13V8h5',
    'slight right': 'M9 21v-6.5L15.5 8M16 13V8h-5',
    'sharp left': 'M16 4v10l-8 6M8 14v6h6',
    'sharp right': 'M8 4v10l8 6M16 14v6h-6',
    straight: 'M12 21V4M7 9l5-5 5 5',
    uturn: 'M8 21V9.5a4 4 0 0 1 8 0V14M12.5 10.5 16 14l3.5-3.5',
    roundabout: 'M12 21v-6M12 15a3.5 3.5 0 1 1 3.5-3.5V6M12.5 9.5 15.5 6l3 3.5',
    arrive: 'M8 21V4M8 4.5h9l-2.5 3.5 2.5 3.5H8'
  };
  const SIDE = { left: 'left', right: 'right', 'slight left': 'left', 'slight right': 'right',
    'sharp left': 'left', 'sharp right': 'right' };
  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

  function turnInfo(st) {
    const m = st.mod || 'straight';
    switch (st.type) {
      case 'arrive': return { text: 'Destination', icon: 'arrive' };
      case 'roundabout': case 'rotary': case 'roundabout turn':
        return { text: st.exit ? `Roundabout, ${ordinal(st.exit)} exit` : 'Enter the roundabout', icon: 'roundabout' };
      case 'fork': return { text: `Keep ${SIDE[m] || ''}`.trim(), icon: m.includes('left') ? 'slight left' : 'slight right' };
      case 'merge': return { text: 'Merge', icon: m.includes('left') ? 'slight left' : m.includes('right') ? 'slight right' : 'straight' };
      case 'on ramp': return { text: 'Take the ramp', icon: ARROWS[m] ? m : 'straight' };
      case 'off ramp': return { text: 'Take the exit', icon: ARROWS[m] ? m : 'slight right' };
      default:
        if (m === 'uturn') return { text: 'Make a U-turn', icon: 'uturn' };
        if (m === 'straight') return { text: 'Continue straight', icon: 'straight' };
        if (m.startsWith('slight')) return { text: `Bear ${SIDE[m]}`, icon: m };
        return { text: `Turn ${SIDE[m] || ''}`.trim(), icon: ARROWS[m] ? m : 'straight' };
    }
  }

  function showTurn(r, along) {
    const steps = r && r.steps ? r.steps.filter((st) => st.type !== 'depart') : [];
    const next = steps.find((st) => st.along > along + 3);
    const show = !!(r && next);
    if (turnCard.hidden === show) {
      turnCard.hidden = !show;
      document.body.classList.toggle('has-turn', show);
      setTimeout(() => { map.resize(); measureHud(); if (S.follow) setFollow(true); }, 30);
    }
    if (!show) return;
    const info = turnInfo(next);
    const d = Math.max(0, next.along - along);
    turnText.textContent = info.text;
    turnDist.textContent = d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 5) * 5 + ' m';
    turnIcon.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ARROWS[info.icon]}" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  // ---------- Search ----------
  /** Nominatim search, biased to the area around the user (or the map). */
  async function geocode(q, limit) {
    const c = S.pos || map.getCenter().toArray();
    const vb = [c[0] - 0.5, c[1] + 0.5, c[0] + 0.5, c[1] - 0.5].join(',');
    const url = `${NOMINATIM}?format=jsonv2&limit=${limit || 6}&accept-language=en&viewbox=${vb}&q=${encodeURIComponent(q)}`;
    return (await fetch(url)).json();
  }
  const searchForm = document.getElementById('search-form');
  const searchInput = document.getElementById('search-input');
  const resultsEl = document.getElementById('results');

  searchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) return;
    resultsEl.hidden = false;
    resultsEl.innerHTML = '<li class="r-sub">Searching…</li>';
    try {
      const list = await geocode(q);
      resultsEl.innerHTML = '';
      if (!list.length) { resultsEl.innerHTML = '<li class="r-sub">No results</li>'; return; }
      list.forEach((it) => {
        const li = document.createElement('li');
        const [name, ...rest] = it.display_name.split(', ');
        li.innerHTML = `<div class="r-name">${esc(name)}</div><div class="r-sub">${esc(rest.join(', '))}</div>`;
        li.addEventListener('click', () => {
          resultsEl.hidden = true;
          document.querySelector('.top').classList.remove('open');
          searchInput.value = '';
          searchInput.blur();
          goTo([+it.lon, +it.lat], name);
        });
        resultsEl.appendChild(li);
      });
    } catch (err) {
      resultsEl.innerHTML = '<li class="r-sub">Search failed</li>';
    }
  });
  searchInput.addEventListener('input', () => { if (!searchInput.value) resultsEl.hidden = true; });

  // ---------- User markers ----------
  let saved = load(MARKERS_KEY, []);
  const savedEls = new Map();
  let pending = null;
  let selectedCat = 'poi';

  function renderSavedMarkers() {
    savedEls.forEach((m) => m.remove());
    savedEls.clear();
    saved.forEach((m) => {
      const el = document.createElement('div');
      el.className = 'blip-marker';
      el.innerHTML = blipSVG(m.cat) + `<span class="blip-name">${esc(m.name)}</span>`;
      const pop = new maplibregl.Popup({ offset: 16, closeButton: true }).setDOMContent(popupContent(m));
      savedEls.set(m.id, new maplibregl.Marker({ element: el }).setLngLat([m.lng, m.lat]).setPopup(pop).addTo(map));
    });
  }

  function popupContent(m) {
    const div = document.createElement('div');
    div.innerHTML = `<div class="pop-title">${esc(m.name)}</div><div class="pop-cat">${esc(CATEGORIES[m.cat].label)}</div>
      <div class="pop-actions"><button class="btn primary" data-a="go">Go</button><button class="btn" data-a="del">Delete</button></div>`;
    div.querySelector('[data-a=go]').addEventListener('click', () => { savedEls.get(m.id).togglePopup(); goTo([m.lng, m.lat], m.name, m.cat); });
    div.querySelector('[data-a=del]').addEventListener('click', () => {
      saved = saved.filter((x) => x.id !== m.id);
      save(MARKERS_KEY, saved);
      renderSavedMarkers();
    });
    return div;
  }

  // Right-click / long-press: new marker
  map.on('contextmenu', (e) => {
    pending = e.lngLat;
    document.getElementById('f-name').value = '';
    document.getElementById('modal').hidden = false;
  });

  const fCats = document.getElementById('f-cats');
  Object.entries(CATEGORIES).forEach(([id, c]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cat-opt'; b.dataset.cat = id; b.title = c.label;
    b.innerHTML = blipSVG(id);
    b.addEventListener('click', () => selectCat(id));
    fCats.appendChild(b);
  });
  function selectCat(id) {
    selectedCat = id;
    fCats.querySelectorAll('.cat-opt').forEach((b) => b.classList.toggle('selected', b.dataset.cat === id));
    document.getElementById('f-cat-name').textContent = CATEGORIES[id].label;
  }
  selectCat('poi');

  document.getElementById('marker-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!pending) return;
    const name = document.getElementById('f-name').value.trim() || CATEGORIES[selectedCat].label;
    saved.push({ id: Date.now().toString(36), cat: selectedCat, name, lng: pending.lng, lat: pending.lat });
    save(MARKERS_KEY, saved);
    renderSavedMarkers();
    document.getElementById('modal').hidden = true;
    pending = null;
  });
  document.getElementById('f-cancel').addEventListener('click', () => { document.getElementById('modal').hidden = true; });

  // ---------- Buttons ----------
  applyThemeUi();


  // ---------- Pause menu ----------
  const pauseEl = document.getElementById('pause');
  let pauseTimer = 0;
  const setPause = (on) => {
    clearTimeout(pauseTimer);
    if (on) { pauseEl.classList.remove('closing'); pauseEl.hidden = false; return; }
    if (pauseEl.hidden) return;
    pauseEl.classList.add('closing');
    pauseTimer = setTimeout(() => { pauseEl.hidden = true; pauseEl.classList.remove('closing'); }, 160);
  };
  const showTab = (tab) => {
    pauseEl.querySelectorAll('.pnav').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    pauseEl.querySelectorAll('.ptab').forEach((t) => { t.hidden = t.dataset.tab !== tab; });
  };
  pauseEl.querySelectorAll('.pnav').forEach((b) => b.addEventListener('click', () => {
    if (!b.dataset.tab) return;
    if (b.dataset.tab === 'mapa') { setPause(false); setFullmap(true); }
    else if (b.dataset.tab === 'ajustes') openSettings();
    else showTab(b.dataset.tab);
  }));
  document.getElementById('btn-menu').addEventListener('click', () => {
    // From the expanded map, ☰ goes straight back to the live map
    if (S.fullmap) { setFullmap(false); return; }
    setPause(pauseEl.hidden || pauseEl.classList.contains('closing'));
  });
  document.getElementById('btn-resume').addEventListener('click', () => setPause(false));
  pauseEl.addEventListener('click', (e) => {
    // Tapping anywhere on the blurred area (outside the side bar and the
    // options list) closes the menu, like a "back" tap
    const onBlur = e.target === pauseEl || (e.target.closest('.pause-main') && !e.target.closest('.ptab'));
    if (onBlur || e.target.closest('[data-close]')) setPause(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (S.fullmap) { setFullmap(false); setPause(true); } else setPause(pauseEl.hidden || pauseEl.classList.contains('closing'));
  });

  // ---------- Full map: the whole map in the current style, top-down ----------
  function setFullmap(on) {
    S.fullmap = on;
    document.body.classList.toggle('fullmap', on);
    refreshPalette(false);
    map.resize();
    if (on) {
      setFollow(false);
      document.getElementById('btn-recenter').hidden = true;
      fitFullmap();
    } else {
      Guide.close();
      measureHud();
      if (S.source) setFollow(true);
    }
  }
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  function fitFullmap() {
    const pts = [];
    if (S.pos) pts.push(S.pos);
    if (S.route) pts.push(...S.route.line);
    if (pts.length > 1) {
      const b = pts.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(b, { padding: 70, pitch: 0, bearing: 0, maxZoom: 16, duration: 1100, easing: easeOutCubic });
    } else {
      map.easeTo({ center: S.pos || map.getCenter(), zoom: 14, pitch: 0, bearing: 0, duration: 1100, easing: easeOutCubic });
    }
  }

  // ---------- Expanded map guide (left rail) ----------
  // Slim icon rail by default. Tapping an icon opens its list: saved markers,
  // places of that group around the visible map, or a search box. Tapping a
  // row sets it as the destination.
  const Guide = (() => {
    const rail = document.getElementById('guide-rail');
    const panel = document.getElementById('guide-panel');
    const titleEl = document.getElementById('guide-title');
    const listEl = document.getElementById('guide-list');
    const searchEl = document.getElementById('guide-search');
    const qEl = document.getElementById('guide-q');
    const POI = window.IFRUT_POI_MAP;
    const W = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    const glyph = (cat) => `<svg viewBox="0 0 24 24">${CATEGORIES[cat].glyph}</svg>`;

    const TABS = [
      { id: 'search', title: 'Search', icon: `<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" ${W}/><path d="m15.5 15.5 5 5" ${W}/></svg>` },
      { id: 'personal', title: 'Personal', icon: `<svg viewBox="0 0 24 24"><path d="M12 3 19.5 20 12 16.2 4.5 20z" fill="#fff"/></svg>` },
      { id: 'Shops', title: 'Shops', icon: glyph('tienda') },
      { id: 'Services', title: 'Services', icon: glyph('gasolinera') },
      { id: 'Leisure', title: 'Leisure', icon: glyph('comida') },
      { id: 'Transport', title: 'Transport', icon: glyph('aeropuerto') },
      { id: 'Points', title: 'Points', icon: glyph('mision') }
    ];
    let current = null;
    let activeKey = null;

    TABS.forEach((t) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'gbtn'; b.dataset.g = t.id;
      b.title = t.title; b.setAttribute('aria-label', t.title);
      b.innerHTML = t.icon;
      b.addEventListener('click', () => (current === t.id ? close() : open(t.id)));
      rail.appendChild(b);
    });

    const here = () => S.pos || map.getCenter().toArray();
    const fmt = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m');

    function open(id) {
      current = id;
      const t = TABS.find((x) => x.id === id);
      rail.querySelectorAll('.gbtn').forEach((b) => b.classList.toggle('active', b.dataset.g === id));
      titleEl.textContent = t.title;
      titleEl.hidden = false;
      panel.hidden = false;
      // Restart the slide-in animation on every switch
      [panel, titleEl].forEach((el) => { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; });
      searchEl.hidden = id !== 'search';
      if (id === 'search') { render(lastResults, 'Type a place and press Enter'); qEl.focus(); } else refresh();
    }
    function close() {
      current = null;
      panel.hidden = true;
      titleEl.hidden = true;
      rail.querySelectorAll('.gbtn').forEach((b) => b.classList.remove('active'));
    }

    // ---- Places within 3 km of the user, whatever the map zoom ----
    // The map only loads tiles for what's on screen, so the guide reads the
    // same vector tiles itself for the whole circle (js/tilepoi.js) and loads
    // them again only after moving more than REFETCH.
    const RADIUS = 3000;
    const REFETCH = 600;
    const near = { center: null, list: [], loading: false, failed: false };

    async function loadNearby() {
      const c = here();
      if (near.loading || (near.center && Geo.distance(near.center, c) < REFETCH)) return;
      const src = map.getSource('omt');
      const template = src && src.tiles && src.tiles[0];
      if (!template) return;  // source not ready yet: the next refresh retries
      near.loading = true; near.failed = false;
      try {
        const raw = await window.IFRUT_TILE_POIS(template, c, RADIUS);
        near.list = raw.map((p) => ({
          name: p.name,
          cat: p.layer === 'aerodrome_label' ? 'aeropuerto' : POI[p.cls],
          ll: p.ll
        })).filter((p) => p.cat);
        near.center = c;
      } catch (err) {
        near.failed = true;
      }
      near.loading = false;
      refresh();
    }

    /** Places of a group within RADIUS: OSM results, plus map tiles and saved markers. */
    function placesOf(group) {
      const cats = new Set(Object.keys(CATEGORIES).filter((k) => CATEGORIES[k].group === group));
      const c = here();
      const out = [];
      const seen = new Set();
      const add = (name, cat, ll) => {
        if (!name || !cats.has(cat)) return;
        const d = Geo.distance(c, ll);
        if (d > RADIUS) return;
        const key = name.toLowerCase() + '|' + ll[0].toFixed(3) + ',' + ll[1].toFixed(3);
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ name, cat, ll, d });
      };
      saved.forEach((m) => add(m.name, m.cat, [m.lng, m.lat]));
      near.list.forEach((p) => add(p.name, p.cat, p.ll));
      // What's already in the map tiles (works offline, or before OSM answers)
      map.querySourceFeatures('omt', { sourceLayer: 'poi' }).forEach((f) => {
        add(f.properties['name:es'] || f.properties.name, POI[f.properties.class], f.geometry.coordinates);
      });
      map.querySourceFeatures('omt', { sourceLayer: 'aerodrome_label' }).forEach((f) => {
        add(f.properties['name:es'] || f.properties.name, 'aeropuerto', f.geometry.coordinates);
      });
      return out.sort((a, b) => a.d - b.d);
    }

    function refresh() {
      if (!current || current === 'search') return;
      if (current === 'personal') {
        const items = [];
        if (S.pos) items.push({ name: 'You', icon: TABS[1].icon, ll: S.pos, self: true });
        saved.forEach((m) => items.push({ name: m.name, cat: m.cat, ll: [m.lng, m.lat], d: Geo.distance(here(), [m.lng, m.lat]) }));
        render(items, 'No saved markers yet. Long-press the map to add one.');
      } else {
        loadNearby();
        const note = near.loading ? 'Loading places within 3 km…'
          : near.failed ? 'Could not load every place nearby' : null;
        render(placesOf(current), near.loading ? '' : 'Nothing within 3 km', note);
      }
    }

    let lastResults = [];
    searchEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = qEl.value.trim();
      if (!q) return;
      render([], 'Searching…');
      try {
        const list = await geocode(q, 10);
        lastResults = list.map((it) => {
          const ll = [+it.lon, +it.lat];
          return { name: it.display_name.split(', ')[0], cat: 'poi', plain: true, ll, d: Geo.distance(here(), ll) };
        });
        if (current === 'search') render(lastResults, 'No results');
      } catch (err) {
        if (current === 'search') render([], 'Search failed');
      }
    });

    function render(items, empty, note) {
      const scroll = listEl.scrollTop;
      listEl.innerHTML = '';
      if (note) {
        const li = document.createElement('li');
        li.className = 'gitem note' + (note.endsWith('…') ? ' busy' : '');
        li.innerHTML = `<span class="g-dot"></span>${esc(note)}`;
        listEl.appendChild(li);
      }
      if (!items.length) {
        if (empty) {
          const li = document.createElement('li');
          li.className = 'gitem note'; li.textContent = empty;
          listEl.appendChild(li);
        }
        return;
      }
      items.forEach((it) => {
        const li = document.createElement('li');
        const key = it.ll[0].toFixed(5) + ',' + it.ll[1].toFixed(5);
        li.className = 'gitem' + (key === activeKey ? ' active' : '');
        const icon = it.cat ? blipSVG(it.cat) : `<span class="gi">${it.icon}</span>`;
        li.innerHTML = `${icon}<span class="gname">${esc(it.name)}</span>${it.d != null ? `<span class="gdist">${fmt(it.d)}</span>` : ''}`;
        li.addEventListener('click', () => {
          listEl.querySelectorAll('.gitem.active').forEach((x) => x.classList.remove('active'));
          li.classList.add('active');
          activeKey = key;
          if (it.self) { map.easeTo({ center: it.ll, zoom: 16, duration: 700 }); return; }
          toast('Calculating route…');
          goTo(it.ll.slice(), it.name, it.plain ? null : it.cat);
        });
        listEl.appendChild(li);
      });
      listEl.scrollTop = scroll;
    }

    // The group lists follow the map: refresh when it stops moving
    // Without GPS the list centers on the map: reload it once it moved far enough
    map.on('moveend', () => {
      if (S.pos || !S.fullmap || !current || current === 'search' || current === 'personal') return;
      if (!near.center || Geo.distance(near.center, here()) >= REFETCH) refresh();
    });

    return { isOpen: () => !!current, close, refresh };
  })();

  // On the expanded map, tapping a place (or an icon) sets it as the destination
  map.on('click', (e) => {
    if (!S.fullmap) return;
    if (Guide.isOpen()) { Guide.close(); return; }
    const box = [[e.point.x - 14, e.point.y - 14], [e.point.x + 14, e.point.y + 14]];
    const layers = ['poi-icons', 'airport-icons'].filter((id) => map.getLayer(id));
    const poi = layers.length ? map.queryRenderedFeatures(box, { layers })[0] : null;
    const dest = poi ? poi.geometry.coordinates.slice() : e.lngLat.toArray();
    const name = (poi && poi.properties.name) || 'Destination';
    const cat = poi ? (poi.layer.id === 'airport-icons' ? 'aeropuerto' : (window.IFRUT_POI_MAP[poi.properties.class] || 'poi')) : null;
    toast('Calculating route…');
    goTo(dest, name, cat);
  });


  // ---------- Settings: full-screen section over the pause menu ----------
  // Rows show a value + "n / total" selector or an On/Off pink switch. The
  // highlighted row is described on the right; tabs group the rows.
  const setEl = document.getElementById('settings');
  // Palm silhouettes for the settings background, built like a real coconut
  // palm: a tapered, slightly bowed trunk with growth rings and a flared base;
  // a crown of pinnate fronds whose stem arches up and falls, with leaflets
  // hanging in a "V" (longest mid-frond); a couple of dry fronds drooping
  // along the trunk and a cluster of coconuts. Seeded, so it never changes.
  (function buildPalms(svg) {
    const NS = 'http://www.w3.org/2000/svg';
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const jit = (v) => (rnd() * 2 - 1) * v;
    const f = (n) => n.toFixed(1);
    const bez = (p0, p1, p2, p3, t) => {
      const u = 1 - t;
      return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
    };
    const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

    function trunk(x, y, cx, cy, bow, sc) {
      const p0 = [x, y], p3 = [cx, cy];
      const p1 = [x + bow * 0.2, y - (y - cy) * 0.35], p2 = [cx + bow, cy + (y - cy) * 0.3];
      const L = [], R = [];
      const N = 48;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const [px, py] = bez(p0, p1, p2, p3, t);
        const [qx, qy] = bez(p0, p1, p2, p3, Math.min(1, t + 0.01));
        const [tx, ty] = norm(qx - px, qy - py);
        // Taper, flare at the foot and slight bulges for the growth rings
        let w = (4.2 + 4.8 * Math.pow(1 - t, 1.3)) * sc;
        w += Math.max(0, 0.07 - t) / 0.07 * 6 * sc;
        w *= 1 + 0.07 * Math.abs(Math.sin(t * 58));
        L.push([px - ty * w, py + tx * w]);
        R.push([px + ty * w, py - tx * w]);
      }
      return 'M' + L.map((q) => f(q[0]) + ' ' + f(q[1])).join('L') + 'L' + R.reverse().map((q) => f(q[0]) + ' ' + f(q[1])).join('L') + 'Z';
    }

    // sgn: -1 left / 1 right; th: angle the stem leaves the crown at (deg, up
    // is positive); each third of the stem bends further down under its weight
    function frond(C, sgn, th, L, sc, dry) {
      const bendA = dry ? 25 : 38 + jit(6), bendB = dry ? 50 : 85 + jit(10);
      const step = (p, deg, k) => { const r = deg * Math.PI / 180; return [p[0] + sgn * Math.cos(r) * L * k, p[1] - Math.sin(r) * L * k]; };
      const p1 = step(C, th, 0.36);
      const p2 = step(p1, th - bendA, 0.36);
      const p3 = step(p2, th - bendB, 0.3);
      const P = (t) => bez(C, p1, p2, p3, t);
      // Stem: a thin tapered blade along the curve
      let d = '';
      const stemW = 1.6 * sc;
      const pts = [];
      for (let i = 0; i <= 20; i++) pts.push(P(i / 20));
      const up = [], dn = [];
      pts.forEach((q, i) => {
        const r = pts[Math.min(i + 1, 20)], l = pts[Math.max(i - 1, 0)];
        const [tx, ty] = norm(r[0] - l[0], r[1] - l[1]);
        const w = stemW * (1 - i / 22);
        up.push([q[0] - ty * w, q[1] + tx * w]); dn.push([q[0] + ty * w, q[1] - tx * w]);
      });
      d += 'M' + up.map((q) => f(q[0]) + ' ' + f(q[1])).join('L') + 'L' + dn.reverse().map((q) => f(q[0]) + ' ' + f(q[1])).join('L') + 'Z';
      // Leaflets on both sides
      const sides = { 1: '', '-1': '' };
      const count = dry ? 14 : 26;
      const lmax = L * (dry ? 0.16 : 0.19);
      for (let i = 0; i < count; i++) {
        const t = 0.07 + (i / count) * 0.92;
        const B = P(t), B2 = P(t + 0.01);
        const [tx, ty] = norm(B2[0] - B[0], B2[1] - B[1]);
        const len = lmax * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * t)), 0.75) * (0.85 + rnd() * 0.3);
        const lw = 1.25 * sc * (1 - t * 0.5);
        for (const side of [1, -1]) {
          const nx = -ty * side, ny = tx * side;
          const g = dry ? 1.4 : 0.55;
          const [dx, dy] = norm(tx * 0.85 + nx * 0.6, ty * 0.85 + ny * 0.6 + g);
          const tip = [B[0] + dx * len, B[1] + dy * len + len * 0.12];
          const mid = [B[0] + dx * len * 0.5 - ny * len * 0.06, B[1] + dy * len * 0.5 + len * 0.02];
          sides[side] += `M${f(B[0] - tx * lw)} ${f(B[1] - ty * lw)}Q${f(mid[0] - tx * lw)} ${f(mid[1] - ty * lw)} ${f(tip[0])} ${f(tip[1])}` +
            `Q${f(mid[0] + tx * lw)} ${f(mid[1] + ty * lw)} ${f(B[0] + tx * lw)} ${f(B[1] + ty * lw)}Z`;
        }
      }
      return [d, sides[1], sides[-1]];
    }

    // [base x, height, lean, scale, opacity]
    const palms = [[470, 215, -0.2, 0.62, 0.42], [610, 345, -0.1, 0.95, 0.6], [800, 265, 0.16, 0.8, 0.48], [945, 390, 0.06, 1.05, 0.55]];
    for (const [x, h, lean, sc, op] of palms) {
      const y = 620;
      const C = [x + lean * h, y - h];
      const parts = [trunk(x, y, C[0], C[1], lean * h * 0.35 + jit(10), sc)];
      const L = h * 0.58;
      // [side, exit angle, length]: a star of fronds, longest near horizontal,
      // short ones toward/away from us, and a young spear leaf near the top
      const fronds = [[-1, 62, 0.7], [-1, 38, 0.95], [-1, 14, 1], [-1, -12, 0.85],
        [1, 70, 0.62], [1, 44, 0.9], [1, 20, 1], [1, -6, 0.9], [1, -30, 0.7], [-1, 84, 0.45]];
      for (const [sg, th, k] of fronds) parts.push(...frond(C, sg, th + jit(7), L * k * (0.9 + rnd() * 0.2), sc, false));
      parts.push(...frond(C, -1, -62 + jit(6), L * 0.42, sc, true), ...frond(C, 1, -70 + jit(6), L * 0.38, sc, true));
      let d = '';
      // Coconuts under the crown
      for (let k = 0; k < 4; k++) {
        const r = (3.4 + rnd()) * sc;
        const cx = C[0] + (k - 1.5) * 5 * sc + jit(1.5), cy = C[1] + (5 + (k % 2) * 4) * sc;
        d += `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
      }
      const g = document.createElementNS(NS, 'g');
      g.setAttribute('class', 'palm');
      g.setAttribute('opacity', op);
      parts.push(d);
      for (const pd of parts) {
        if (!pd) continue;
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', pd); path.setAttribute('fill', 'currentColor');
        g.append(path);
      }
      svg.append(g);
    }
  })(document.getElementById('set-palms'));
  const setSel = (btn, val, n, total) => {
    btn.querySelector('.s-val').textContent = val;
    btn.querySelector('.s-n').textContent = n + ' / ' + total;
  };
  const setTog = (btn, on) => {
    btn.classList.toggle('on', on);
    btn.querySelector('.s-val').textContent = on ? 'On' : 'Off';
  };
  const setTabs = [...setEl.querySelectorAll('.set-tab')];
  const setSecs = [...setEl.querySelectorAll('.set-sec')];
  const setDesc = document.getElementById('set-desc');
  let setGroup = 'map';
  const visRows = () => [...setEl.querySelectorAll(`.set-sec[data-group="${setGroup}"] .srow`)];
  const pickRow = (row) => {
    const rows = visRows();
    if (row.classList.contains('sel') && setDesc.textContent.trim()) return;
    setEl.querySelectorAll('.srow').forEach((r) => r.classList.toggle('sel', r === row));
    document.getElementById('set-idx').textContent = rows.indexOf(row) + 1;
    document.getElementById('set-desc-title').textContent = row.dataset.title;
    document.getElementById('set-desc-text').innerHTML = row.dataset.desc;
    setDesc.classList.remove('swap'); void setDesc.offsetWidth; setDesc.classList.add('swap');
  };
  const showGroup = (g) => {
    setGroup = g;
    setTabs.forEach((t) => t.classList.toggle('active', t.dataset.group === g));
    setSecs.forEach((sec) => { sec.hidden = sec.dataset.group !== g; });
    const rows = visRows();
    rows.forEach((r, i) => r.style.setProperty('--i', i));
    document.getElementById('set-total').textContent = rows.length;
    pickRow(rows[0]);
  };
  setTabs.forEach((t) => t.addEventListener('click', () => showGroup(t.dataset.group)));
  setEl.querySelectorAll('.srow').forEach((r) => {
    r.addEventListener('mouseenter', () => pickRow(r));
    r.addEventListener('focus', () => pickRow(r));
  });
  let setTimer = 0;
  const openSettings = () => {
    clearTimeout(setTimer);
    setEl.classList.remove('closing');
    setEl.hidden = false;
    showGroup('map');
  };
  const closeSettings = () => {
    if (setEl.hidden) return;
    setEl.classList.add('closing');
    setTimer = setTimeout(() => { setEl.hidden = true; setEl.classList.remove('closing'); }, 200);
  };
  document.getElementById('set-back').addEventListener('click', closeSettings);
  // Keyboard: Q/E tabs, up/down rows, left/right/Enter change, R restore, Esc back
  document.addEventListener('keydown', (e) => {
    if (setEl.hidden || setEl.classList.contains('closing')) return;
    const k = e.key.toLowerCase();
    const rows = visRows();
    const cur = rows.findIndex((r) => r.classList.contains('sel'));
    const gi = setTabs.findIndex((t) => t.dataset.group === setGroup);
    if (k === 'escape') { e.stopImmediatePropagation(); closeSettings(); }
    else if (k === 'q' || k === 'e') showGroup(setTabs[(gi + (k === 'e' ? 1 : -1) + setTabs.length) % setTabs.length].dataset.group);
    else if (k === 'arrowdown' || k === 'arrowup') { e.preventDefault(); rows[(cur + (k === 'arrowdown' ? 1 : -1) + rows.length) % rows.length].focus(); }
    else if ((k === 'arrowleft' || k === 'arrowright') && rows[cur]) { e.preventDefault(); rows[cur].dispatchEvent(new MouseEvent('click', { bubbles: true, detail: k === 'arrowleft' ? -1 : 1 })); }
    else if (k === 'r') document.getElementById('set-restore').click();
  }, true);

  const btnView = document.getElementById('btn-view');
  btnView.addEventListener('click', () => {
    S.view3d = !S.view3d;
    setSel(btnView, S.view3d ? '3D' : '2D', S.view3d ? 2 : 1, 2);
    if (!S.follow) map.easeTo({ pitch: S.view3d ? 55 : 0 });
  });
  // Turn indicator position (Display settings): top, bottom or hidden
  const TURN_POS = ['Top', 'Bottom', 'Hidden'];
  S.turnPos = Math.min(2, Math.max(0, load('ifrut.gps.turnPos', 0) | 0));
  const btnTurn = document.getElementById('btn-turn');
  const applyTurnPos = () => {
    setSel(btnTurn, TURN_POS[S.turnPos], S.turnPos + 1, TURN_POS.length);
    document.body.classList.toggle('turn-bottom', S.turnPos === 1);
    document.body.classList.toggle('turn-off', S.turnPos === 2);
    measureHud();
  };
  applyTurnPos();
  btnTurn.addEventListener('click', (e) => {
    const back = e.detail === -1 || (e.target.closest && e.target.closest('.s-arr') === btnTurn.querySelectorAll('.s-arr')[0]);
    S.turnPos = (S.turnPos + (back ? -1 : 1) + TURN_POS.length) % TURN_POS.length;
    save('ifrut.gps.turnPos', S.turnPos);
    applyTurnPos();
  });
  const btnBuildings = document.getElementById('btn-buildings');
  const buildingsLabel = () => setTog(btnBuildings, S.buildings3d);
  buildingsLabel();
  btnBuildings.addEventListener('click', () => {
    S.buildings3d = !S.buildings3d;
    save('ifrut.gps.buildings3d', S.buildings3d);
    buildingsLabel();
    if (map.getLayer('bg')) {
      window.IFRUT_SET_BUILDINGS_3D(S.buildings3d, map, S.palette);
      if (isWaypoint()) applyRouteColor();
    } else window.IFRUT_SET_BUILDINGS_3D(S.buildings3d);
    toast(S.buildings3d ? '3D buildings on' : '3D buildings off');
  });
  const btnIcons = document.getElementById('btn-icons');
  const iconsLabel = () => setSel(btnIcons, ICON_SIZES[S.iconSize][0], S.iconSize + 1, ICON_SIZES.length);
  iconsLabel();
  btnIcons.addEventListener('click', (e) => {
    // Left arrow (mouse or key) goes down a size, anything else goes up; it wraps
    const back = e.detail === -1 || (e.target.closest && e.target.closest('.s-arr') === btnIcons.querySelectorAll('.s-arr')[0]);
    S.iconSize = (S.iconSize + (back ? -1 : 1) + ICON_SIZES.length) % ICON_SIZES.length;
    S.iconScale = ICON_SIZES[S.iconSize][1];
    save('ifrut.gps.iconSize', S.iconSize);
    document.documentElement.style.setProperty('--icon-scale', S.iconScale);
    window.IFRUT_SET_ICON_SCALE(S.iconScale, map);
    iconsLabel();
  });
  const btnTime = document.getElementById('btn-time');
  const timeLabel = () => setSel(btnTime, MAP_TIMES[S.mapTime], S.mapTime + 1, MAP_TIMES.length);
  timeLabel();
  btnTime.addEventListener('click', (e) => {
    const back = e.detail === -1 || (e.target.closest && e.target.closest('.s-arr') === btnTime.querySelectorAll('.s-arr')[0]);
    S.mapTime = (S.mapTime + (back ? -1 : 1) + MAP_TIMES.length) % MAP_TIMES.length;
    save('ifrut.gps.mapTime', S.mapTime);
    timeLabel();
    refreshPalette(false);
  });
  const btnNorth = document.getElementById('btn-north');
  btnNorth.addEventListener('click', () => {
    S.headingUp = !S.headingUp;
    setSel(btnNorth, S.headingUp ? 'Heading up' : 'North up', S.headingUp ? 1 : 2, 2);
    if (!S.follow) map.easeTo({ bearing: 0 });
    toast(S.headingUp ? 'Heading up' : 'North up');
  });
  document.getElementById('btn-demo').addEventListener('click', () => {
    if (S.sim) { stopDemo(); toast('Demo stopped'); startGps(); } else startDemo();
  });
  const btnDebug = document.getElementById('btn-debug');
  btnDebug.addEventListener('click', () => {
    debugEl.hidden = !debugEl.hidden;
    setTog(btnDebug, !debugEl.hidden);
  });
  document.getElementById('set-restore').addEventListener('click', () => {
    if (!S.view3d) btnView.click();
    if (!S.headingUp) btnNorth.click();
    if (S.buildings3d) btnBuildings.click();
    if (!debugEl.hidden) btnDebug.click();
    if (S.iconSize !== 1) { S.iconSize = 0; btnIcons.click(); }
    if (S.mapTime !== 0) { S.mapTime = 2; btnTime.click(); }
    if (S.turnPos !== 0) { S.turnPos = 2; btnTurn.click(); }
    toast('Settings restored');
  });

  // ---------- Keep screen on ----------
  async function requestWakeLock() {
    try { if ('wakeLock' in navigator) S.wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.source === 'gps') requestWakeLock();
  });

  // ---------- Utilities ----------
  let toastTimer;
  /** Status message. Messages ending in "…" are "busy" and get a loading animation. */
  function toast(msg) {
    const t = document.getElementById('toast');
    const busy = msg.endsWith('…');
    t.innerHTML = `<span class="t-dot"></span><span>${esc(msg)}</span>`;
    t.classList.toggle('busy', busy);
    t.classList.remove('leaving');
    // Replay the entrance animation if it was already showing
    if (!t.hidden) { t.style.animation = 'none'; void t.offsetWidth; t.style.animation = ''; }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('leaving');
      toastTimer = setTimeout(() => { t.hidden = true; t.classList.remove('leaving'); }, 200);
    }, busy ? 4000 : 2600);
  }
  /** The task a "busy" message was about finished: let it slide out now. */
  function toastDone() {
    const t = document.getElementById('toast');
    if (t.hidden || !t.classList.contains('busy')) return;
    clearTimeout(toastTimer);
    t.classList.add('leaving');
    toastTimer = setTimeout(() => { t.hidden = true; t.classList.remove('leaving'); }, 200);
  }
  function load(k, f) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } }
  function save(k, v) { localStorage.setItem(k, JSON.stringify(v)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
})();
