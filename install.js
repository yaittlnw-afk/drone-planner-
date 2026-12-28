/* ติดตั้งลงหน้าจอโฮม และใช้งานได้เมื่อไม่มีอินเทอร์เน็ต ทำงานเฉพาะเมื่อวางบนเว็บโฮสต์ ไม่ทำงานในหน้า claude.ai */
{
  const box = document.querySelector('#install'), ua = navigator.userAgent;
  const hosted = !(window.claude && window.claude.use) && window === window.top;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const inApp = /\bLine\/|FBAN|FBAV|Instagram/i.test(ua);
  let ask = null, hidden = false;
  try { hidden = localStorage.getItem('uavfarm-noinstall') === '1'; } catch (e) {}
  const show = (text, btn) => {
    if (hidden || standalone) return;
    box.innerHTML = '<span></span>' + (btn ? '<button data-a="go">ติดตั้ง</button>' : '') + '<button data-a="x">ปิด</button>';
    box.querySelector('span').textContent = text; box.hidden = false;
  };
  if (hosted) {
    addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; show('ติดตั้งแอปไว้ในเครื่อง เปิดได้แม้ไม่มีอินเทอร์เน็ต', true); });
    addEventListener('appinstalled', () => { box.hidden = true; });
    box.onclick = async e => {
      const a = e.target.dataset.a;
      if (a === 'x') { box.hidden = true; try { localStorage.setItem('uavfarm-noinstall', '1'); } catch (_) {} }
      if (a === 'go' && ask) { ask.prompt(); await ask.userChoice; ask = null; box.hidden = true; }
      if (a === 'reload') location.reload();
    };
    if (inApp) show(ios ? 'เปิดลิงก์นี้ใน Safari ก่อน จึงจะติดตั้งแอปได้' : 'เปิดลิงก์นี้ใน Chrome ก่อน จึงจะติดตั้งแอปได้');
    else if (ios) show('ติดตั้งก่อนเริ่มกรอกข้อมูล: กดปุ่มแชร์ของ Safari แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"');
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && isSecureContext) {
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js').catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!had) return;
        box.innerHTML = '<span>มีแอปรุ่นใหม่แล้ว</span><button data-a="reload">เปิดรุ่นใหม่</button>'; box.hidden = false;
      });
    }
  }
}
