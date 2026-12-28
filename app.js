/* หน้าจอของแอป: แปลง โดรน วางแผน ติดตาม รายงาน ทดสอบ */
{
const K = UavCalc, TR = UavTrack, $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const f = (x, n = 0) => Number.isFinite(+x) ? Number(x).toLocaleString('th-TH', { minimumFractionDigits: n, maximumFractionDigits: n }) : '–';
const hm = s => { const m = Math.round(s / 60); return m < 60 ? m + ' นาที' : Math.floor(m / 60) + ' ชม. ' + (m % 60) + ' นาที'; };
const ms = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const when = t => new Date(t).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
/* หน้าที่ฝังในกรอบของ claude.ai โหลดภาพดาวเทียมและอ่านตำแหน่งไม่ได้ แต่ใช้ได้เมื่อวางบนเว็บโฮสต์ */
const HOSTED = !(window.claude && window.claude.use) && window === window.top;

/* ---------- ข้อมูลอ้างอิงและค่าเริ่มต้น ---------- */
const COST0 = { id: 'cost', pe: 30, pm: 10, pw: 60, nw: 2, pr: 150, Cx: 200 };
const REF = {
  R1: { pts: [[0, 0], [200, 0], [200, 100], [0, 100]].map(q => K.toLL(q, [19.91, 99.83])), home: null,
    p: { W: 10, v: 5, tturn: 3, Tf: 600, tground: 0, Q: 10, Vt: 40, pe: 0, pm: 0, pw: 0, nw: 0, pr: 0, Cx: 0 } },
  R2: { pts: [[19.91, 99.83], [19.9101349, 99.8329651], [19.9123832, 99.8327738], [19.9121584, 99.8299044]], home: [19.9098201, 99.8298087],
    p: { W: 7, v: 7, tturn: 4, Tf: 540, tground: 300, Q: 5, Vt: 100, pe: 30, pm: 10, pw: 60, nw: 2, pr: 150, Cx: 200 } },
};
const BUILTIN = {
  plots: { ex1: { id: 'ex1', name: 'แปลงตัวอย่างในบทที่ 3', crop: 'ข้าว', pts: REF.R2.pts, home: REF.R2.home, at: 0 } },
  uavs: {
    exspray: { id: 'exspray', name: 'โดรนพ่นสาร ค่าตัวอย่างบทที่ 3', type: 'spray', W: 7, v: 7, tturn: 4, Tf: 540, tground: 300, Q: 5, Vt: 100, note: 'ค่าสมมติจากตารางที่ 3.5' },
    exsurvey: { id: 'exsurvey', name: 'โดรนสำรวจ ค่าสมมติ', type: 'survey', W: 20, v: 5, tturn: 3, Tf: 1200, tground: 180, note: 'ค่าสมมติ ให้แก้ตามรุ่นที่ใช้จริง' },
    t100: { id: 't100', name: 'DJI Agras T100 (ต้องปรับค่า)', type: 'spray', W: 9, v: 10, tturn: 4, Tf: 540, tground: 300, Q: 30, Vt: 100, note: 'ผู้ผลิตระบุถัง 100 ลิตร แนวพ่น 5-13 ม. อัตราพ่นสูงสุด 30 ลิตร/นาที บิน 9-12 นาที ส่วนความเร็ว เวลาเปลี่ยนแนว และเวลาบนพื้นเป็นค่าสมมติ' },
  },
  cfg: { cost: COST0 },
};

/* ---------- สถานะหน้าจอ (จำในเครื่องนี้) ---------- */
let ui = { tab: 'plot', draft: {}, open: {} };
try { ui = { ...ui, ...JSON.parse(localStorage.getItem('uavfarm-ui')) }; } catch (e) {}
const saveUi = () => { try { localStorage.setItem('uavfarm-ui', JSON.stringify(ui)); } catch (e) {} };
let imp = null;   /* ไฟล์บันทึกการบินที่อ่านแล้วแต่ยังไม่ได้บันทึก */
let hist = [], mode = 'add', armed = '', undoFn = null, toastT, waiting = false;

const byName = (a, b) => (b.at || 0) - (a.at || 0) || a.name.localeCompare(b.name, 'th');
const plots = () => Store.all('plots').sort(byName), uavs = () => Store.all('uavs').sort(byName);
const missions = () => Store.all('missions').sort((a, b) => b.at - a.at);
const plot = () => Store.get('plots', ui.plot) || plots()[0] || null;
const uav = () => Store.get('uavs', ui.uav) || uavs()[0] || null;
const mission = () => Store.get('missions', ui.mission) || missions()[0] || null;
const cost = () => ({ ...COST0, ...Store.get('cfg', 'cost') });
const xyOf = p => p.pts.map(q => K.toXY(q, p.pts[0]));
const params = (u, c) => ({ W: u.W, v: u.v, tturn: u.tturn, Tf: u.Tf, tground: u.tground, Q: u.Q, Vt: u.Vt, pe: c.pe, pm: c.pm, pw: c.pw, nw: c.nw, pr: c.pr, Cx: c.Cx });
function calc() {
  const p = plot(), u = uav();
  if (!p) return { error: 'ยังไม่มีแปลง ให้เพิ่มแปลงก่อน' };
  if (!u) return { error: 'ยังไม่มีโปรไฟล์โดรน ให้เพิ่มโดรนก่อน' };
  return K.plan(p.pts, p.home, params(u, cost()), u.type === 'spray');
}

function toast(msg, undo) {
  undoFn = undo || null;
  $('#toast').innerHTML = '<span></span>' + (undo ? '<button id="undo">เลิกทำ</button>' : '');
  $('#toast span').textContent = msg; $('#toast').hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { $('#toast').hidden = true; }, 7000);
}
$('#toast').onclick = e => { if (e.target.id === 'undo' && undoFn) { undoFn(); undoFn = null; $('#toast').hidden = true; draw(); } };

/* ---------- แผนที่ ---------- */
const COL = ['#c2410c', '#1d4ed8', '#7e22ce', '#0f766e', '#be123c', '#854d0e'];
let map = null, layer = null, tilesOk = false;
if (window.L) {
  map = L.map('map', { maxZoom: 21, zoomSnap: 0.5 }); map.setView([19.911, 99.831], 16);
  layer = L.layerGroup().addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.scale({ imperial: false, position: 'topright' }).addTo(map);
  if (HOSTED) {
    const t = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxNativeZoom: 18, maxZoom: 21, attribution: 'ภาพ: Esri, Maxar, Earthstar Geographics' });
    t.on('tileload', () => { if (!tilesOk) { tilesOk = true; drawMap(); } });
    t.addTo(map);
  }
  map.on('click', e => {
    if (ui.tab !== 'plot') return;
    const p = plot(), q = [e.latlng.lat, e.latlng.lng];
    if (!p) return toast('กดเพิ่มแปลงใหม่ก่อน');
    remember(p);
    if (mode === 'home') { p.home = q; mode = 'add'; } else p.pts.push(q);
    Store.put('plots', p); draw();
  });
}
const hasTrack = () => { const m = mission(); return !!imp || !!(m && m.log.some(x => x.track)); };
const remember = p => { hist.push(JSON.stringify([p.id, p.pts, p.home])); if (hist.length > 50) hist.shift(); };
/* ภารกิจเก็บข้อมูลเข้าไว้ครบ จึงสร้างเส้นทางเดิมกลับมาได้เสมอ */
const planOf = m => K.plan(m.plot.pts, m.plot.home, m.params, m.uav.type === 'spray');
const shown = () => { const m = (ui.tab === 'track' || ui.tab === 'report') && mission(); return m ? m.plot : ui.tab === 'track' || ui.tab === 'report' ? null : plot(); };
function fit() {
  const p = shown(); if (!map || !p) return;
  map.invalidateSize();
  if (p.pts.length > 1) map.fitBounds(L.latLngBounds([...p.pts, ...(p.home ? [p.home] : [])]), { paddingTopLeft: [28, 56], paddingBottomRight: [28, 32], animate: false });
  else if (p.pts.length) map.setView(p.pts[0], 17);
}
const icon = (c, z, t = '') => L.divIcon({ className: c, iconSize: [z, z], html: t });
function drawMap() {
  const p = shown(), ed = ui.tab === 'plot';
  $('#mapnote').textContent = !map ? 'โหลดแผนที่ไม่ได้ ใช้การวางพิกัดแทน' :
    !ed ? (ui.tab === 'plan' ? 'หนึ่งสีคือหนึ่งเที่ยวบิน' : (ui.tab === 'track' || ui.tab === 'report') && p ? hasTrack() ? 'เส้นส้มคือเส้นทางที่บินจริง' : 'เส้นเขียวเข้มคือส่วนที่ทำแล้ว' : '') :
    mode === 'home' ? 'แตะตำแหน่งจุดขึ้น-ลง' : 'แตะเพื่อเพิ่มมุมแปลง ลากจุดเพื่อแก้';
  if (!map) return; layer.clearLayers(); if (!p) return;
  const bad = p.pts.length > 2 && K.checkPolygon(xyOf(p));
  if (p.pts.length > 1) L.polygon(p.pts, { color: bad ? '#c2410c' : tilesOk ? '#fff' : '#1d5b35', weight: 3, fillColor: '#8fbf3f', fillOpacity: .3, interactive: false }).addTo(layer);
  const line = (pts, o, st) => L.polyline(pts.map(q => K.toLL(q, o)), { interactive: false, ...st }).addTo(layer);
  if (ui.tab === 'plan') { const r = calc(); if (!r.error) r.flights.forEach((q, i) => line(q.pts, r.origin, { color: COL[i % 6], weight: 2.5 })); }
  if (ui.tab === 'track' || ui.tab === 'report') {
    const m = mission(), r = planOf(m);
    if (!r.error) {
      /* มีเส้นทางจริงจากไฟล์ให้วาดเส้นจริง ถ้าไม่มีให้ระบายตามพื้นที่ที่บันทึก */
      const real = m.log.map(x => x.track).concat(imp ? imp.map(x => x.track) : []).filter(Boolean);
      let left = real.length ? 0 : K.progress(m.log, m.result.A) / 100 * r.Lw;
      r.segs.forEach(q => {
        line(q, r.origin, { color: tilesOk ? '#fff' : '#7d9a72', weight: 1.5 });
        if (left > 0) {
          const d = K.dist(q[0], q[1]), k = Math.min(1, left / (d || 1)); left -= d;
          line([q[0], [q[0][0] + (q[1][0] - q[0][0]) * k, q[0][1] + (q[1][1] - q[0][1]) * k]], r.origin, { color: tilesOk ? '#7ed321' : '#1d5b35', weight: 5 });
        }
      });
      real.forEach(t => L.polyline(TR.latlon(t), { color: '#d9480f', weight: 3, interactive: false }).addTo(layer));
    }
  }
  if (ed) p.pts.forEach((q, i) => {
    const mk = L.marker(q, { draggable: true, icon: icon('vx', 26, String(i + 1)), title: 'จุดที่ ' + (i + 1) });
    mk.on('dragend', () => { const z = mk.getLatLng(), c = plot(); remember(c); c.pts[i] = [z.lat, z.lng]; Store.put('plots', c); draw(); }).addTo(layer);
  });
  if (p.home) {
    const mk = L.marker(p.home, { draggable: ed, icon: icon('hm', 20), title: 'จุดขึ้น-ลง' });
    mk.on('dragend', () => { const z = mk.getLatLng(), c = plot(); remember(c); c.home = [z.lat, z.lng]; Store.put('plots', c); draw(); }).addTo(layer);
  }
}

