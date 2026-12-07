/*
 * Reads named places (POIs) straight from the map's vector tiles, for an area
 * around a point, whatever the map is showing or how far it is zoomed.
 *
 * The tiles are Mapbox Vector Tiles (protobuf). Only what the guide needs is
 * decoded: the "poi" and "aerodrome_label" layers, their tags and the first
 * point of each feature. No library needed.
 */
(function () {
  const Z = 14;                       // the source's max zoom: every POI is in it
  const LAYERS = new Set(['poi', 'aerodrome_label']);
  const cache = new Map();            // "x/y" → Promise<places[]>

  // ---- Minimal protobuf reader ----
  function Reader(buf) { this.b = buf; this.p = 0; }
  Reader.prototype.varint = function () {
    let v = 0, mul = 1, byte;
    do { byte = this.b[this.p++]; v += (byte & 0x7f) * mul; mul *= 128; } while (byte & 0x80);
    return v;
  };
  Reader.prototype.skip = function (wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.p += 8;
    else if (wire === 2) this.p += this.varint();
    else if (wire === 5) this.p += 4;
  };
  Reader.prototype.bytes = function () { const n = this.varint(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; };
  const utf8 = new TextDecoder();
  const zigzag = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

  function readValue(buf) {
    const r = new Reader(buf);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let v = null;
    while (r.p < buf.length) {
      const tag = r.varint(), f = tag >> 3, w = tag & 7;
      if (f === 1) v = utf8.decode(r.bytes());
      else if (f === 2) { v = view.getFloat32(r.p, true); r.p += 4; }
      else if (f === 3) { v = view.getFloat64(r.p, true); r.p += 8; }
      else if (f === 4 || f === 5) v = r.varint();
      else if (f === 6) v = zigzag(r.varint());
      else if (f === 7) v = !!r.varint();
      else r.skip(w);
    }
    return v;
  }

  function readLayer(buf, tx, ty, out) {
    const r = new Reader(buf);
    let name = '', extent = 4096;
    const keys = [], values = [], feats = [];
    while (r.p < buf.length) {
      const tag = r.varint(), f = tag >> 3, w = tag & 7;
      if (f === 1) name = utf8.decode(r.bytes());
      else if (f === 2) feats.push(r.bytes());
      else if (f === 3) keys.push(utf8.decode(r.bytes()));
      else if (f === 4) values.push(readValue(r.bytes()));
      else if (f === 5) extent = r.varint();
      else r.skip(w);
    }
    if (!LAYERS.has(name)) return;
    const n = Math.pow(2, Z);
    for (const fb of feats) {
      const fr = new Reader(fb);
      const props = {};
      let x = null, y = null;
      while (fr.p < fb.length) {
        const tag = fr.varint(), f = tag >> 3, w = tag & 7;
        if (f === 2) {
          const tags = new Reader(fr.bytes());
          while (tags.p < tags.b.length) { const k = tags.varint(), v = tags.varint(); props[keys[k]] = values[v]; }
        } else if (f === 4) {
          const g = new Reader(fr.bytes());
          const cmd = g.varint();
          if ((cmd & 7) === 1) { x = zigzag(g.varint()); y = zigzag(g.varint()); }
        } else fr.skip(w);
      }
      if (x == null || !props.name) continue;
      const px = (tx + x / extent) / n, py = (ty + y / extent) / n;
      const lng = px * 360 - 180;
      const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * py))) * 180 / Math.PI;
      out.push({ layer: name, name: props['name:es'] || props.name, cls: props.class, ll: [lng, lat] });
    }
  }

  async function loadTile(template, x, y) {
    const res = await fetch(template.replace('{z}', Z).replace('{x}', x).replace('{y}', y));
    if (!res.ok) return [];
    let buf = new Uint8Array(await res.arrayBuffer());
    // Some servers send the tile still gzipped
    if (buf[0] === 0x1f && buf[1] === 0x8b && 'DecompressionStream' in window) {
      const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      buf = new Uint8Array(await new Response(s).arrayBuffer());
    }
    const r = new Reader(buf);
    const out = [];
    while (r.p < buf.length) {
      const tag = r.varint();
      if (tag >> 3 === 3) readLayer(r.bytes(), x, y, out); else r.skip(tag & 7);
    }
    return out;
  }

  /** Places in every z14 tile touching the circle (center [lng,lat], radius m). */
  window.IFRUT_TILE_POIS = async function (template, center, radius) {
    const n = Math.pow(2, Z);
    const dLat = radius / 111320, dLng = radius / (111320 * Math.cos(center[1] * Math.PI / 180));
    const tx = (lng) => Math.floor((lng + 180) / 360 * n);
    const ty = (lat) => { const s = Math.sin(lat * Math.PI / 180); return Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n); };
    const jobs = [];
    for (let x = tx(center[0] - dLng); x <= tx(center[0] + dLng); x++) {
      for (let y = ty(center[1] + dLat); y <= ty(center[1] - dLat); y++) {
        const key = x + '/' + y;
        if (!cache.has(key)) cache.set(key, loadTile(template, x, y).catch(() => { cache.delete(key); return []; }));
        jobs.push(cache.get(key));
      }
    }
    return (await Promise.all(jobs)).flat();
  };
})();
