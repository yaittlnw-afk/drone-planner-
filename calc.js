/* โมดูลคำนวณภารกิจ UAV — ตรงกับหัวข้อ 3.5 ของรายงาน
   ไม่ผูกกับหน้าจอ จึงเรียกทดสอบแยกได้ทั้งในเบราว์เซอร์และ Node */
(function (root) {
  const R_EARTH = 6371000, RAD = Math.PI / 180, SQM_PER_RAI = 1600;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  /* พิกัด [lat, lon] -> เมตร โดยใช้จุดอ้างอิง o (สมการ 2.2) และแปลงกลับ */
  const toXY = (p, o) => [(p[1] - o[1]) * RAD * R_EARTH * Math.cos(o[0] * RAD), (p[0] - o[0]) * RAD * R_EARTH];
  const toLL = (q, o) => [o[0] + q[1] / R_EARTH / RAD, o[1] + q[0] / (R_EARTH * Math.cos(o[0] * RAD)) / RAD];

  /* ระยะบนผิวโลก ใช้ตรวจสอบระยะในระนาบ */
  function haversine(a, b) {
    const s = Math.sin((b[0] - a[0]) * RAD / 2) ** 2 +
      Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin((b[1] - a[1]) * RAD / 2) ** 2;
    return 2 * R_EARTH * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }

  /* พื้นที่แบบ Shoelace (สมการ 2.1) */
  function area(xy) {
    let s = 0;
    xy.forEach((p, i) => { const q = xy[(i + 1) % xy.length]; s += p[0] * q[1] - q[0] * p[1]; });
    return Math.abs(s) / 2;
  }

  /* ตรวจรูปแปลง คืนข้อความผิดพลาด หรือ '' เมื่อถูกต้อง */
  function checkPolygon(xy) {
    const n = xy.length;
    if (n < 3) return 'แปลงต้องมีอย่างน้อย 3 จุด';
    const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const on = (a, b, c) => Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) &&
      Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
    const cross = (a, b, c, d) => {
      const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
      if (((s1 > 0 && s2 < 0) || (s1 < 0 && s2 > 0)) && ((s3 > 0 && s4 < 0) || (s3 < 0 && s4 > 0))) return true;
      return (s1 === 0 && on(a, b, c)) || (s2 === 0 && on(a, b, d)) || (s3 === 0 && on(c, d, a)) || (s4 === 0 && on(c, d, b));
    };
    for (let i = 0; i < n; i++) {
      if (dist(xy[i], xy[(i + 1) % n]) < 0.01) return 'มีจุดซ้ำกันที่จุด ' + (i + 1);
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        if (cross(xy[i], xy[i + 1], xy[j], xy[(j + 1) % n]))
          return `ด้านที่ ${i + 1} ตัดกับด้านที่ ${j + 1} ให้ขยับหรือลบจุดก่อน`;
      }
    }
    return area(xy) < 1 ? 'พื้นที่แปลงเล็กเกินไป' : '';
  }

  /* แนวบินไปกลับสลับแนวที่ทิศทาง deg คืนรายการช่วงบิน [ต้น, ปลาย] */
  function lanes(xy, W, deg) {
    const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD);
    const r = xy.map(p => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c]);
    const ys = r.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const n = Math.ceil((y1 - y0) / W - 1e-9), out = [];
    let rows = 0;
    for (let i = 0; i < n; i++) {
      let y = y0 + W / 2 + i * W;
      /* แนวสุดท้ายที่เลยขอบบน ให้บินชิดขอบแปลงแทน เพื่อไม่ให้เหลือแถบที่ไม่ได้บิน */
      if (y >= y1) y = i ? y1 - 1e-4 : (y0 + y1) / 2;
      rows++;
      const xs = [];
      r.forEach((a, k) => {
        const b = r[(k + 1) % r.length];
        if ((a[1] <= y) !== (b[1] <= y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      });
      xs.sort((a, b) => a - b);
      let row = [];
      for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > 1e-6) row.push([[xs[k], y], [xs[k + 1], y]]);
      if (i % 2) row = row.reverse().map(q => [q[1], q[0]]);
      out.push(...row);
    }
    const back = p => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
    return { n: rows, segs: out.map(q => q.map(back)) };
  }

  const pathLen = segs => {
    let Lw = 0, Lt = 0;
    segs.forEach((q, i) => { Lw += dist(q[0], q[1]); if (i) Lt += dist(segs[i - 1][1], q[0]); });
    return { Lw, Lt };
  };

  /* แบ่งเส้นทางเป็นเที่ยวบิน: ทุกเที่ยวออกจากและกลับจุดขึ้น-ลง
     เวลาต่อเที่ยวไม่เกิน Tf และสารต่อเที่ยวไม่เกินถัง */
  function split(segs, home, u, perM) {
    const flights = [], d = p => home ? dist(p, home) : 0;
    let i = 0, pos = segs[0][0], carry = 0;
    while (i < segs.length) {
      const f = { pts: home ? [home, pos] : [pos], work: 0, travel: 0, turns: 0, lx: d(pos), liters: 0 };
      let t = d(pos) / u.v, liters = 0;
      /* ไม่ได้กำหนดจุดขึ้น-ลง: เที่ยวถัดไปเริ่มจากปลายแนวเดิม จึงนับการเปลี่ยนแนวไว้ในเที่ยวนี้ */
      if (carry) { f.travel = carry; f.turns = 1; t = carry / u.v + u.tturn; f.pts.push(segs[i][0]); pos = segs[i][0]; carry = 0; }
      for (;;) {
        const end = segs[i][1], left = dist(pos, end);
        const tankM = perM ? (u.Vt - liters) / perM : Infinity;
        /* บินต่อได้ไกลสุด m เมตร โดยยังพอบินกลับ */
        let m = Math.min(left, tankM);
        const fits = x => { const p = along(pos, end, left, x); return t + x / u.v + d(p) / u.v <= u.Tf + 1e-9; };
        if (!fits(m)) { let a = 0, b = m; for (let k = 0; k < 60; k++) { const c = (a + b) / 2; fits(c) ? a = c : b = c; } m = a; }
        const stop = along(pos, end, left, m);
        f.work += m; t += m / u.v; liters += m * (perM || 0); f.pts.push(stop); pos = stop;
        if (left - m > 1e-6) break;
        if (++i >= segs.length) break;
        const next = segs[i][0], tr = dist(pos, next);
        /* ไม่พอเปลี่ยนแนวและบินกลับ ให้จบเที่ยวที่ปลายแนวนี้ */
        if (t + tr / u.v + u.tturn + d(next) / u.v >= u.Tf || (perM && u.Vt - liters < 1e-6)) { if (home) { f.end = pos; pos = next; } else carry = tr; break; }
        t += tr / u.v + u.tturn; f.travel += tr; f.turns++; f.pts.push(next); pos = next;
      }
      const end = f.end || pos;
      if (f.work < 1e-3) return { error: 'เวลาบินต่อเที่ยวไม่พอบินไปถึงแปลงและกลับ ให้ย้ายจุดขึ้น-ลงเข้าใกล้แปลง หรือเพิ่มเวลาบินต่อเที่ยว' };
      if (flights.length > 499) return { error: 'ต้องบินเกิน 500 เที่ยว ให้ตรวจเวลาบินต่อเที่ยวและความจุถัง' };
      f.lx += d(end); if (home) f.pts.push(home);
      f.liters = liters; f.length = f.work + f.travel + f.lx;
      f.time = f.length / u.v + f.turns * u.tturn; delete f.end;
      flights.push(f);
    }
    return { flights };
  }
  const along = (a, b, L, m) => L < 1e-9 ? b : [a[0] + (b[0] - a[0]) * m / L, a[1] + (b[1] - a[1]) * m / L];

  /* ค่าที่ต้องมากกว่าศูนย์ และค่าที่ห้ามติดลบ */
  const LABEL = { W: 'ความกว้างแนวปฏิบัติงาน', v: 'ความเร็วบิน', Tf: 'เวลาบินต่อเที่ยว', Q: 'อัตราไหลของสาร', Vt: 'ความจุถัง',
    tturn: 'เวลาเปลี่ยนแนว', tground: 'เวลาบนพื้นต่อเที่ยว', pe: 'ค่าพลังงานต่อเที่ยว', pm: 'ราคาสาร', pw: 'ค่าแรง', nw: 'จำนวนผู้ปฏิบัติงาน', pr: 'ค่าบำรุงรักษา', Cx: 'ค่าเดินทาง' };
  function checkParams(p, spray) {
    const e = {}, bad = x => typeof x !== 'number' || !isFinite(x);
    ['W', 'v', 'Tf'].concat(spray ? ['Q', 'Vt'] : []).forEach(k => { if (bad(p[k]) || p[k] <= 0) e[k] = LABEL[k] + 'ต้องมากกว่า 0'; });
    ['tturn', 'tground', 'pe', 'pm', 'pw', 'nw', 'pr', 'Cx'].forEach(k => { if (k in p && (bad(p[k]) || p[k] < 0)) e[k] = LABEL[k] + 'ต้องเป็นตัวเลขไม่ติดลบ'; });
    return e;
  }

  /* คำนวณทั้งภารกิจ
     plot = [[lat, lon], ...], home = [lat, lon] | null, p = พารามิเตอร์ตามตาราง 3.3, spray = พ่นสารหรือไม่ */
  function plan(plot, home, p, spray) {
    if (!plot || plot.length < 3) return { error: 'แปลงต้องมีอย่างน้อย 3 จุด' };
    const o = plot[0], xy = plot.map(q => toXY(q, o)), h = home ? toXY(home, o) : null;
    const err = checkPolygon(xy) || Object.values(checkParams(p, spray))[0];
    if (err) return { error: err };
    const A = area(xy);
    if (Math.sqrt(A) / p.W > 2000) return { error: 'แปลงใหญ่เกินไปเมื่อเทียบกับความกว้างแนว ให้ตรวจพิกัด' };
    /* ลองทุกทิศ 0-175 องศา ทีละ 5 เลือกทิศที่ Lw + Lt สั้นที่สุด (สมการ 3.3) */
    let best = null; const byAngle = [];
    for (let a = 0; a < 180; a += 5) {
      const l = lanes(xy, p.W, a), q = pathLen(l.segs), sum = q.Lw + q.Lt;
      byAngle.push([a, sum]);
      if (l.segs.length && (!best || sum < best.sum - 1e-6)) best = { theta: a, sum, ...l, ...q };
    }
    const S = p.v * 3.6;
    const R = spray ? 600 * p.Q / (S * p.W) : 0, V = R * A / 1e4;   /* สมการ 2.11, 2.12 */
    const sp = split(best.segs, h, p, spray ? V / best.Lw : 0);
    if (sp.error) return sp;
    const F = sp.flights, sum = k => F.reduce((t, f) => t + f[k], 0);
    const Lx = sum('lx'), Lt = sum('travel'), L = best.Lw + Lt + Lx, nt = sum('turns');
    const tfly = L / p.v + nt * p.tturn, N = F.length, ttotal = tfly + N * p.tground;
    const cost = { Ce: N * p.pe, Cm: V * p.pm, Cl: ttotal / 3600 * p.nw * p.pw, Cr: tfly / 3600 * p.pr, Cx: p.Cx };
    const C = Object.values(cost).reduce((a, b) => a + b, 0);
    /* ค่าตามสูตรในร่างเดิม ซึ่งนับไปกลับจุดขึ้น-ลงครั้งเดียว เก็บไว้เทียบ */
    const s = best.segs, dLx = h ? dist(h, s[0][0]) + dist(s[s.length - 1][1], h) : 0;
    const dL = best.sum + dLx, dT = dL / p.v + (s.length - 1) * p.tturn;
    const dNb = Math.ceil(dT / p.Tf - 1e-9), dNt = spray ? Math.ceil(V / p.Vt - 1e-9) : 0;
    const dN = Math.max(dNb, dNt), dTot = dT + dN * p.tground;
    const draft = { Lt: best.Lt, Lx: dLx, L: dL, tfly: dT, Nbatt: dNb, Ntank: dNt, N: dN, ttotal: dTot,
      C: dN * p.pe + V * p.pm + dTot / 3600 * p.nw * p.pw + dT / 3600 * p.pr + p.Cx };
    return { A, rai: A / SQM_PER_RAI, theta: best.theta, n: best.n, segs: best.segs, byAngle, Lw: best.Lw, Lt, Lx, L, nt, tfly,
      R, V, N, ttotal, cost, C, Cu: C / (A / SQM_PER_RAI), flights: F, origin: o, homeXY: h, draft };
  }

  /* สถานะภารกิจ 7 สถานะและเส้นทางที่เปลี่ยนได้ (ตาราง 3.4) */
  const STATUS = {
    planned: ['รอดำเนินการ', ['preparing', 'cancelled']],
    preparing: ['เตรียมภารกิจ', ['flying', 'cancelled']],
    flying: ['กำลังบิน', ['reloading', 'completed', 'rework']],
    reloading: ['พัก/เติมสาร/เปลี่ยนแบตเตอรี่', ['flying']],
    rework: ['ค้างงาน', ['preparing']],
    completed: ['เสร็จสิ้น', []],
    cancelled: ['ยกเลิก', []],
  };
  const canMove = (from, to) => !!STATUS[from] && STATUS[from][1].includes(to);
  /* ความคืบหน้า (ร้อยละ) จากพื้นที่สะสม */
  const progress = (sorties, A) => Math.min(100, sorties.reduce((t, s) => t + s.area, 0) / A * 100);

  const api = { toXY, toLL, haversine, area, checkPolygon, checkParams, lanes, split, plan, STATUS, canMove, progress, dist, LABEL, SQM_PER_RAI };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.UavCalc = api;
})(typeof self !== 'undefined' ? self : this);
