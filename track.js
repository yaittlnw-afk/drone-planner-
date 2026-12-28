/* อ่านบันทึกการบินที่บินจริง แล้วสรุปเวลา ระยะ และพื้นที่ที่บินครอบคลุม
   รองรับ: CSV ของ AirData และ PhantomHelp/Flight Reader, SRT จากกล้อง DJI, GPX และ KML
   ไม่ผูกกับหน้าจอ จึงเรียกทดสอบแยกได้ */
(function (root) {
  const K = root.UavCalc || require('./calc.js');
  const FT = 0.3048;

  function csvRows(s) {
    const out = []; let row = [], cell = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += c; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell.replace(/\r$/, '')); out.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell.replace(/\r$/, '')); out.push(row); }
    return out;
  }
  const num = x => x == null || String(x).trim() === '' ? NaN : +x;
  const stamp = (s, utc) => {
    const m = /(\d{4})[-/](\d\d?)[-/](\d\d?)[ T](\d\d?):(\d\d):(\d\d)/.exec(s || '');
    if (m) { const a = m.slice(1).map(Number); return utc ? Date.UTC(a[0], a[1] - 1, a[2], a[3], a[4], a[5]) : new Date(a[0], a[1] - 1, a[2], a[3], a[4], a[5]).getTime(); }
    const t = Date.parse((s || '') + (utc ? ' UTC' : '')); return Number.isFinite(t) ? t : null;
  };

  /* คืน { kind, at, pts: [[วินาที|null, lat, lon, สูงจากจุดขึ้น (ม.)|null], ...] } หรือ { error } */
  function parse(text, name = '') {
    const s = text.replace(/^\ufeff/, '');
    if (/-->/.test(s.slice(0, 3000))) return parseSrt(s);
    if (/<(gpx|kml)[\s>]/i.test(s.slice(0, 3000))) return parseXml(s);
    const rows = csvRows(s.replace(/^sep=.*\r?\n/i, '')), hi = rows.slice(0, 5).findIndex(r => r.some(c => /latitude/i.test(c)));
    if (hi < 0) return { error: /\.txt$/i.test(name) || /[\x00-\x08]/.test(s.slice(0, 2000)) ? 'txt' : 'unknown' };
    const H = rows[hi].map(c => c.trim()), find = (...rs) => { for (const r of rs) { const i = H.findIndex(h => r.test(h)); if (i >= 0) return i; } return -1; };
    const la = find(/^OSD\.latitude/i, /^latitude/i), lo = find(/^OSD\.longitude/i, /^longitude/i);
    if (la < 0 || lo < 0) return { error: 'unknown' };
    const tm = find(/^time\s*\(millisecond\)/i), ts = find(/^OSD\.flyTime \[s\]/i, /^flyTime \[s\]/i), tx = find(/^OSD\.flyTime$/i);
    const hh = find(/^height_above_takeoff/i, /^OSD\.height \[/i, /^OSD\.height$/i);
    const hk = hh < 0 ? 1 : /\(feet\)|\[ft\]/i.test(H[hh]) ? FT : 1;
    const dt = find(/^datetime\s*\(utc\)/i), dl = find(/^CUSTOM\.updateTime/i), dd = find(/^CUSTOM\.date/i);
    const clock = x => { const m = /(?:(\d+)h\s*)?(?:(\d+)m\s*)?([\d.]+)s/i.exec(x || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + +m[3] : num(x); };
    const pts = []; let at = null;
    for (const r of rows.slice(hi + 1)) {
      const t = tm >= 0 ? num(r[tm]) / 1000 : ts >= 0 ? num(r[ts]) : tx >= 0 ? clock(r[tx]) : NaN;
      pts.push([Number.isFinite(t) ? t : null, num(r[la]), num(r[lo]), hh < 0 || !Number.isFinite(num(r[hh])) ? null : num(r[hh]) * hk]);
      if (at == null) at = dt >= 0 ? stamp(r[dt], true) : dd >= 0 ? stamp(r[dd] + (dl >= 0 && dl !== dd ? ' ' + r[dl] : ''), /utc/i.test(H[dd])) : null;
    }
    return clean({ kind: 'csv', at, pts });
  }

  function parseSrt(s) {
    const pts = []; let at = null, last = -1;
    s.split(/\r?\n\s*\r?\n/).forEach(b => {
      const t = /(\d+):(\d\d):(\d\d)[,.](\d+)\s*-->/.exec(b); if (!t) return;
      const sec = t[1] * 3600 + t[2] * 60 + +t[3] + +('0.' + t[4]);
      /* ไฟล์มีทุกเฟรมภาพ เก็บราว 5 ค่าต่อวินาทีก็พอ */
      if (sec - last < 0.19 && last >= 0) return;
      let la, lo, h = null, m;
      if ((m = /latitude\s*:\s*(-?[\d.]+)/i.exec(b))) { la = +m[1]; m = /long?i?tude\s*:\s*(-?[\d.]+)/i.exec(b.slice(b.search(/latitude/i) + 8)); lo = m ? +m[1] : NaN; m = /rel_alt\s*:\s*(-?[\d.]+)/i.exec(b); if (m) h = +m[1]; }
      else if ((m = /GPS\s*\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/i.exec(b))) {
        la = +m[1]; lo = +m[2];
        /* บางรุ่นเรียง ลองจิจูด, ละติจูด: ในไทยลองจิจูดเกิน 90 จึงแยกได้ */
        if (Math.abs(la) > 90) [la, lo] = [lo, la];
        m = /\bH[=\s]+(-?[\d.]+)\s*m/.exec(b); if (m) h = +m[1];
      } else return;
      if (at == null) at = stamp((/\d{4}[-.]\d\d[-.]\d\d \d\d:\d\d:\d\d/.exec(b) || [''])[0].replace(/^(\d{4})\.(\d\d)\./, '$1-$2-'));
      last = sec; pts.push([sec, la, lo, h]);
    });
    return pts.length ? clean({ kind: 'srt', at, pts }) : { error: 'nogps' };
  }

  function parseXml(s) {
    const x = new DOMParser().parseFromString(s, 'text/xml'), all = n => [...x.getElementsByTagNameNS('*', n)], pts = []; let at = null;
    const add = (la, lo, w) => { const ms = w ? Date.parse(w) : NaN; if (at == null && ms) at = ms; pts.push([Number.isFinite(ms) ? (ms - at) / 1000 : null, la, lo, null]); };
    all('trkpt').forEach(p => { const w = p.getElementsByTagNameNS('*', 'time')[0]; add(+p.getAttribute('lat'), +p.getAttribute('lon'), w && w.textContent); });
    if (!pts.length) all('Track').forEach(t => { const w = [...t.getElementsByTagNameNS('*', 'when')]; [...t.getElementsByTagNameNS('*', 'coord')].forEach((c, i) => { const a = c.textContent.trim().split(/\s+/).map(Number); add(a[1], a[0], w[i] && w[i].textContent); }); });
    if (!pts.length) {
      /* KML จากเว็บแปลงไฟล์มักแบ่งเส้นเป็นหลายท่อน ต่อท่อนตามลำดับ */
      all('LineString').forEach(l => { const c = l.getElementsByTagNameNS('*', 'coordinates')[0]; if (c) c.textContent.trim().split(/\s+/).forEach(q => { const a = q.split(',').map(Number); add(a[1], a[0]); }); });
    }
    return pts.length > 1 ? clean({ kind: 'xml', at, pts }) : { error: 'nogps' };
  }

  /* ตัดจุดที่ยังไม่ได้ตำแหน่ง และจุดที่กระโดดเร็วกว่า 40 ม./วินาที */
  function clean(o) {
    const ok = o.pts.filter(p => Number.isFinite(p[1]) && Number.isFinite(p[2]) && Math.abs(p[1]) <= 90 && Math.abs(p[2]) <= 180 && (Math.abs(p[1]) > 1e-3 || Math.abs(p[2]) > 1e-3));
    if (ok.length < 2) return { error: 'nogps' };
    const out = []; let miss = 0;
    ok.forEach(p => {
      const a = out[out.length - 1];
      if (a && a[0] != null && p[0] != null) {
        const dt = p[0] - a[0], d = K.haversine([a[1], a[2]], [p[1], p[2]]);
        if (dt < 0) return;
        if (d > 5 && d > 40 * dt && ++miss < 20) return;
      }
      miss = 0; out.push(p);
    });
    if (out.length < 2) return { error: 'nogps' };
    o.pts = out; o.timed = out.every(p => p[0] != null); return o;
  }

  const inside = (q, xy) => { let c = false; xy.forEach((a, i) => { const b = xy[(i + 1) % xy.length]; if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < a[0] + (q[1] - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) c = !c; }); return c; };
  function segDist(q, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L)) : 0;
    return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy);
  }
  const polyDist = (q, xy) => inside(q, xy) ? 0 : Math.min(...xy.map((a, i) => segDist(q, a, xy[(i + 1) % xy.length])));

  /* ช่วงที่บินทำงาน = ช่วงในแปลงที่ขนานกับทิศหลักของเส้นทาง จึงไม่นับขาไปกลับจุดขึ้น-ลง */
  function workSegs(line, xy) {
    const g = [], bin = Array(36).fill(0);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], len = K.dist(a, b); if (len < 1e-6) continue;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 360) % 180;
      if (polyDist(mid, xy) > 3) continue;
      g.push({ a, b, len, ang }); bin[Math.floor(ang / 5) % 36] += len;
    }
    let best = 0, bv = -1; bin.forEach((v, i) => { const s = v + bin[(i + 1) % 36] + bin[(i + 35) % 36]; if (s > bv) { bv = s; best = i; } });
    const d0 = best * 5 + 2.5;
    return g.filter(s => { const d = Math.abs(s.ang - d0) % 180; return Math.min(d, 180 - d) <= 20; });
  }

  /* พื้นที่ที่แนวกว้าง W ครอบคลุม โดยแบ่งแปลงเป็นช่องเล็ก ๆ แล้วนับช่องที่ผ่าน */
  function grid(xy, W) {
    const A = K.area(xy), X = xy.map(p => p[0]), Y = xy.map(p => p[1]), x0 = Math.min(...X), y0 = Math.min(...Y), c = Math.max(W / 5, Math.sqrt(A / 40000));
    const nx = Math.ceil((Math.max(...X) - x0) / c), ny = Math.ceil((Math.max(...Y) - y0) / c), m = new Uint8Array(nx * ny); let total = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (inside([x0 + (i + .5) * c, y0 + (j + .5) * c], xy)) { m[j * nx + i] = 1; total++; }
    return { cover(segs) {
      let k = 0; const r = W / 2;
      segs.forEach(s => {
        const i0 = Math.max(0, Math.floor((Math.min(s.a[0], s.b[0]) - r - x0) / c)), i1 = Math.min(nx - 1, Math.floor((Math.max(s.a[0], s.b[0]) + r - x0) / c));
        const j0 = Math.max(0, Math.floor((Math.min(s.a[1], s.b[1]) - r - y0) / c)), j1 = Math.min(ny - 1, Math.floor((Math.max(s.a[1], s.b[1]) + r - y0) / c));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (m[j * nx + i] === 1 && segDist([x0 + (i + .5) * c, y0 + (j + .5) * c], s.a, s.b) <= r) { m[j * nx + i] = 2; k++; }
      });
      return total ? k / total * A : 0;
    } };
  }

  /* ลดจำนวนจุดโดยเส้นคลาดไม่เกิน tol เมตร */
  function simplify(p, tol) {
    const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1; const st = [[0, p.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let m = 0, k = -1; for (let i = a + 1; i < b; i++) { const d = segDist(p[i], p[a], p[b]); if (d > m) { m = d; k = i; } } if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); } }
    return p.filter((_, i) => keep[i]);
  }

  /* สรุปหนึ่งไฟล์เทียบกับแปลง: plot = [[lat, lon]], plan = ผลจาก UavCalc.plan, earlier = เส้นทางของเที่ยวก่อน */
  function analyse(o, plot, W, plan, earlier) {
    const org = plot[0], xy = plot.map(p => K.toXY(p, org));
    let p = o.pts; const hasH = p.some(q => q[3] != null && q[3] > 1.5);
    /* เวลาบินนับช่วงที่ลอยสูงกว่า 1 ม. ถ้าไฟล์มีความสูง */
    if (hasH) { let a = 0, b = p.length - 1; while (a < b && !(p[a][3] > 1)) a++; while (b > a && !(p[b][3] > 1)) b--; p = p.slice(a, b + 1); }
    if (p.length < 2) return { error: 'nogps' };
    const all = p.map(q => [...K.toXY([q[1], q[2]], org), q[0]]);
    /* นับระยะเมื่อขยับเกิน 1 ม. เพื่อไม่ให้การสั่นของ GPS ขณะลอยนิ่งบวกเป็นระยะทาง */
    const line = [all[0]]; all.forEach(q => { if (K.dist(q, line[line.length - 1]) >= 1) line.push(q); });
    let dist = 0; for (let i = 1; i < line.length; i++) dist += K.dist(line[i - 1], line[i]);
    const away = Math.min(...line.map(q => polyDist(q, xy)));
    const ws = workSegs(line, xy), g = grid(xy, W);
    (earlier || []).forEach(t => g.cover(workSegs(unpack(t, org), xy)));
    const area = g.cover(ws);
    let len = 0, sec = 0; ws.forEach(s => { if (s.b[2] != null && s.a[2] != null) { len += s.len; sec += s.b[2] - s.a[2]; } });
    let dev = null; if (plan && !plan.error && ws.length) { let a = 0, b = 0; ws.forEach(s => { const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]; a += s.len * Math.min(...plan.segs.map(q => segDist(m, q[0], q[1]))); b += s.len; }); dev = a / b; }
    let tol = .5, sm = simplify(line, tol); while (sm.length > 600) { tol *= 1.6; sm = simplify(line, tol); }
    const t0 = o.pts[0][0] || 0;
    return { kind: o.kind, start: o.at == null ? null : o.at + ((p[0][0] || 0) - t0) * 1000, sec: o.timed ? p[p.length - 1][0] - p[0][0] : null, dist, area, away, speed: sec > 0 ? len / sec : null, dev,
      track: sm.flatMap(q => K.toLL(q, org).map(v => Math.round(v * 1e6) / 1e6)) };
  }
  const unpack = (t, org) => { const a = []; for (let i = 0; i + 1 < t.length; i += 2) a.push(K.toXY([t[i], t[i + 1]], org)); return a; };
  const latlon = t => { const a = []; for (let i = 0; i + 1 < t.length; i += 2) a.push([t[i], t[i + 1]]); return a; };

  const api = { parse, analyse, latlon };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.UavTrack = api;
})(typeof self !== 'undefined' ? self : globalThis);
