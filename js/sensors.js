/*
 * Sensores: GPS + acelerómetro.
 *
 * El acelerómetro solo no sirve para medir velocidad (el error crece en segundos
 * y no sabemos cómo está montado el teléfono). Por eso:
 *   - La velocidad base es la del GPS (≈1 lectura por segundo).
 *   - El acelerómetro aprende solo cuál es el eje "hacia adelante" del auto,
 *     comparando sus lecturas con los cambios de velocidad del GPS.
 *   - Una vez aprendido, integra la aceleración entre lecturas del GPS para que
 *     la velocidad (y el zoom) reaccionen al instante al acelerar o frenar.
 *   - Cada lectura nueva del GPS corrige el desvío acumulado.
 */
(function () {
  'use strict';

  const norm = (v) => Math.hypot(v[0], v[1], v[2]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  const Fusion = {
    v: 0,            // velocidad fusionada (m/s)
    vGps: 0,         // última velocidad del GPS (m/s)
    tGps: 0,         // momento de esa lectura (ms)
    axis: null,      // eje "adelante" aprendido, en coordenadas del teléfono
    axisConf: 0,     // cuántas veces se confirmó el eje
    aLong: 0,        // aceleración longitudinal filtrada (m/s²)
    imu: false,      // ¿llegan datos del acelerómetro?
    still: false,    // ¿el teléfono está quieto?
    gravity: null,
    accSum: [0, 0, 0],
    accN: 0,
    magBuf: [],

    reset() {
      this.v = 0; this.vGps = 0; this.tGps = 0; this.aLong = 0;
      this.accSum = [0, 0, 0]; this.accN = 0;
    },

    /** ¿Se está usando el acelerómetro para la velocidad? */
    active() { return this.imu && this.axisConf >= 2; },

    onGps(v, t) {
      if (v == null || !isFinite(v)) return;
      const dt = (t - this.tGps) / 1000;
      if (this.tGps && dt > 0.3 && dt < 5 && this.accN > 5) {
        const dv = (v - this.vGps) / dt;                 // aceleración según el GPS
        const mean = this.accSum.map((s) => s / this.accN);
        const mag = norm(mean);
        if (Math.abs(dv) > 0.6 && mag > 0.35) {
          const sign = Math.sign(dv);
          const cand = mean.map((c) => (c * sign) / mag);
          if (!this.axis) {
            this.axis = cand;
            this.axisConf = 1;
          } else {
            const agree = dot(this.axis, cand);
            if (agree > 0.5) this.axisConf++;
            else if (agree < 0) this.axisConf = Math.max(0, this.axisConf - 1);
            const k = this.axisConf < 4 ? 0.35 : 0.12;
            const m = this.axis.map((a, i) => a * (1 - k) + cand[i] * k);
            const n = norm(m) || 1;
            this.axis = m.map((c) => c / n);
          }
        }
      }
      this.accSum = [0, 0, 0];
      this.accN = 0;
      this.vGps = v;
      this.tGps = t;
      // Corrección: con acelerómetro mezclamos, sin él tomamos el GPS
      this.v = this.active() ? this.v + (v - this.v) * 0.7 : v;
    },

    /** Evento DeviceMotion (o uno simulado con la misma forma). */
    onMotion(e) {
      let a = e.acceleration;
      let x, y, z;
      if (a && a.x != null) {
        x = a.x; y = a.y; z = a.z;
      } else {
        const g = e.accelerationIncludingGravity;
        if (!g || g.x == null) return;
        // Filtro paso alto casero para sacar la gravedad
        const raw = [g.x, g.y, g.z];
        this.gravity = this.gravity ? this.gravity.map((v, i) => v * 0.92 + raw[i] * 0.08) : raw;
        x = raw[0] - this.gravity[0]; y = raw[1] - this.gravity[1]; z = raw[2] - this.gravity[2];
      }
      this.imu = true;
      const vec = [x, y, z];
      this.accSum[0] += x; this.accSum[1] += y; this.accSum[2] += z;
      this.accN++;

      // Detección de quietud por varianza
      this.magBuf.push(norm(vec));
      if (this.magBuf.length > 60) this.magBuf.shift();
      if (this.magBuf.length >= 30) {
        const mean = this.magBuf.reduce((s, v) => s + v, 0) / this.magBuf.length;
        const varc = this.magBuf.reduce((s, v) => s + (v - mean) ** 2, 0) / this.magBuf.length;
        this.still = Math.sqrt(varc) < 0.05 && mean < 0.15;
      }

      if (this.axis) this.aLong = this.aLong * 0.8 + dot(vec, this.axis) * 0.2;
    },

    /** Se llama en cada cuadro de animación. */
    tick(dt) {
      const gpsAge = (Date.now() - this.tGps) / 1000;
      if (this.active()) {
        this.v += this.aLong * dt;                                  // predicción
        // Corrección hacia lo que el GPS "debería" estar marcando ahora
        const vPred = Math.max(0, this.vGps + this.aLong * Math.min(gpsAge, 2));
        const pull = gpsAge < 3 ? 1.2 : 0.15;
        this.v += (vPred - this.v) * Math.min(1, dt * pull);
        if (this.still && this.vGps < 1.5) this.v *= Math.max(0, 1 - dt * 3);
      } else {
        this.v += (this.vGps - this.v) * Math.min(1, dt * 3);
      }
      if (gpsAge > 6 && !this.active()) this.v *= Math.max(0, 1 - dt * 0.5);
      this.v = Math.max(0, Math.min(this.v, 90));
    }
  };

  // ---------- Utilidades geográficas ----------
  const R = 6371008.8;
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  const Geo = {
    distance(a, b) {
      const dLat = rad(b[1] - a[1]);
      const dLng = rad(b[0] - a[0]);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(h));
    },
    bearing(a, b) {
      const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
      const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
      return (deg(Math.atan2(y, x)) + 360) % 360;
    },
    destination(p, bearingDeg, dist) {
      const d = dist / R;
      const b = rad(bearingDeg);
      const lat1 = rad(p[1]);
      const lng1 = rad(p[0]);
      const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
      const lng2 = lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
      return [deg(lng2), deg(lat2)];
    },
    /** Punto más cercano de una línea: { index, point, dist, along } */
    nearestOnLine(line, p) {
      let best = { index: 0, point: line[0], dist: Infinity, along: 0 };
      let acc = 0;
      const k = Math.cos(rad(p[1]));
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i], b = line[i + 1];
        const ax = (a[0] - p[0]) * k, ay = a[1] - p[1];
        const bx = (b[0] - p[0]) * k, by = b[1] - p[1];
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy;
        let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const d = Geo.distance(p, q);
        const seg = Geo.distance(a, b);
        if (d < best.dist) best = { index: i, point: q, dist: d, along: acc + seg * t };
        acc += seg;
      }
      return best;
    },
    lineLength(line) {
      let s = 0;
      for (let i = 0; i < line.length - 1; i++) s += Geo.distance(line[i], line[i + 1]);
      return s;
    },
    /** Punto a cierta distancia a lo largo de la línea, con su rumbo. */
    alongLine(line, dist) {
      let acc = 0;
      for (let i = 0; i < line.length - 1; i++) {
        const seg = Geo.distance(line[i], line[i + 1]);
        if (acc + seg >= dist) {
          const t = seg ? (dist - acc) / seg : 0;
          const a = line[i], b = line[i + 1];
          return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: Geo.bearing(a, b), index: i };
        }
        acc += seg;
      }
      const n = line.length;
      return { point: line[n - 1], bearing: Geo.bearing(line[n - 2], line[n - 1]), index: n - 2, end: true };
    }
  };

  // ---------- Simulador (modo demo) ----------
  /**
   * Recorre una línea simulando un auto: acelera, frena en las curvas, para en
   * "semáforos". Genera lecturas de GPS (1 Hz, con ruido) y de acelerómetro (30 Hz,
   * con el teléfono montado torcido) por los mismos caminos que los sensores reales.
   */
  function Simulator(line, onFix, onMotion, onEnd) {
    const total = Geo.lineLength(line);
    let s = 0, v = 0, a = 0, stopUntil = 0, nextStop = 500 + Math.random() * 400;
    let timer = null, gpsTimer = null, last = performance.now();
    // Montaje del teléfono: el eje "adelante" del auto apunta a este vector del teléfono
    const mount = [0.25, 0.85, -0.46];
    const mn = norm(mount);
    const fwd = mount.map((c) => c / mn);

    function curveAhead() {
      const here = Geo.alongLine(line, s);
      const ahead = Geo.alongLine(line, Math.min(total, s + Math.max(25, v * 4)));
      let d = Math.abs(ahead.bearing - here.bearing) % 360;
      return d > 180 ? 360 - d : d;
    }

    // Avanza en pasos fijos de 33 ms según el tiempo real transcurrido, así
    // la simulación sigue bien aunque el navegador frene los temporizadores.
    function step() {
      const now = performance.now();
      let elapsed = Math.min(2, (now - last) / 1000);
      last = now;
      while (elapsed > 0 && timer) {
        const dt = Math.min(0.033, elapsed);
        elapsed -= dt;
        substep(dt);
      }
    }

    function substep(dt) {
      const t = Date.now();
      let target;
      if (t < stopUntil) target = 0;
      else {
        const turn = curveAhead();
        target = turn > 60 ? 4 : turn > 30 ? 8 : turn > 12 ? 13 : 19 + 4 * Math.sin(s / 300);
        if (s > nextStop - 40) target = 0;
      }
      if (v < 0.3 && s > nextStop - 45 && t >= stopUntil) {
        stopUntil = t + 3500;
        nextStop = s + 600 + Math.random() * 700;
      }
      const want = target > v ? Math.min(2.6, (target - v) * 0.8) : Math.max(-4, (target - v) * 1.2);
      a += (want - a) * Math.min(1, dt * 4);
      v = Math.max(0, v + a * dt);
      s += v * dt;

      const noise = () => (Math.random() - 0.5) * 0.25;
      onMotion({ acceleration: { x: fwd[0] * a + noise(), y: fwd[1] * a + noise(), z: fwd[2] * a + noise() } });

      if (s >= total) { stop(); onEnd && onEnd(); }
    }

    function emitFix() {
      const pos = Geo.alongLine(line, s);
      const jitter = () => (Math.random() - 0.5) * 0.00004;
      onFix({
        coords: {
          longitude: pos.point[0] + jitter(), latitude: pos.point[1] + jitter(),
          speed: Math.max(0, v + (Math.random() - 0.5) * 0.4), heading: v > 0.5 ? pos.bearing : null, accuracy: 5
        },
        timestamp: Date.now()
      });
    }

    function start() {
      last = performance.now();
      timer = setInterval(step, 33);
      gpsTimer = setInterval(emitFix, 1000);
      emitFix();
    }
    function stop() { clearInterval(timer); clearInterval(gpsTimer); timer = gpsTimer = null; }

    return { start, stop, get running() { return !!timer; } };
  }

  window.IFRUT_SENSORS = { Fusion, Geo, Simulator };
})();