/* ---------- ส่วนประกอบหน้าจอ ---------- */
const opts = (a, v) => a.map(x => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
const num = (id, label, v, err) => `<label>${label}<input id="${id}" type="number" inputmode="decimal" step="any" value="${esc(v ?? '')}"${err ? ' aria-invalid="true"' : ''}>${err ? `<span class="err">${esc(err)}</span>` : ''}</label>`;
const det = (k, title, body) => `<details data-k="${k}"${ui.open[k] ? ' open' : ''}><summary>${title}</summary>${body}</details>`;
const stat = (a, b, c = '') => `<div><dt>${a}</dt><dd>${b}${c ? ` <small>${c}</small>` : ''}</dd></div>`;
const tr = (...c) => '<tr>' + c.map((x, i) => `<td${i ? ' class="n"' : ''}>${x}</td>`).join('') + '</tr>';
const delBtn = (k, label) => `<button id="${k}" class="d">${armed === k ? 'กดอีกครั้งเพื่อลบ' : label}</button>`;
const UF = [['W', 'ความกว้างแนวปฏิบัติงาน (ม.)'], ['v', 'ความเร็วเฉลี่ย (ม./วินาที)'], ['Tf', 'เวลาบินต่อเที่ยว (วินาที)'], ['tturn', 'เวลาเปลี่ยนแนว (วินาที)'], ['tground', 'เวลาบนพื้นต่อเที่ยว (วินาที)'], ['Q', 'อัตราไหลของสาร (ลิตร/นาที)', 1], ['Vt', 'ความจุถัง (ลิตร)', 1]];
const CF = [['pe', 'ค่าพลังงาน (บาท/เที่ยว)'], ['pm', 'ราคาสาร (บาท/ลิตร)'], ['pw', 'ค่าแรง (บาท/คน/ชม.)'], ['nw', 'จำนวนคน'], ['pr', 'บำรุงรักษา (บาท/ชม.บิน)'], ['Cx', 'ค่าเดินทาง (บาท/ภารกิจ)']];
let uErr = {}, uDraft = null, landErr = '';

const V = {
plot() {
  const p = plot();
  if (!p) return `<h2>แปลงเกษตร</h2><p>ยังไม่มีแปลง</p><div class="row"><button class="p" id="pnew">เพิ่มแปลงใหม่</button></div>`;
  const xy = p.pts.length ? xyOf(p) : [], e = K.checkPolygon(xy), A = e ? 0 : K.area(xy);
  return `<h2>แปลงเกษตร</h2><label>เลือกแปลง<select id="psel">${opts(plots(), p.id)}</select></label>
<div class="g2"><label>ชื่อแปลง<input id="pname" value="${esc(p.name)}"></label><label>ชนิดพืช<input id="pcrop" value="${esc(p.crop)}"></label></div>
${e ? `<p class="err" id="perr">${esc(e)}</p>` : `<dl>${stat('พื้นที่', `<span id="rai">${f(A / 1600, 2)}</span>`, 'ไร่')}${stat('ตารางเมตร', f(A, 1))}</dl>`}
<div class="row"><button id="pundo"${hist.length ? '' : ' disabled'}>ย้อนกลับ</button><button id="phome">${p.home ? 'ย้ายจุดขึ้น-ลง' : 'วางจุดขึ้น-ลง'}</button>${HOSTED && navigator.geolocation ? '<button id="pgps">เพิ่มจุดที่ฉันยืน</button>' : ''}<button id="pclear"${p.pts.length ? '' : ' disabled'}>ล้างจุด</button></div>
<div class="row"><button class="p" id="pnext"${e ? ' disabled' : ''}>วางแผนภารกิจ</button><button id="pnew">เพิ่มแปลงใหม่</button>${delBtn('pdel', 'ลบแปลง')}</div>
${det('coords', 'แก้หรือวางพิกัด', `<label>หนึ่งจุดต่อบรรทัด: ละติจูด, ลองจิจูด<textarea id="coords" rows="6">${esc(p.pts.map(q => q[0].toFixed(7) + ', ' + q[1].toFixed(7)).join('\n'))}</textarea></label><p class="mut">ใน Google Maps กดค้างที่มุมแปลง แล้วคัดลอกตัวเลขพิกัดมาวางทีละบรรทัด</p><div class="row"><button id="bcoords">ใช้พิกัดนี้</button></div>`)}
${det('file', 'เปิดไฟล์ KML หรือ GeoJSON', `<label>ไฟล์จาก Google Earth หรือเครื่องรับ GNSS<input id="pfile" type="file"></label>`)}
${det('rect', 'สร้างแปลงสี่เหลี่ยมจากความกว้างและยาว', `<div class="g2">${num('rw', 'ด้านยาว (ม.)', 200)}${num('rh', 'ด้านกว้าง (ม.)', 100)}</div><div class="row"><button id="brect">สร้างเป็นแปลงใหม่</button></div>`)}`;
},
uav() {
  const u = uDraft || uav(), sp = !u || u.type === 'spray';
  if (!u) return `<h2>โปรไฟล์โดรน</h2><p>ยังไม่มีโปรไฟล์</p><div class="row"><button class="p" id="unew">เพิ่มโดรนใหม่</button></div>`;
  return `<h2>${uDraft && uDraft.isNew ? 'เพิ่มโดรนใหม่' : 'โปรไฟล์โดรน'}</h2>${uDraft && uDraft.isNew ? '' : `<label>เลือกโดรน<select id="usel">${opts(uavs(), u.id)}</select></label>`}
<label>ชื่อหรือรุ่น<input id="u-name" value="${esc(u.name)}">${uErr.name ? `<span class="err">${uErr.name}</span>` : ''}</label>
<label>ประเภทงาน<select id="u-type"><option value="spray"${sp ? ' selected' : ''}>พ่นสาร</option><option value="survey"${sp ? '' : ' selected'}>สำรวจถ่ายภาพ</option></select></label>
<div class="g2">${UF.filter(x => sp || !x[2]).map(([k, n]) => num('u-' + k, n, u[k], uErr[k])).join('')}</div>
<label>หมายเหตุหรือแหล่งที่มาของค่า<input id="u-note" value="${esc(u.note)}"></label>
<div class="row"><button class="p" id="usave">บันทึกโปรไฟล์</button>${uDraft ? '<button id="ucancel">ยกเลิก</button>' : `<button id="unew">เพิ่มโดรนใหม่</button>${delBtn('udel', 'ลบโดรน')}`}</div>
<p class="mut">เวลาบินต่อเที่ยวให้ใช้ค่าขณะบรรทุกจริง และเผื่อแบตเตอรี่สำรองไว้แล้ว</p>`;
},
plan() {
  return `<h2>วางแผนภารกิจ</h2><div class="g2"><label>แปลง<select id="psel">${opts(plots(), plot()?.id)}</select></label><label>โดรน<select id="usel">${opts(uavs(), uav()?.id)}</select></label></div>
<div id="res">${planRes()}</div>
${det('cost', 'ราคาและค่าแรง', `<div class="g2">${CF.map(([k, n]) => num('c-' + k, n, cost()[k])).join('')}</div><p class="err" id="cerr"></p>`)}
<p class="mut">ค่าประมาณเพื่อวางแผน ไม่รวมผลของลม สิ่งกีดขวาง และเวลาขึ้นลงแนวดิ่ง ให้ใช้อัตราสารตามฉลากเสมอ</p>`;
},
track() {
  const m = mission();
  if (m && imp) return impView(m);
  if (!m) return `<h2>ติดตามภารกิจ</h2><p>ยังไม่มีภารกิจ วางแผนแล้วกดบันทึกเป็นภารกิจก่อน</p><div class="row"><button class="p" data-go="plan">ไปวางแผน</button></div>`;
  const A = m.result.A, pc = K.progress(m.log, A), left = Math.max(0, A - m.log.reduce((t, x) => t + x.area, 0)) / 1600, i = m.log.length;
  const plan = m.result.flights[i], next = Math.min(left, plan ? plan.area / 1600 : left), S = K.STATUS;
  const B = { preparing: 'เริ่มเตรียมภารกิจ', flying: 'เริ่มบินเที่ยวที่ ' + (i + 1), cancelled: 'ยกเลิกภารกิจ' };
  const hint = { planned: 'คำนวณแผนแล้ว ยังไม่เริ่มงาน', preparing: 'ตรวจเครื่อง เติมสาร และติดตั้งแบตเตอรี่', reloading: 'เติมสารหรือเปลี่ยนแบตเตอรี่ แล้วเริ่มเที่ยวถัดไป', rework: 'หยุดกลางคัน เมื่อพร้อมให้เตรียมภารกิจเพื่อทำต่อ', completed: 'ทำครบทั้งแปลงแล้ว', cancelled: 'ยกเลิกก่อนเริ่มบิน' };
  return `<h2>ติดตามภารกิจ</h2><label>เลือกภารกิจ<select id="msel">${opts(missions(), m.id)}</select></label>
<p style="margin:18px 0 4px"><span class="st" id="mst">${S[m.status][0]}</span></p>${hint[m.status] ? `<p class="mut" style="margin:4px 0">${hint[m.status]}</p>` : ''}
<div class="bar" role="progressbar" aria-label="ความคืบหน้า" aria-valuenow="${Math.round(pc)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pc}%"></i></div>
<p style="margin:0"><b id="mpc">${f(pc, pc % 1 ? 1 : 0)}%</b> ทำแล้ว ${f(A / 1600 - left, 2)} จาก ${f(A / 1600, 2)} ไร่ บินแล้ว ${i} เที่ยว จากแผน ${m.result.N} เที่ยว</p>
${m.status === 'flying' ? `<p style="font-size:25px;font-weight:600;margin:16px 0 0"><span id="clock">0:00</span> <small class="mut">จากเวลาบินต่อเที่ยว ${ms(m.params.Tf)} นาที</small></p>
<div class="g2">${num('l-rai', 'พื้นที่ที่ทำได้ (ไร่)', next.toFixed(2))}${num('l-min', 'เวลาบินจริง (นาที)', '')}${m.uav.type === 'spray' ? num('l-lit', 'สารที่ใช้จริง (ลิตร)', '') : ''}${num('l-dist', 'ระยะบินจริง (ม.)', '')}</div>
<p class="mut">ถ้าไม่ใส่เวลาบิน ระบบใช้เวลาตั้งแต่กดเริ่มจนกดจบเที่ยว ช่องอื่นเว้นว่างได้</p>${landErr ? `<p class="err" id="lerr">${esc(landErr)}</p>` : ''}
<div class="row"><button class="p" id="lland">จบเที่ยวบิน</button><button id="lstop">หยุดกลางคัน</button></div>` :
  `<div class="row">${S[m.status][1].map(t => `<button data-to="${t}" class="${t === 'cancelled' ? 'd' : 'p'}">${B[t]}</button>`).join('')}${m.status === 'completed' ? '<button class="p" data-go="report">ดูรายงาน</button>' : ''}</div>`}
${!['completed', 'cancelled'].includes(m.status) ? `<h3>บินมาแล้ว</h3><p class="mut" style="margin:0">เลือกไฟล์บันทึกการบิน DJI ได้ครั้งละหลายไฟล์ หนึ่งไฟล์คือหนึ่งเที่ยว รับไฟล์ CSV, KML, GPX และ SRT</p>
<label>ไฟล์บันทึกการบิน<input id="logfile" type="file" multiple></label><p class="err" id="imperr" role="alert">${esc(impErr)}</p>
${det('how', 'วิธีเอาไฟล์ออกจากแอป DJI', `<ol style="padding-left:22px;margin:6px 0"><li>เปิด <a href="https://www.phantomhelp.com/logviewer/upload/" target="_blank" rel="noopener">PhantomHelp Log Viewer</a> ในเบราว์เซอร์ของมือถือ</li><li>กดเลือกไฟล์ แล้วหาโฟลเดอร์ของแอป DJI ในแอปไฟล์ เข้าโฟลเดอร์ FlightRecord เลือกไฟล์ .txt ที่ตรงกับวันบิน</li><li>เมื่อเว็บอ่านเสร็จ ดาวน์โหลดเป็น CSV แล้วกลับมาเลือกไฟล์นั้นที่นี่</li></ol><p class="mut">Android หรือรีโมตที่มีจอมักต้องต่อสายกับคอมพิวเตอร์เพื่อคัดลอกไฟล์ .txt ก่อน อีกทางคือ <a href="https://airdata.com" target="_blank" rel="noopener">AirData</a> ซึ่งแผนฟรีดาวน์โหลด CSV ได้ ทั้งสองเว็บจะได้รับพิกัดการบินของคุณ</p><p class="mut">ไฟล์ SRT คือคำบรรยายวิดีโอ มีข้อมูลเฉพาะช่วงที่อัดวิดีโอ ไฟล์ KML ไม่มีเวลาบิน ต้องใส่เวลาเอง</p>`)}` : ''}
${m.log.length ? `<h3>บันทึกเที่ยวบิน</h3>${logTable(m)}` : ''}
<div class="row">${delBtn('mdel', 'ลบภารกิจ')}</div>`;
},
report() {
  const m = mission();
  if (!m) return `<h2>รายงานภารกิจ</h2><p>ยังไม่มีภารกิจให้สรุป</p><div class="row"><button class="p" data-go="plan">ไปวางแผน</button></div>${backup()}`;
  const r = m.result, a = actual(m), all = missions();
  return `<h2>รายงานภารกิจ</h2><label>เลือกภารกิจ<select id="msel">${opts(all, m.id)}</select></label>
<p>${esc(m.plot.name)}${m.plot.crop ? ' ปลูก' + esc(m.plot.crop) : ''} ใช้ ${esc(m.uav.name)} สถานะ <b>${K.STATUS[m.status][0]}</b></p>
<h3>แผนเทียบกับผลจริง</h3><div class="scroll"><table><tr><th>รายการ</th><th class="n">แผน</th><th class="n">จริง</th><th class="n">คลาดเคลื่อน</th></tr>${compare(m).map(x => tr(x[0], x[1] == null ? '–' : f(x[1], x[4]), x[2] == null ? '–' : f(x[2], x[4]), x[3] == null ? '–' : f(x[3], 1) + '%')).join('')}</table></div>
<p class="mut">${m.status === 'completed' ? 'คลาดเคลื่อนตามสมการ 3.10 เมื่อผลจริงเป็นค่าอ้างอิง' : 'คลาดเคลื่อนจะแสดงเมื่อภารกิจเสร็จสิ้น'}</p>
${trackSum(m)}<h3>ต้นทุนตามแผน</h3><table>${[['ค่าพลังงาน', r.cost.Ce], ['ค่าสาร', r.cost.Cm], ['ค่าแรง', r.cost.Cl], ['บำรุงรักษาและค่าเสื่อม', r.cost.Cr], ['ค่าเดินทาง', r.cost.Cx]].map(x => tr(x[0], f(x[1], 2))).join('')}${tr('<b>รวม (บาท)</b>', '<b>' + f(r.C, 2) + '</b>')}${tr('ต่อไร่ (บาท)', f(r.Cu, 2))}</table>
${m.log.length ? `<h3>เที่ยวบิน</h3>${logTable(m)}` : ''}
<div class="row"><button class="p" id="rcopy">คัดลอกรายงาน</button><button id="rcsv">ดาวน์โหลด CSV ทุกภารกิจ</button></div>
<h3>ภารกิจทั้งหมด ${all.length} รายการ</h3><table><tr><th>ภารกิจ</th><th>สถานะ</th><th class="n">คืบหน้า</th></tr>${all.map(x => `<tr><td>${esc(x.name)}</td><td>${K.STATUS[x.status][0]}</td><td class="n">${f(K.progress(x.log, x.result.A))}%</td></tr>`).join('')}</table>${backup()}`;
},
test() {
  const R = refRows(), ok = R.every(x => x.ok), T = Store.all('tests').sort((a, b) => b.at - a.at), t = ui.test;
  return `<h2>ทดสอบกับผู้ใช้</h2><p class="mut">จับเวลาและนับจำนวนครั้งที่แตะ ตามงานในตารางที่ 3.9 ใช้รหัสแทนชื่อผู้ทดสอบ</p>
<div class="g2"><label>รหัสผู้ทดสอบ<input id="t-who" value="${esc(ui.draft['t-who'] || '')}" placeholder="เช่น P01"></label><label>แอปที่ทดสอบ<select id="t-app"><option value="this">ระบบนี้</option><option value="other"${ui.draft['t-app'] === 'other' ? ' selected' : ''}>แอปที่ใช้เทียบ</option></select></label></div>
<label>งาน<select id="t-task">${Object.entries(TASKS).map(([k, v]) => `<option value="${k}"${ui.draft['t-task'] === k ? ' selected' : ''}>${k} ${v}</option>`).join('')}</select></label>
<div class="row"><button class="p" id="tstart"${t ? ' disabled' : ''}>เริ่มจับเวลา</button></div>
${T.length ? `<h3>ค่าเฉลี่ย</h3><table><tr><th>งานและแอป</th><th class="n">สำเร็จ</th><th class="n">เวลา (วินาที)</th><th class="n">แตะ (ครั้ง)</th></tr>${testAvg(T)}</table>
<h3>ผลรายครั้ง</h3><table><tr><th>ผู้ทดสอบ</th><th>งาน</th><th class="n">วินาที</th><th class="n">แตะ</th><th></th></tr>${T.slice(0, 200).map(x => `<tr><td>${esc(x.who)}</td><td>${x.task} ${x.app === 'this' ? 'ระบบนี้' : 'แอปเทียบ'}${x.ok ? '' : ' <span class="err">ไม่สำเร็จ</span>'}</td><td class="n">${f(x.sec, 1)}</td><td class="n">${f(x.taps)}</td><td><button data-tdel="${esc(x.id)}" style="min-height:36px;padding:2px 10px" aria-label="ลบผลของ ${esc(x.who)}">ลบ</button></td></tr>`).join('')}</table>
<div class="row"><button id="tcsv">ดาวน์โหลด CSV</button></div>` : '<p>ยังไม่มีผลทดสอบ</p>'}
<h2 style="margin-top:36px">ตรวจสูตรคำนวณ</h2><p class="${ok ? 'good' : 'err'}" id="refsum">${ok ? `ตรงกับค่าอ้างอิงทั้ง ${R.length} รายการ` : 'มีบางรายการไม่ตรง'}</p>
<p class="mut">R1 คือแปลง 200 × 100 ม. ที่คิดมือได้ R2 คือตัวอย่างหัวข้อ 3.6 ของเล่ม คำนวณสดทุกครั้งที่เปิดหน้านี้</p>
<div class="scroll"><table><tr><th>รายการ</th><th class="n">ในเล่ม</th><th class="n">ระบบ</th><th></th></tr>${R.map(x => `<tr><td>${x.k} ${x.n}</td><td class="n">${f(x.x, x.d)}</td><td class="n">${f(x.y, x.d)}</td><td class="${x.ok ? 'good' : 'err'}">${x.ok ? 'ตรง' : 'ไม่ตรง'}</td></tr>`).join('')}</table></div>
<h3>R2 เมื่อนับการบินกลับทุกเที่ยว</h3><p>ในเล่มบิน 4 เที่ยวแต่นับไปกลับจุดขึ้น-ลงครั้งเดียว หน้าวางแผนจึงใช้ค่าที่แก้แล้ว</p>${fixTable()}`;
} };

const backup = () => det('bk', 'สำรองและย้ายข้อมูล', `<p class="mut">ไฟล์สำรองมีแปลง โดรน ภารกิจ และผลทดสอบทั้งหมด เปิดในอีกเครื่องเพื่อย้ายหรือรวมข้อมูล รายการเดียวกันจะใช้ค่าจากไฟล์</p><div class="row"><button id="bksave">บันทึกไฟล์สำรอง</button></div><label>เปิดไฟล์สำรอง<input id="bkfile" type="file"></label>`);
const FERR = { txt: 'ไฟล์ .txt ของ DJI เข้ารหัสไว้ แอปนี้เปิดตรง ๆ ไม่ได้ ให้แปลงเป็น CSV ก่อนตามวิธีด้านล่าง', nogps: 'ไม่พบตำแหน่ง GPS ในไฟล์นี้', unknown: 'ไม่รู้จักรูปแบบไฟล์นี้ ใช้ CSV จาก PhantomHelp หรือ AirData, KML, GPX หรือ SRT' };
let impErr = '';
const metres = d => d >= 1000 ? f(d / 1000, 1) + ' กม.' : f(d) + ' ม.';
function impView(m) {
  const n = m.log.length, total = imp.reduce((t, x) => t + (+x.rai || 0), 0), left = (m.result.A - m.log.reduce((t, x) => t + x.area, 0)) / 1600;
  return `<h2>ตรวจก่อนบันทึก</h2><p>${esc(m.name)} เหลือ ${f(left, 2)} ไร่ ไฟล์ที่เลือกรวม <b id="i-sum">${f(total, 2)}</b> ไร่</p>
${imp.map((x, i) => `<h3>เที่ยวที่ ${n + i + 1}</h3><p class="mut" style="margin:0;overflow-wrap:anywhere">${esc(x.name)}${x.start ? ' บินเมื่อ ' + when(x.start) : ''}</p>
${x.away > 100 ? `<p class="err">เส้นทางนี้อยู่ห่างจากแปลง ${metres(x.away)} ตรวจว่าเลือกภารกิจและไฟล์ถูกหรือไม่</p>` : ''}
<table>${tr('ระยะบิน', metres(x.dist))}${x.sec != null ? tr('เวลาที่ลอยอยู่', ms(x.sec) + ' นาที') : ''}${tr('พื้นที่ที่วัดได้จากเส้นทาง', f(x.area / 1600, 2) + ' ไร่')}${x.speed ? tr('ความเร็วเฉลี่ยในแนวบิน', f(x.speed, 1) + ' ม./วินาที') : ''}${x.dev != null && x.away <= 100 ? tr('ห่างจากแนวตามแผนเฉลี่ย', f(x.dev, 1) + ' ม.') : ''}</table>
<div class="g2">${num('i-rai-' + i, 'พื้นที่ที่บันทึก (ไร่)', x.rai)}${x.sec == null ? num('i-min-' + i, 'เวลาบิน (นาที)', x.min) : ''}${m.uav.type === 'spray' ? num('i-lit-' + i, 'สารที่ใช้จริง (ลิตร)', x.lit) : ''}</div>`).join('')}
<p class="mut">ระบบนับพื้นที่จากแนวบินที่ขนานกัน กว้างแนวละ ${f(m.params.W, 1)} ม. ถ้าบินครบแล้วแต่วัดได้น้อยกว่าเพราะ GPS คลาด ให้แก้ตัวเลขได้ ค่าที่วัดได้ยังเก็บไว้ในรายงาน</p>
<p class="err" id="imperr" role="alert">${esc(impErr)}</p><div class="row"><button class="p" id="isave">บันทึก ${imp.length} เที่ยวบิน</button><button id="icancel">ยกเลิก</button></div>`;
}
async function readLogs(files) {
  const m = mission(), plan = planOf(m), got = []; impErr = '';
  for (const file of files) {
    const o = TR.parse(await file.text(), file.name), bad = o.error || (got.length > 49 && 'unknown');
    if (bad) { impErr = `${file.name}: ${FERR[bad]}`; draw(); return; }
    got.push({ name: file.name, o });
  }
  got.sort((a, b) => (a.o.at || 0) - (b.o.at || 0));
  const seen = m.log.map(x => x.track).filter(Boolean); let left = m.result.A - m.log.reduce((t, x) => t + x.area, 0); const res = [];
  for (const g of got) {
    const a = TR.analyse(g.o, m.plot.pts, m.params.W, plan, seen);
    if (a.error) { impErr = `${g.name}: ${FERR[a.error]}`; draw(); return; }
    if (seen.some(t => JSON.stringify(t) === JSON.stringify(a.track))) { impErr = `${g.name}: ไฟล์นี้บันทึกไปแล้ว หรือเลือกซ้ำ`; draw(); return; }
    seen.push(a.track); const area = Math.min(a.area, left); left -= area;
    res.push({ name: g.name, ...a, rai: (area / 1600).toFixed(2) });
  }
  if (!res.length) return;
  imp = res; imp.mission = m.id; draw(); fit(); scrollTo(0, 0);
}
function saveImport() {
  const m = mission(), before = JSON.parse(JSON.stringify(m)), A = m.result.A, bad = s => { impErr = s; $('#imperr').textContent = s; };
  let left = A - m.log.reduce((t, x) => t + x.area, 0);
  const go2 = (to, t) => { if (!K.canMove(m.status, to)) throw new Error(to); m.status = to; (m.hist ||= []).push({ s: to, t }); };
  for (let i = 0; i < imp.length; i++) {
    const x = imp[i], rai = x.rai === '' ? NaN : +x.rai, sec = x.sec ?? (x.min ? +x.min * 60 : NaN), lit = x.lit ? +x.lit : null, no = 'เที่ยวที่ ' + (before.log.length + i + 1) + ': ';
    if (left < 1e-6) return bad(no + 'เที่ยวก่อนหน้าทำครบทั้งแปลงแล้ว ให้ลดพื้นที่ของเที่ยวก่อน');
    if (!(rai > 0)) return bad(no + 'ใส่พื้นที่มากกว่า 0 ไร่');
    if (rai * 1600 > left + 16) return bad(no + `ใส่ได้ไม่เกินพื้นที่ที่เหลือ ${f(left / 1600, 2)} ไร่`);
    if (!(sec > 0)) return bad(no + 'ใส่เวลาบินมากกว่า 0 นาที');
    if (lit != null && !(lit >= 0)) return bad(no + 'ปริมาณสารต้องไม่ติดลบ');
    const area = Math.abs(rai * 1600 - left) <= 16 ? left : rai * 1600, t0 = x.start || Date.now(), end = t0 + (x.start ? sec * 1000 : 0);
    /* เดินสถานะตามเส้นทางในตาราง 3.4 ทุกขั้น */
    if (m.status === 'planned' || m.status === 'rework') go2('preparing', t0);
    if (m.status !== 'flying') go2('flying', t0);
    m.log.push({ start: t0, end, area, sec, liters: lit, dist: x.dist, src: x.kind, cov: x.area, track: x.track, ...(x.dev != null ? { dev: x.dev } : {}), ...(x.speed ? { speed: x.speed } : {}) });
    left -= area; go2(K.progress(m.log, A) >= 99.999 ? 'completed' : 'reloading', end);
  }
  delete m.started; const n = imp.length; imp = null; impErr = '';
  ['l-rai', 'l-min', 'l-lit', 'l-dist'].forEach(k => delete ui.draft[k]);
  Store.put('missions', m); draw(); fit(); scrollTo(0, 0);
  toast(m.status === 'completed' ? 'บันทึกแล้ว ภารกิจเสร็จสิ้น' : `บันทึก ${n} เที่ยวบินแล้ว`, () => Store.put('missions', before));
}
function trackSum(m) {
  const t = m.log.filter(x => x.track); if (!t.length) return '';
  const av = k => { const a = t.filter(x => x[k] != null), w = a.reduce((s, x) => s + x.cov, 0); return w ? a.reduce((s, x) => s + x[k] * x.cov, 0) / w : null; }, cov = t.reduce((s, x) => s + x.cov, 0), v = av('speed'), d = av('dev');
  return `<h3>วัดจากไฟล์บันทึกการบิน ${t.length} เที่ยว</h3><table>${tr('พื้นที่ที่แนวบินครอบคลุม', `${f(cov / 1600, 2)} ไร่ (${f(cov / m.result.A * 100, 1)}% ของแปลง)`)}${v ? tr('ความเร็วเฉลี่ยในแนวบิน', `${f(v, 1)} ม./วินาที (แผน ${f(m.params.v, 1)})`) : ''}${d != null ? tr('ห่างจากแนวตามแผนเฉลี่ย', f(d, 1) + ' ม.') : ''}</table>`;
}

function planRes() {
  const r = calc(), u = uav();
  if (r.error) return `<p class="err">${esc(r.error)}</p><div class="row"><button data-go="plot">แก้แปลง</button><button data-go="uav">แก้โดรน</button></div>`;
  const sp = u.type === 'spray';
  return `<dl>${stat('พื้นที่', f(r.rai, 2), 'ไร่')}${stat('จำนวนเที่ยวบิน', `<span id="rN">${r.N}</span>`, 'เที่ยว')}${stat('ระยะบินรวม', f(r.L / 1000, 2), 'กม.')}${stat('เวลาบิน', hm(r.tfly))}${stat('เวลารวมทั้งงาน', hm(r.ttotal))}${sp ? stat('ปริมาณสาร', f(r.V, 1), 'ลิตร') : ''}${stat('ต้นทุนรวม', f(r.C), 'บาท')}${stat('ต้นทุนต่อไร่', f(r.Cu, 2), 'บาท')}</dl>
${plot().home ? '' : '<p class="err">ยังไม่ได้วางจุดขึ้น-ลง ระยะและเวลาจึงไม่รวมการบินไปกลับ</p>'}
<div class="row"><button class="p" id="mnew">บันทึกเป็นภารกิจ</button></div>
${det('fl', 'แผนรายเที่ยวบิน', `<table><tr><th>เที่ยว</th><th class="n">เวลาบิน</th><th class="n">ไร่</th>${sp ? '<th class="n">ลิตร</th>' : ''}</tr>${r.flights.map((q, i) => `<tr><td><span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${COL[i % 6]}"></span> ${i + 1}</td><td class="n">${ms(q.time)}</td><td class="n">${f(q.work / r.Lw * r.rai, 2)}</td>${sp ? `<td class="n">${f(q.liters, 1)}</td>` : ''}</tr>`).join('')}</table>`)}
${det('calc', 'รายละเอียดการคำนวณ', `<table>${[['ทิศทางแนวบิน (องศา ทวนเข็มจากทิศตะวันออก)', r.theta], ['จำนวนแนวบิน', r.n], ['ระยะปฏิบัติงาน Lw (ม.)', f(r.Lw, 1)], ['ระยะเปลี่ยนแนว Lt (ม.)', f(r.Lt, 1)], ['ระยะไปกลับจุดขึ้น-ลงทุกเที่ยว Lx (ม.)', f(r.Lx, 1)], ['ระยะบินรวม L (ม.)', f(r.L, 1)], ['จำนวนครั้งที่เปลี่ยนแนว', r.nt], ['เวลาบิน (วินาที)', f(r.tfly, 1)], ...(sp ? [['อัตราใช้สาร R (ลิตร/เฮกตาร์)', f(r.R, 2)], ['อัตราใช้สาร (ลิตร/ไร่)', f(r.R * .16, 2)]] : []), ['ค่าพลังงาน (บาท)', f(r.cost.Ce, 2)], ['ค่าสาร (บาท)', f(r.cost.Cm, 2)], ['ค่าแรง (บาท)', f(r.cost.Cl, 2)], ['บำรุงรักษา (บาท)', f(r.cost.Cr, 2)], ['ค่าเดินทาง (บาท)', f(r.cost.Cx, 2)]].map(x => tr(...x)).join('')}</table>`)}`;
}
const logTable = m => `<table><tr><th>เที่ยว</th><th>จบเมื่อ</th><th class="n">ไร่</th><th class="n">นาที</th>${m.uav.type === 'spray' ? '<th class="n">ลิตร</th>' : ''}</tr>${m.log.map((x, i) => `<tr><td>${i + 1}</td><td>${when(x.end)}</td><td class="n">${f(x.area / 1600, 2)}</td><td class="n">${f(x.sec / 60, 1)}</td>${m.uav.type === 'spray' ? `<td class="n">${x.liters == null ? '–' : f(x.liters, 1)}</td>` : ''}</tr>`).join('')}</table>`;
function actual(m) {
  const s = k => m.log.length && m.log.every(x => x[k] != null) ? m.log.reduce((t, x) => t + x[k], 0) : null;
  return { area: m.log.length ? s('area') : null, N: m.log.length || null, sec: s('sec'), liters: s('liters'), dist: s('dist') };
}
function compare(m) {
  const r = m.result, a = actual(m), e = (x, y) => m.status === 'completed' && y ? Math.abs(x - y) / y * 100 : null;
  return [['พื้นที่ (ไร่)', r.A / 1600, a.area == null ? null : a.area / 1600, null, 2], ['เที่ยวบิน', r.N, a.N, e(r.N, a.N), 0], ['ระยะบิน (ม.)', r.L, a.dist, e(r.L, a.dist), 0],
    ['เวลาบิน (นาที)', r.tfly / 60, a.sec == null ? null : a.sec / 60, e(r.tfly, a.sec), 1], ...(m.uav.type === 'spray' ? [['สาร (ลิตร)', r.V, a.liters, e(r.V, a.liters), 1]] : [])];
}

/* ---------- ทดสอบ ---------- */
const TASKS = { T1: 'กำหนดขอบเขตแปลงและดูพื้นที่', T2: 'ดูระยะทาง เวลา และจำนวนเที่ยวบิน', T3: 'ดูปริมาณสารและต้นทุน', T4: 'อัปเดตและดูสถานะภารกิจ' };
const refPlan = k => K.plan(REF[k].pts, REF[k].home, REF[k].p, true);
function refRows() {
  const a = refPlan('R1'), b = refPlan('R2'), o = b.draft, r = (k, n, x, y, d, tol) => ({ k, n, x, y, d, ok: Math.abs(x - y) <= tol });
  return [r('R1', 'พื้นที่ (ตร.ม.)', 20000, a.A, 1, .1), r('R1', 'จำนวนแนว', 10, a.n, 0, 0), r('R1', 'Lw (ม.)', 2000, a.Lw, 1, .06), r('R1', 'Lt (ม.)', 90, a.Lt, 1, .06), r('R1', 'เวลาบิน (วินาที)', 445, a.tfly, 1, .06), r('R1', 'สาร (ลิตร)', 66.67, a.V, 2, .006), r('R1', 'เที่ยวบิน', 2, a.N, 0, 0),
    r('R2', 'พื้นที่ (ตร.ม.)', 75024.2, b.A, 1, .3), r('R2', 'ทิศทาง (องศา)', 5, b.theta, 0, 0), r('R2', 'จำนวนแนว', 37, b.n, 0, 0), r('R2', 'L วิธีเดิม (ม.)', 11534.5, o.L, 1, .06), r('R2', 'เวลาบินวิธีเดิม (วินาที)', 1791.8, o.tfly, 1, .06), r('R2', 'สาร (ลิตร)', 127.6, b.V, 1, .06), r('R2', 'เที่ยวบิน', 4, b.N, 0, 0), r('R2', 'ต้นทุนวิธีเดิม (บาท)', 1770.31, o.C, 2, .02)];
}
function fixTable() {
  const b = refPlan('R2'), o = b.draft;
  return `<table><tr><th>รายการ</th><th class="n">ในเล่ม</th><th class="n">แก้แล้ว</th></tr>${[['ไปกลับจุดขึ้น-ลง (ม.)', o.Lx, b.Lx, 1], ['ระยะบินรวม (ม.)', o.L, b.L, 1], ['เวลาบิน (วินาที)', o.tfly, b.tfly, 1], ['เวลารวม (วินาที)', o.ttotal, b.ttotal, 1], ['เที่ยวบิน', o.N, b.N, 0], ['ต้นทุน (บาท)', o.C, b.C, 2], ['ต้นทุนต่อไร่ (บาท)', o.C / b.rai, b.Cu, 2]].map(x => tr(x[0], f(x[1], x[3]), f(x[2], x[3]))).join('')}</table>`;
}
function testAvg(T) {
  const g = {}; T.forEach(x => (g[x.task + '|' + x.app] ??= []).push(x));
  return Object.keys(g).sort().map(k => { const a = g[k], [t, p] = k.split('|'), av = q => a.reduce((s, x) => s + x[q], 0) / a.length; return tr(t + (p === 'this' ? ' ระบบนี้' : ' แอปเทียบ'), a.filter(x => x.ok).length + '/' + a.length, f(av('sec'), 1), f(av('taps'), 1)); }).join('');
}
function drawTest() {
  const t = ui.test, b = $('#testbar'); b.hidden = !t; document.body.classList.toggle('testing', !!t); if (!t) return;
  b.innerHTML = t.ask ? `<b>แตะทั้งหมดกี่ครั้งในแอปที่ใช้เทียบ</b><input id="t-taps" type="number" inputmode="numeric" min="0" style="width:110px" aria-label="จำนวนครั้งที่แตะ"><button data-t="save">บันทึก</button>` :
    `<b>${t.task} ${esc(t.who)} <span id="tclock"></span></b><button data-t="ok">สำเร็จ</button><button data-t="fail">ไม่สำเร็จ</button><button data-t="stop">เลิกจับเวลา</button>`;
  tick();
}
function endTest(ok, taps) {
  const t = ui.test;
  Store.put('tests', { id: newId(), who: t.who, app: t.app, task: t.task, ok, sec: Math.round(t.sec * 10) / 10, taps, at: t.start });
  ui.test = null; ui.tab = 'test'; saveUi(); draw(); toast(`บันทึกผล ${t.task} แล้ว ${f(t.sec, 1)} วินาที`);
}
$('#testbar').onclick = e => {
  const a = e.target.dataset.t, t = ui.test; if (!a || !t) return;
  if (a === 'stop') { ui.test = null; saveUi(); draw(); return; }
  if (a === 'save') { const v = $('#t-taps').value; if (v === '' || !(+v >= 0)) return $('#t-taps').focus(); return endTest(t.ok, Math.round(+v)); }
  t.sec = (Date.now() - t.start) / 1000; t.ok = a === 'ok';
  if (t.app === 'other') { t.ask = true; saveUi(); return drawTest(); }
  endTest(t.ok, t.taps);
};
/* นับการแตะทุกครั้ง ยกเว้นบนแถบจับเวลา */
addEventListener('pointerdown', e => { if (ui.test && !ui.test.ask && ui.test.app === 'this' && !e.target.closest('#testbar')) { ui.test.taps++; saveUi(); } }, true);
function tick() {
  const t = ui.test, c = $('#tclock'); if (t && c) c.textContent = ms((Date.now() - t.start) / 1000) + (t.app === 'this' ? ' แตะ ' + t.taps + ' ครั้ง' : '');
  const k = $('#clock'), m = k && mission(); if (m && m.started) { const s = (Date.now() - m.started) / 1000; k.textContent = s < 36000 ? ms(s) : hm(s); k.className = s > m.params.Tf ? 'err' : ''; }
}
setInterval(tick, 500);

/* ---------- วาดหน้า ---------- */
const TABS = [['plot', 'แปลง'], ['uav', 'โดรน'], ['plan', 'วางแผน'], ['track', 'ติดตาม'], ['report', 'รายงาน'], ['test', 'ทดสอบ']];
$('#nav').innerHTML = TABS.map(([k, n]) => `<button role="tab" data-tab="${k}">${n}</button>`).join('');
$('#nav').onclick = e => { const t = e.target.dataset.tab; if (t) go(t); };
function go(t) { imp = null; impErr = ''; $('#toast').hidden = true; ui.tab = t; mode = 'add'; armed = ''; landErr = ''; if (t !== 'uav') { uDraft = null; uErr = {}; } draw(); fit(); scrollTo(0, 0); $(`#nav [data-tab=${t}]`).scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
function draw() {
  waiting = false; saveUi();
  if (!V[ui.tab]) ui.tab = 'plot';
  document.body.classList.toggle('nomap', ui.tab === 'uav' || ui.tab === 'test');
  document.querySelectorAll('#nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === ui.tab));
  $('#main').innerHTML = V[ui.tab]();
  Object.entries(ui.draft).forEach(([k, v]) => { const el = document.getElementById(k); if (el && k.startsWith('l-')) el.value = v; });
  drawMap(); drawTest(); tick(); sync();
}
const sync = () => { $('#sync').textContent = Store.status; };
/* ข้อมูลใหม่จากเครื่องอื่น: ไม่วาดทับขณะผู้ใช้กำลังพิมพ์ */
const editing = () => uDraft || imp || (document.activeElement && document.activeElement.closest('#main') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
function onStore(kind) { sync(); if (kind !== 'data') return; if (editing()) waiting = true; else draw(); }
$('#main').addEventListener('focusout', () => setTimeout(() => { if (waiting && !editing()) draw(); }, 200));

/* ---------- คำสั่ง ---------- */
const setPts = (pts, asNew) => {
  if (!pts || pts.length < 3) return toast('อ่านพิกัดไม่ได้ ต้องมีอย่างน้อย 3 จุด');
  if (!pts.every(q => Math.abs(q[0]) <= 85 && Math.abs(q[1]) <= 180)) return toast('พิกัดต้องเรียงเป็นละติจูด, ลองจิจูด');
  if (pts.length > 500) return toast('ไฟล์นี้มีเกิน 500 จุด ให้ลดจำนวนจุดก่อน');
  let p = plot();
  if (asNew || !p) { p = { id: newId(), name: 'แปลงใหม่ ' + (plots().length + 1), crop: '', at: Date.now() }; hist = []; } else remember(p);
  p.pts = pts; if (p.home && K.dist(K.toXY(p.home, pts[0]), [0, 0]) > 5000) p.home = null; p.home ??= null;
  Store.put('plots', p); ui.plot = p.id; draw(); fit();
};
const parseLines = t => t.split('\n').map(s => s.match(/-?\d+(?:\.\d+)?/g)).filter(a => a && a.length > 1).map(a => [+a[0], +a[1]]);
const openRing = a => { const n = a.length; if (n > 3 && a[0][0] === a[n - 1][0] && a[0][1] === a[n - 1][1]) a.pop(); return a; };
function parseFile(s) {
  if (/^\s*\{/.test(s)) {
    const find = g => !g ? null : g.type === 'Polygon' ? g.coordinates[0] : g.type === 'MultiPolygon' ? g.coordinates[0][0] : g.type === 'LineString' ? g.coordinates : g.geometry ? find(g.geometry) : (g.features || g.geometries || []).map(find).find(Boolean) || null;
    const r = find(JSON.parse(s)); return r && openRing(r.map(q => [+q[1], +q[0]]));
  }
  const x = new DOMParser().parseFromString(s, 'text/xml'), pg = x.getElementsByTagName('Polygon')[0] || x.getElementsByTagName('LineString')[0];
  const c = pg && pg.getElementsByTagName('coordinates')[0];
  return c && openRing(c.textContent.trim().split(/\s+/).map(q => q.split(',').map(Number)).map(q => [q[1], q[0]]));
}
function arm(k, fn) { if (armed !== k) { armed = k; draw(); setTimeout(() => { if (armed === k) { armed = ''; const b = document.getElementById(k); if (b) draw(); } }, 4000); return; } armed = ''; fn(); }
function remove(col, x, sel) { Store.del(col, x.id); ui[sel] = null; hist = []; draw(); fit(); toast('ลบ ' + x.name + ' แล้ว', () => { Store.put(col, x); ui[sel] = x.id; }); }

function readUav() {
  const u = { ...(uDraft || uav()) }; u.name = $('#u-name').value.trim(); u.type = $('#u-type').value; u.note = $('#u-note').value.trim();
  UF.forEach(([k]) => { const el = document.getElementById('u-' + k); if (el) u[k] = el.value === '' ? null : +el.value; });
  return u;
}
function saveUav() {
  const u = readUav(), e = K.checkParams(u, u.type === 'spray');
  if (!u.name) e.name = 'ใส่ชื่อหรือรุ่น';
  uErr = e;
  if (Object.keys(e).length) { uDraft = u; draw(); toast('ยังไม่บันทึก มีค่าที่ต้องแก้ ' + Object.keys(e).length + ' ช่อง'); return; }
  if (u.type !== 'spray') { delete u.Q; delete u.Vt; }
  delete u.isNew; u.at = Date.now(); Store.put('uavs', u); ui.uav = u.id; uDraft = null; draw(); toast('บันทึกโปรไฟล์แล้ว');
}
function saveMission() {
  const r = calc(); if (r.error) return;
  const p = plot(), u = uav(), c = cost(), n = Math.max(0, ...missions().map(x => x.no || 0)) + 1, pr = params(u, c);
  if (u.type !== 'spray') { delete pr.Q; delete pr.Vt; }
  const m = { id: newId(), no: n, name: `#${n} ${p.name}`, at: Date.now(), status: 'planned', log: [], hist: [{ s: 'planned', t: Date.now() }],
    plot: { name: p.name, crop: p.crop || '', pts: p.pts, home: p.home || null }, uav: { name: u.name, type: u.type }, params: pr,
    result: { A: r.A, theta: r.theta, n: r.n, Lw: r.Lw, Lt: r.Lt, Lx: r.Lx, L: r.L, nt: r.nt, tfly: r.tfly, R: r.R, V: r.V, N: r.N, ttotal: r.ttotal, cost: r.cost, C: r.C, Cu: r.Cu,
      flights: r.flights.map(q => ({ sec: q.time, area: q.work / r.Lw * r.A, liters: q.liters })) } };
  Store.put('missions', m); ui.mission = m.id; go('track'); toast('บันทึกภารกิจแล้ว');
}
function move(m, to) {
  if (!K.canMove(m.status, to)) return toast('เปลี่ยนเป็นสถานะนี้จากสถานะปัจจุบันไม่ได้');
  m.status = to; (m.hist ||= []).push({ s: to, t: Date.now() });
  if (to === 'flying') m.started = Date.now(); else delete m.started;
  Store.put('missions', m); draw();
}
function land(stop) {
  const m = mission(), before = JSON.parse(JSON.stringify(m)), g = k => { const el = $('#l-' + k); return !el || el.value === '' ? null : +el.value; };
  const left = m.result.A - m.log.reduce((t, x) => t + x.area, 0), rai = g('rai'), min = g('min'), lit = g('lit'), di = g('dist');
  landErr = rai == null || !(rai >= 0) || (!stop && rai === 0) ? 'ใส่พื้นที่ที่ทำได้มากกว่า 0 ไร่' :
    rai * 1600 > left + 16 ? `ใส่ได้ไม่เกินพื้นที่ที่เหลือ ${f(left / 1600, 2)} ไร่` : [min, lit, di].some(x => x != null && !(x >= 0)) || min === 0 ? 'เวลา สาร และระยะต้องไม่ติดลบ' : '';
  if (landErr) return draw();
  /* ปัดเศษ: ต่างจากพื้นที่ที่เหลือไม่เกิน 0.01 ไร่ ถือว่าครบ */
  const area = Math.abs(rai * 1600 - left) <= 16 ? left : rai * 1600, now = Date.now();
  m.log.push({ start: m.started, end: now, area, sec: min != null ? min * 60 : (now - m.started) / 1000, liters: lit, dist: di });
  const done = K.progress(m.log, m.result.A) >= 99.999;
  ['l-rai', 'l-min', 'l-lit', 'l-dist'].forEach(k => delete ui.draft[k]);
  move(m, done ? 'completed' : stop ? 'rework' : 'reloading');
  toast(done ? 'ภารกิจเสร็จสิ้น' : 'บันทึกเที่ยวที่ ' + m.log.length + ' แล้ว', () => Store.put('missions', before));
}

/* ---------- ส่งออก ---------- */
let dl = null;
if (window.claude && window.claude.use) window.claude.use('downloads').then(x => { dl = x; }, () => {});
async function copy(t, msg) { try { await navigator.clipboard.writeText(t); toast(msg); } catch (e) { toast('คัดลอกไม่ได้ในเบราว์เซอร์นี้'); } }
/* ส่งไฟล์ออก: ในหน้า claude.ai ใช้ตัวช่วยดาวน์โหลด บนมือถือใช้เมนูแชร์ (iPhone ที่ติดตั้งแล้วดาวน์โหลดตรง ๆ ไม่ได้) */
async function sendFile(name, text, type) {
  if (dl) { try { await dl.save({ filename: name, data: text }); } catch (e) { toast('ยังไม่ได้ดาวน์โหลด'); } return true; }
  if (!HOSTED) return false;
  const file = new File([text], name, { type });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return true; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
async function csv(name, rows) {
  const t = '\ufeff' + rows.map(r => r.map(x => { let s = String(x ?? ''); if (/^[=+@-]/.test(s) && !Number.isFinite(+s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  if (await sendFile(name, t, 'text/csv')) return;
  copy(t, 'ดาวน์โหลดไม่ได้ในหน้านี้ จึงคัดลอกข้อมูล CSV ให้แทน');
}
const n2 = (x, d = 2) => x == null ? '' : (+x).toFixed(d);
function missionCsv() {
  return [['ภารกิจ', 'สถานะ', 'โดรน', 'พื้นที่ (ไร่)', 'ทิศทาง (องศา)', 'ระยะแผน (ม.)', 'ระยะจริง (ม.)', 'เวลาบินแผน (วินาที)', 'เวลาบินจริง (วินาที)', 'เที่ยวแผน', 'เที่ยวจริง', 'สารแผน (ลิตร)', 'สารจริง (ลิตร)', 'ต้นทุน (บาท)', 'ต้นทุนต่อไร่', 'คืบหน้า (%)'],
    ...missions().map(m => { const r = m.result, a = actual(m); return [m.name, K.STATUS[m.status][0], m.uav.name, n2(r.A / 1600), r.theta, n2(r.L, 1), n2(a.dist, 1), n2(r.tfly, 1), n2(a.sec, 1), r.N, a.N, n2(r.V, 1), n2(a.liters, 1), n2(r.C), n2(r.Cu), n2(K.progress(m.log, r.A), 1)]; })];
}
function reportText(m) {
  const r = m.result;
  return [`รายงานภารกิจ ${m.name}`, `แปลง: ${m.plot.name}${m.plot.crop ? ' (' + m.plot.crop + ')' : ''}`, `โดรน: ${m.uav.name}`, `สถานะ: ${K.STATUS[m.status][0]} (${f(K.progress(m.log, r.A))}%)`, '',
    ...compare(m).map(x => `${x[0]}: แผน ${f(x[1], x[4])}, จริง ${x[2] == null ? '–' : f(x[2], x[4])}${x[3] == null ? '' : `, คลาดเคลื่อน ${f(x[3], 1)}%`}`),
    `เวลารวมตามแผน: ${hm(r.ttotal)}`, `ต้นทุนตามแผน: ${f(r.C, 2)} บาท (${f(r.Cu, 2)} บาท/ไร่)`].join('\n');
}

const ACT = {
  pundo() { const h = hist.pop(); if (!h) return; const [id, pts, home] = JSON.parse(h), p = Store.get('plots', id); if (p) { p.pts = pts; p.home = home; Store.put('plots', p); } draw(); },
  phome() { mode = mode === 'home' ? 'add' : 'home'; drawMap(); if (innerWidth < 900) scrollTo({ top: 0 }); },
  pclear() { const p = plot(); remember(p); p.pts = []; Store.put('plots', p); draw(); toast('ล้างจุดแล้ว', ACT.pundo); },
  pnext() { go('plan'); },
  pnew() { const p = { id: newId(), name: 'แปลงใหม่ ' + (plots().length + 1), crop: '', pts: [], home: null, at: Date.now() }; Store.put('plots', p); ui.plot = p.id; hist = []; draw(); if (innerWidth < 900) scrollTo({ top: 0 }); },
  pdel() { arm('pdel', () => remove('plots', plot(), 'plot')); },
  pgps() { navigator.geolocation.getCurrentPosition(g => { const p = plot(); remember(p); p.pts.push([g.coords.latitude, g.coords.longitude]); Store.put('plots', p); draw(); fit(); toast('เพิ่มจุดแล้ว คลาดเคลื่อนราว ' + f(g.coords.accuracy) + ' ม.'); }, () => toast('อ่านตำแหน่งไม่ได้ ให้อนุญาตการใช้ตำแหน่งก่อน'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); },
  bcoords() { setPts(openRing(parseLines($('#coords').value))); },
  brect() { const w = +$('#rw').value, h = +$('#rh').value; if (!(w > 0 && h > 0 && w <= 10000 && h <= 10000)) return toast('ใส่ความกว้างและยาวมากกว่า 0'); const c = map ? map.getCenter() : { lat: 19.91, lng: 99.83 }; setPts([[0, 0], [w, 0], [w, h], [0, h]].map(q => K.toLL(q, [c.lat, c.lng])), true); },
  usave: saveUav, ucancel() { uDraft = null; uErr = {}; draw(); },
  unew() { uDraft = { id: newId(), name: '', type: 'spray', isNew: true }; uErr = {}; draw(); $('#u-name').focus(); },
  udel() { arm('udel', () => remove('uavs', uav(), 'uav')); },
  mnew: saveMission, mdel() { arm('mdel', () => remove('missions', mission(), 'mission')); },
  lland() { land(false); }, lstop() { land(true); },
  rcopy() { copy(reportText(mission()), 'คัดลอกรายงานแล้ว'); }, rcsv() { csv('missions.csv', missionCsv()); },
  isave: saveImport, icancel() { imp = null; impErr = ''; draw(); fit(); },
  async bksave() { const t = JSON.stringify(Store.dump()); if (!await sendFile('uavfarm-backup-' + new Date().toLocaleDateString('sv') + '.json', t, 'application/json')) copy(t, 'ดาวน์โหลดไม่ได้ในหน้านี้ จึงคัดลอกข้อมูลสำรองให้แทน'); },
  tstart() { const who = $('#t-who').value.trim(); if (!who) { toast('ใส่รหัสผู้ทดสอบก่อน'); return $('#t-who').focus(); }
    ui.test = { who, app: $('#t-app').value, task: $('#t-task').value, start: Date.now(), taps: 0 }; const t = ui.test;
    if (t.app === 'this') go({ T1: 'plot', T2: 'plan', T3: 'plan', T4: 'track' }[t.task]); else draw(); },
  tcsv() { csv('user-test.csv', [['ผู้ทดสอบ', 'แอป', 'งาน', 'สำเร็จ', 'เวลา (วินาที)', 'แตะ (ครั้ง)', 'วันที่'], ...Store.all('tests').sort((a, b) => a.at - b.at).map(x => [x.who, x.app === 'this' ? 'ระบบนี้' : 'แอปเทียบ', x.task, x.ok ? 1 : 0, x.sec, x.taps, when(x.at)])]); },
};
$('#main').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go) return go(b.dataset.go);
  if (b.dataset.to) return move(mission(), b.dataset.to);
  if (b.dataset.tdel) { const x = Store.get('tests', b.dataset.tdel); Store.del('tests', x.id); draw(); return toast('ลบผลทดสอบแล้ว', () => Store.put('tests', x)); }
  if (ACT[b.id]) ACT[b.id]();
};
$('#main').addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.k; if (k) { ui.open[k] = e.target.open; saveUi(); } }, true);
$('#main').oninput = e => { const t = e.target;
  const q = imp && /^i-(rai|min|lit)-(\d+)$/.exec(t.id); if (q) { imp[q[2]][q[1]] = t.value; $('#i-sum').textContent = f(imp.reduce((a, x) => a + (+x.rai || 0), 0), 2); } if (/^(l|t)-/.test(t.id)) { ui.draft[t.id] = t.value; saveUi(); } if (uDraft && t.id.startsWith('u-')) uDraft = readUav(); };
$('#main').onchange = e => {
  const t = e.target, sel = { psel: 'plot', usel: 'uav', msel: 'mission' }[t.id];
  if (sel) { ui[sel] = t.value; imp = null; impErr = ''; hist = []; uDraft = null; uErr = {}; draw(); fit(); }
  else if (t.id === 'pname' || t.id === 'pcrop') { const p = plot(); p[t.id === 'pname' ? 'name' : 'crop'] = t.value.trim() || (t.id === 'pname' ? 'ไม่มีชื่อ' : ''); Store.put('plots', p); const o = $('#psel').selectedOptions[0]; if (o) o.textContent = p.name; }
  else if (t.id === 'u-type') { uDraft = readUav(); draw(); }
  else if (t.id.startsWith('c-')) {
    const k = t.id.slice(2), v = +t.value, bad = t.value === '' || !(v >= 0);
    t.setAttribute('aria-invalid', bad); $('#cerr').textContent = bad ? K.LABEL[k] + 'ต้องเป็นตัวเลขไม่ติดลบ ใช้ค่าเดิมอยู่' : '';
    if (!bad) { Store.put('cfg', { ...cost(), [k]: v }); $('#res').innerHTML = planRes(); }
  }
  else if (t.id === 'bkfile' && t.files[0]) t.files[0].text().then(s => { const n = Store.load(JSON.parse(s)); if (n >= 0) { draw(); fit(); } toast(n >= 0 ? `นำเข้า ${n} รายการแล้ว` : n === -2 ? 'พื้นที่เก็บข้อมูลในเครื่องเต็ม' : 'ไฟล์สำรองไม่ถูกต้อง ยังไม่ได้เปลี่ยนข้อมูล'); }).catch(() => toast('ไฟล์สำรองไม่ถูกต้อง ยังไม่ได้เปลี่ยนข้อมูล'));
  else if (t.id === 'logfile' && t.files.length) readLogs([...t.files]).catch(() => { impErr = FERR.unknown; draw(); });
  else if (t.id === 'pfile' && t.files[0]) t.files[0].text().then(s => setPts(parseFile(s), true)).catch(() => toast('อ่านไฟล์นี้ไม่ได้'));
};

Store.init(BUILTIN, onStore);
draw(); fit();
}
