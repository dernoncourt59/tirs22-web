/* Tirs 22 — détection de la feuille « 22 Hunter » (Krüger 5135 F). Aucune connexion, tout est local. */
(function (root) {
  'use strict';
  const GEO = {
    RING_OUTER_MM: 48.2, PITCH_MM: 56.35, BULLET_R: 2.8, DOT_R: 0.4,
    ringR(k) { return 2.9 + 3.0 * (10 - k); },
    score(d) {
      const de = Math.max(d - this.BULLET_R, 0);
      for (let k = 10; k >= 3; k--) if (de <= this.ringR(k)) return k;
      return 0;
    },
    isFly(d) { return d - this.BULLET_R <= this.DOT_R; },
    marginal(d) {
      const de = Math.max(d - this.BULLET_R, 0);
      for (let k = 10; k >= 3; k--) if (Math.abs(de - this.ringR(k)) < 0.5) return true;
      return Math.abs(d - this.BULLET_R - this.DOT_R) < 0.5;
    },
  };

  /** x vers la droite, y vers le haut (mm, repère de la feuille). */
  function stats(s) {
    const ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    const infos = s.shots.filter(t => t.present).map(t => {
      const vx = t.ix, vy = t.iy;
      const x = vx * ca + vy * sa;
      const y = -(-vx * sa + vy * ca);
      const d = Math.hypot(vx, vy);
      return { n: t.n, x, y, d, score: GEO.score(d), fly: GEO.isFly(d), marginal: GEO.marginal(d) };
    });
    const n = infos.length;
    const mx = n ? infos.reduce((a, b) => a + b.x, 0) / n : 0;
    const my = n ? infos.reduce((a, b) => a + b.y, 0) / n : 0;
    const mr = n ? infos.reduce((a, b) => a + Math.hypot(b.x - mx, b.y - my), 0) / n : 0;
    let spread = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) spread = Math.max(spread, Math.hypot(infos[i].x - infos[j].x, infos[i].y - infos[j].y));
    return { shots: infos, total: infos.reduce((a, b) => a + b.score, 0), flies: infos.filter(i => i.fly).length, count: n, meanX: mx, meanY: my, meanRadius: mr, maxSpread: spread };
  }

  function components(mask, w, h, keep) {
    const out = [];
    const stack = new Int32Array(w * h);
    for (let s = 0; s < w * h; s++) {
      if (mask[s] !== 1) continue;
      let sp = 0;
      stack[sp++] = s; mask[s] = 2;
      const c = { minX: s % w, maxX: s % w, minY: (s / w) | 0, maxY: (s / w) | 0, area: 0, pix: null };
      const buf = keep ? [] : null;
      while (sp > 0) {
        const p = stack[--sp];
        const x = p % w, y = (p / w) | 0;
        c.area++;
        if (x < c.minX) c.minX = x; if (x > c.maxX) c.maxX = x;
        if (y < c.minY) c.minY = y; if (y > c.maxY) c.maxY = y;
        if (buf) buf.push(p);
        if (x > 0 && mask[p - 1] === 1) { mask[p - 1] = 2; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] === 1) { mask[p + 1] = 2; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] === 1) { mask[p - w] = 2; stack[sp++] = p - w; }
        if (y < h - 1 && mask[p + w] === 1) { mask[p + w] = 2; stack[sp++] = p + w; }
      }
      c.pix = buf;
      out.push(c);
    }
    return out;
  }

  function morph(src, w, h, k, erode) {
    const r = k >> 1;
    const tmp = new Uint8Array(w * h), dst = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let v = erode ? 1 : 0;
        const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
        if (erode) {
          if (x - r < 0 || x + r > w - 1) v = 0; else for (let i = a; i <= b; i++) if (src[row + i] === 0) { v = 0; break; }
        } else {
          for (let i = a; i <= b; i++) if (src[row + i] !== 0) { v = 1; break; }
        }
        tmp[row + x] = v;
      }
    }
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        let v = erode ? 1 : 0;
        const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
        if (erode) {
          if (y - r < 0 || y + r > h - 1) v = 0; else for (let i = a; i <= b; i++) if (tmp[i * w + x] === 0) { v = 0; break; }
        } else {
          for (let i = a; i <= b; i++) if (tmp[i * w + x] !== 0) { v = 1; break; }
        }
        dst[y * w + x] = v;
      }
    }
    return dst;
  }
  const opening = (m, w, h, k) => morph(morph(m, w, h, k, true), w, h, k, false);

  function percentile(g, p) {
    const hist = new Int32Array(256);
    for (let i = 0; i < g.length; i++) hist[g[i]]++;
    const target = Math.floor(g.length * p);
    let acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= target) return i; }
    return 255;
  }

  function sample(g, w, h, x, y) {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    if (x < 0 || y < 0 || x0 >= w - 1 || y0 >= h - 1) return 255;
    const fx = x - x0, fy = y - y0;
    const a = g[y0 * w + x0], b = g[y0 * w + x0 + 1], c = g[(y0 + 1) * w + x0], d = g[(y0 + 1) * w + x0 + 1];
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  }

  function refineCentre(g, w, h, c0, scale, paper) {
    const radii = [2.85, 5.85, 8.85, 11.85];
    const na = 72;
    const cs = [], sn = [];
    for (let i = 0; i < na; i++) { cs.push(Math.cos(2 * Math.PI * i / na)); sn.push(Math.sin(2 * Math.PI * i / na)); }
    const score = (x, y) => {
      let s = 0;
      for (const r of radii) for (let i = 0; i < na; i++) {
        const v = sample(g, w, h, x + r * scale * cs[i], y + r * scale * sn[i]);
        s += Math.min(Math.max(paper - v, 0), paper * 0.5);
      }
      return s;
    };
    let bx = c0[0], by = c0[1];
    for (const [step, span] of [[0.3, 1.5], [0.08, 0.4]]) {
      const n = Math.round(span / step);
      const ox = bx, oy = by;
      let bs = -1;
      for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
        const x = ox + a * step * scale, y = oy + b * step * scale;
        const sc = score(x, y);
        if (sc > bs) { bs = sc; bx = x; by = y; }
      }
    }
    return Math.hypot(bx - c0[0], by - c0[1]) <= 1.6 * scale ? [bx, by] : c0;
  }

  function detectShot(g, w, h, t, scale) {
    const none = { n: t.n, ix: 0, iy: 0, present: false, manual: false };
    const r0 = Math.floor(16 * scale);
    const x0 = Math.floor(t.cx) - r0, y0 = Math.floor(t.cy) - r0;
    const cs = 2 * r0 + 1;
    if (x0 < 0 || y0 < 0 || x0 + cs > w || y0 + cs > h) return none;
    const hist = new Int32Array(256);
    for (let y = 0; y < cs; y++) for (let x = 0; x < cs; x++) hist[g[(y0 + y) * w + x0 + x]]++;
    let acc = 0, paper = 255;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= cs * cs * 0.85) { paper = i; break; } }
    const thr = paper * 0.78;
    const mask = new Uint8Array(cs * cs);
    const rMax = 15.5 * scale;
    for (let y = 0; y < cs; y++) for (let x = 0; x < cs; x++) {
      if (Math.hypot(x - r0, y - r0) <= rMax && g[(y0 + y) * w + x0 + x] < thr) mask[y * cs + x] = 1;
    }
    const k = Math.max(3, Math.floor(1.6 * scale)) | 1;
    const op = opening(mask, cs, cs, k);
    const comps = components(op, cs, cs, true);
    const minArea = 6.75 * scale * scale;
    let best = null;
    for (const c of comps) if (c.area > minArea && (!best || c.area > best.area)) best = c;
    if (!best) return none;
    const pts = best.pix;
    const X = i => pts[i] % cs, Y = i => Math.floor(pts[i] / cs);
    let a = 0, b = 0, md = -1;
    for (let i = 0; i < pts.length; i++) { const d = Math.hypot(X(i) - X(a), Y(i) - Y(a)); if (d > md) { md = d; b = i; } }
    md = -1;
    for (let i = 0; i < pts.length; i++) { const d = Math.hypot(X(i) - X(b), Y(i) - Y(b)); if (d > md) { md = d; a = i; } }
    let ccx = (X(a) + X(b)) / 2, ccy = (Y(a) + Y(b)) / 2;
    let rad = Math.hypot(X(a) - X(b), Y(a) - Y(b)) / 2;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(X(i) - ccx, Y(i) - ccy);
      if (d > rad) {
        const nr = (rad + d) / 2, sh = (d - nr) / d;
        ccx += (X(i) - ccx) * sh; ccy += (Y(i) - ccy) * sh;
        rad = nr;
      }
    }
    const ox = t.cx - (x0 + r0), oy = t.cy - (y0 + r0);
    return { n: t.n, ix: (ccx - r0 - ox) / scale, iy: (ccy - r0 - oy) / scale, present: true, manual: false };
  }

  /** g : Uint8Array niveaux de gris (w × h). Retourne null si la feuille n'est pas reconnue. */
  function analyse(g, w, h) {
    const paper = Math.max(percentile(g, 0.90), 60);
    const ds = Math.max(1, Math.floor(Math.max(w, h) / 1400));
    const sw = Math.floor(w / ds), sh = Math.floor(h / ds);
    const small = new Uint8Array(sw * sh);
    const thr = paper * 0.6;
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (g[(y * ds) * w + x * ds] < thr) small[y * sw + x] = 1;
    const L = Math.max(sw, sh);
    const k = Math.max(3, Math.floor(0.004 * L)) | 1;
    const closed = morph(morph(small, sw, sh, k, false), sw, sh, k, true);
    const cands = components(closed, sw, sh, false).filter(c => {
      const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
      const fill = c.area / (bw * bh);
      return bw > 0.03 * L && bw < 0.2 * L && Math.abs(bw - bh) < 0.12 * Math.max(bw, bh) && fill > 0.3;
    });
    if (cands.length < 8) return null;
    const widths = cands.map(c => ((c.maxX - c.minX + 1) + (c.maxY - c.minY + 1)) / 2);
    let w0 = 0;
    for (const c of widths.slice().sort((a, b) => b - a)) {
      if (widths.filter(v => Math.abs(v - c) < 0.06 * c).length >= 8) { w0 = c; break; }
    }
    if (w0 === 0) return null;
    const grp0 = cands.filter((_, i) => Math.abs(widths[i] - w0) < 0.06 * w0);
    const pS = GEO.PITCH_MM * (w0 * ds / GEO.RING_OUTER_MM) / ds;
    const P = grp0.map(c => [(c.minX + c.maxX + 1) / 2, (c.minY + c.maxY + 1) / 2]);
    let best = [];
    for (let i = 0; i < P.length; i++) for (let j = 0; j < P.length; j++) {
      if (i === j) continue;
      const dx = P[j][0] - P[i][0], dy = P[j][1] - P[i][1];
      const dist = Math.hypot(dx, dy);
      if (dist < 0.85 * pS || dist > 1.15 * pS) continue;
      const a = Math.atan2(dy, dx);
      if (Math.abs(a) > 0.5) continue;
      const ca0 = Math.cos(a), sa0 = Math.sin(a);
      const inl = [];
      for (let q = 0; q < P.length; q++) {
        const vx = P[q][0] - P[i][0], vy = P[q][1] - P[i][1];
        const u = (vx * ca0 + vy * sa0) / pS, v = (-vx * sa0 + vy * ca0) / pS;
        if (Math.abs(u - Math.round(u)) < 0.1 && Math.abs(v - Math.round(v)) < 0.1) inl.push(q);
      }
      if (inl.length > best.length) best = inl;
    }
    if (best.length < 8) return null;
    const grp = best.map(i => grp0[i]);
    const rw = grp.map(c => ((c.maxX - c.minX + 1) + (c.maxY - c.minY + 1)) / 2).sort((a, b) => a - b);
    const ringW = rw[Math.floor(rw.length / 2)] * ds;
    const scale = ringW / GEO.RING_OUTER_MM;

    const centres = [];
    for (const c of grp) {
      const ax = (c.minX + c.maxX + 1) / 2 * ds, ay = (c.minY + c.maxY + 1) / 2 * ds;
      const rOut = 26 * scale, rIn = 14 * scale;
      let sx = 0, sy = 0, n = 0;
      const y0 = Math.max(0, Math.floor(ay - rOut)), y1 = Math.min(h - 1, Math.floor(ay + rOut));
      const x0 = Math.max(0, Math.floor(ax - rOut)), x1 = Math.min(w - 1, Math.floor(ax + rOut));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - ax, y - ay);
        if (d >= rIn && d <= rOut && g[y * w + x] < paper * 0.55) { sx += x; sy += y; n++; }
      }
      const c0 = n > 50 ? [sx / n, sy / n] : [ax, ay];
      centres.push(refineCentre(g, w, h, c0, scale, paper));
    }

    const pitch = GEO.PITCH_MM * scale;
    const angs = [];
    for (const a of centres) for (const b of centres) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const d = Math.hypot(dx, dy);
      if (d > 0.8 * pitch && d < 1.2 * pitch) { const t = Math.atan2(dy, dx); if (Math.abs(t) < 0.5) angs.push(t); }
    }
    angs.sort((a, b) => a - b);
    const angle = angs.length ? angs[Math.floor(angs.length / 2)] : 0;
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const rot = p => [p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca];
    const rc = centres.map(rot);
    const minX = Math.min(...rc.map(p => p[0])), minY = Math.min(...rc.map(p => p[1]));
    const cols = rc.map(p => Math.round((p[0] - minX) / pitch));
    const rows = rc.map(p => Math.round((p[1] - minY) / pitch));
    if (cols.some(c => c > 4) || rows.some(r => r > 4)) return null;
    const fit = (idx, v) => {
      const n = idx.length;
      const mi = idx.reduce((a, b) => a + b, 0) / n, mv = v.reduce((a, b) => a + b, 0) / n;
      let den = 0, num = 0;
      for (let i = 0; i < n; i++) { den += (idx[i] - mi) * (idx[i] - mi); num += (idx[i] - mi) * (v[i] - mv); }
      const b = den > 0 ? num / den : pitch;
      return [mv - b * mi, b];
    };
    const [x0f, bx] = fit(cols, rc.map(p => p[0]));
    const [y0f, by] = fit(rows, rc.map(p => p[1]));
    const found = new Map();
    for (let i = 0; i < centres.length; i++) found.set(rows[i] * 5 + cols[i], centres[i]);
    const targets = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      const key = r * 5 + c;
      let p = found.get(key);
      if (!p) { const xr = x0f + bx * c, yr = y0f + by * r; p = [xr * ca - yr * sa, xr * sa + yr * ca]; }
      targets.push({ n: key + 1, cx: p[0], cy: p[1] });
    }
    const shots = targets.map(t => detectShot(g, w, h, t, scale));
    return { targets, scale, angle, shots };
  }

  const api = { GEO, stats, analyse };
  if (typeof module !== 'undefined') module.exports = api; else root.Hunter = api;
})(typeof self !== 'undefined' ? self : this);
