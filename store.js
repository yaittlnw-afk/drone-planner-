/* ที่เก็บข้อมูล: เก็บในเครื่องก่อนเสมอ แล้วส่งขึ้นฐานข้อมูลของหน้าเมื่อเชื่อมต่อได้
   ตาราง: plots (แปลง), uavs (โปรไฟล์ UAV), missions (ภารกิจ พร้อมเที่ยวบินและต้นทุน), tests (ผลจับเวลา), cfg (ราคา) */
(function (root) {
  const COLS = ['plots', 'uavs', 'missions', 'tests', 'cfg'], KEY = 'uavfarm-v1';
  let D = { data: {}, dirty: {} }, db = null, busy = false, state = 'local', onChange = () => {};
  try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && o.data) D = o; } catch (e) {}
  COLS.forEach(c => { D.data[c] = D.data[c] || {}; });
  let builtin = {};
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(D)); return true; } catch (e) { return false; } };
  const clone = x => JSON.parse(JSON.stringify(x));

  async function flush() {
    if (!db || busy || state === 'readonly') return;
    busy = true;
    for (const k of Object.keys(D.dirty)) {
      const stamp = D.dirty[k], [c, id] = k.split('/'), doc = D.data[c][id];
      try {
        await (doc ? db.doc(k).set(clone(doc)) : db.doc(k).delete());
        if (D.dirty[k] === stamp) delete D.dirty[k];
        state = 'online';
      } catch (e) {
        /* ไม่มีสิทธิ์เขียน: ใช้งานต่อโดยเก็บในเครื่องนี้ */
        state = e && e.code === 'invalid_argument' ? 'readonly' : 'retry';
        if (state === 'retry') setTimeout(flush, 15000);
        break;
      }
    }
    busy = false; keep(); onChange('sync');
    if (state === 'online' && Object.keys(D.dirty).length) flush();
  }
  function mark(c, id) { D.dirty[c + '/' + id] = Date.now() + Math.random(); keep(); flush(); }

  const isN = x => typeof x === 'number' && isFinite(x), nn = x => x == null || isN(x);
  const ll = p => Array.isArray(p) && p.length === 2 && p.every(isN), txt = x => x == null || typeof x === 'string';
  const nums = o => !!o && Object.values(o).every(nn);
  function valid(c, id, x) {
    if (!x || x.id !== id || !/^[\w-]{1,60}$/.test(id) || !nn(x.at) || !txt(x.name)) return false;
    if (x.deleted === true) return true;
    if (c === 'plots') return typeof x.name === 'string' && Array.isArray(x.pts) && x.pts.every(ll) && (x.home == null || ll(x.home)) && txt(x.crop);
    if (c === 'uavs') return typeof x.name === 'string' && ['spray', 'survey'].includes(x.type) && txt(x.note) && ['W', 'v', 'Tf', 'tturn', 'tground', 'Q', 'Vt'].every(k => nn(x[k]));
    if (c === 'cfg') { const { id: _, ...r } = x; return nums(r); }
    if (c === 'tests') return txt(x.who) && /^T[1-4]$/.test(x.task) && ['this', 'other'].includes(x.app) && isN(x.sec) && isN(x.taps);
    if (c === 'missions') {
      const { cost, flights, ...r } = x.result || {};
      return typeof x.name === 'string' && !!root.UavCalc.STATUS[x.status] && isN(r.A) && r.A > 0 && nums(r) && nums(cost) && Array.isArray(flights) && flights.every(nums) && nums(x.params) && nn(x.started) &&
        !!x.plot && txt(x.plot.name) && txt(x.plot.crop) && Array.isArray(x.plot.pts) && x.plot.pts.every(ll) && (x.plot.home == null || ll(x.plot.home)) && !!x.uav && txt(x.uav.name) && ['spray', 'survey'].includes(x.uav.type) &&
        Array.isArray(x.log) && x.log.every(l => { const { track, src, ...n } = l || {}; return nums(n) && isN(n.area) && isN(n.sec) && isN(n.end) && txt(src) && (track == null || (Array.isArray(track) && track.every(isN))); });
    }
    return false;
  }

  const Store = {
    init(b, cb) { builtin = b; onChange = cb; connect(); },
    all(c) { return Object.values({ ...(builtin[c] || {}), ...D.data[c] }).filter(x => !x.deleted); },
    get(c, id) { const x = D.data[c][id] || (builtin[c] || {})[id]; return x && !x.deleted ? clone(x) : null; },
    put(c, x) { D.data[c][x.id] = clone(x); mark(c, x.id); },
    del(c, id) { if ((builtin[c] || {})[id]) D.data[c][id] = { id, deleted: true }; else delete D.data[c][id]; mark(c, id); },
    /* สำรองเฉพาะสิ่งที่ผู้ใช้สร้างหรือแก้ */
    dump() { return { app: 'uavfarm', version: 1, at: Date.now(), data: clone(D.data) }; },
    /* รวมข้อมูลจากไฟล์สำรอง: รหัสเดียวกันใช้ค่าจากไฟล์ คืนจำนวนรายการ หรือ -1 เมื่อไฟล์ไม่ถูกต้อง */
    load(o) {
      if (!o || o.app !== 'uavfarm' || !o.data) return -1;
      const list = [];
      for (const c of COLS) for (const [id, x] of Object.entries(o.data[c] || {})) { if (!valid(c, id, x)) return -1; list.push([c, x]); }
      list.forEach(([c, x]) => { D.data[c][x.id] = clone(x); D.dirty[c + '/' + x.id] = Date.now() + Math.random(); });
      const ok = keep(); flush(); return ok ? list.length : -2;
    },
    get status() {
      const n = Object.keys(D.dirty).length;
      return state === 'online' ? (n ? 'กำลังบันทึก…' : 'บันทึกแล้ว ใช้ต่อเครื่องอื่นได้') : state === 'retry' ? 'ยังส่งข้อมูลไม่ได้ จะลองใหม่เอง' : 'บันทึกในเครื่องนี้';
    },
  };
  async function connect() {
    try { db = root.claude && root.claude.use ? await root.claude.use('db') : null; } catch (e) { db = null; }
    if (!db) return;
    let ready = 0;
    COLS.forEach(c => {
      let first = true;
      db.collection(c).onSnapshot(s => {
        if (s.metadata.fromCache) return;
        const fresh = {};
        s.docs.forEach(d => { fresh[d.id] = clone(d.data()); });
        /* รายการที่แก้ในเครื่องและยังไม่ได้ส่ง ให้ใช้ค่าในเครื่อง */
        Object.keys(D.dirty).forEach(k => { const [a, id] = k.split('/'); if (a === c) { if (D.data[c][id]) fresh[id] = D.data[c][id]; else delete fresh[id]; } });
        const changed = JSON.stringify(fresh) !== JSON.stringify(D.data[c]);
        /* ผู้ชมที่ไม่มีสิทธิ์เขียน: ไม่ทับสิ่งที่ทำค้างในเครื่อง (อยู่ใน dirty แล้ว) */
        D.data[c] = fresh; keep();
        if (first) { first = false; if (++ready === COLS.length) { if (state === 'local') state = 'online'; flush(); } }
        onChange(changed ? 'data' : 'sync');
      }, () => { state = 'local'; db = null; onChange('sync'); });
    });
  }
  root.Store = Store;
})(self);
