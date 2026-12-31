// index.html içindeki puanlamayı ekransız çalıştırır ve 32 meranın 24 saatlik AJİ skorunu skor.json'a yazar.
// Puan kuralı burada yok; tek kaynak index.html. Kullanım: node scripts/skor.js [index.html] [skor.json]
const fs = require('fs'), path = require('path'), vm = require('vm');
const HTML = process.argv[2] || path.join(__dirname, '..', 'index.html'), CIKTI = process.argv[3] || 'skor.json';
const KOK = path.dirname(path.resolve(HTML));
const html = fs.readFileSync(HTML, 'utf8');
const kod = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

// Her şeye "olur" diyen sahte ekran
function sahte() {
  const f = function() { return p; };
  const p = new Proxy(f, {
    get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? () => [][Symbol.iterator]() : k === 'length' ? 0 : k === 'then' ? undefined : k === 'forEach' ? () => {} : p,
    set: () => true, has: () => true, apply: () => p, construct: () => p
  });
  return p;
}
const depo = new Map(), istek = new Map(), ret = {};
// Veri servisinin geri çevirdiği istekler sayılır, iş durursa nedeni günlükte görünür
const say = k => { ret[k] = (ret[k] || 0) + 1; };
const cek = u => fetch(u).then(r => { if (!r.ok) say(new URL(u).host + ' ' + r.status); return r; }, e => { say(new URL(u).host + ' ' + ((e.cause && e.cause.code) || e.message)); throw e; });
const cevre = {
  document: sahte(), navigator: sahte(), location: { href: 'https://x/', protocol: 'https:', search: '', hash: '' },
  localStorage: { getItem: k => depo.has(k) ? depo.get(k) : null, setItem: (k, v) => depo.set(k, v) },
  matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }), addEventListener() {}, scrollTo() {},
  requestAnimationFrame() {}, setInterval() {}, setTimeout, clearTimeout, clearInterval() {}, console, AbortController, AbortSignal, URL, URLSearchParams, Intl,
  // Aynı adres (deniz verisi) bir kez istenir
  fetch: (u, o) => /^https?:/.test(String(u)) ? (istek.has(u) ? istek.get(u) : istek.set(u, cek(u)).get(u)).then(r => r.clone()) : Promise.resolve().then(() => new Response(fs.readFileSync(path.join(KOK, String(u).replace(/^\.\//, '').split('?')[0]))))
};
cevre.window = cevre; cevre.self = cevre; cevre.globalThis = cevre;
vm.createContext(cevre);
const calis = s => vm.runInContext(s, cevre);
const bekle = ms => new Promise(r => setTimeout(r, ms));

// Yalnız deneme için: SIMDI ile saat sabitlenir
const SIMDI = +process.env.SIMDI || 0, simdi = () => SIMDI || Date.now();
if (SIMDI) calis(`(function(D, t) { Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }; })(Date, ${SIMDI})`);

(async () => {
  calis(kod);
  calis('renderAll = function() {}');
  for (let i = 0; i < 40 && calis('busy'); i++) await bekle(500);
  const sp = calis('SPOTS.map(function(s) { return s.id; })');
  // Uygulamada seçili mera kendi noktasının havasını kullanır; aynısı burada, açık veri servisini yormadan dörder dörder
  for (let i = 0; i < sp.length; i += 4) { sp.slice(i, i + 4).forEach(id => calis(`fetchSpotQuiet(SPOTS.filter(function(s) { return s.id === '${id}'; })[0])`)); await bekle(1200); }
  await bekle(3000);
  const r = calis(`(function() {
    var o = { saat0: null, mera: {}, ad: {}, kendi: 0, akinti: !!cmemsLoaded };
    SPOTS.forEach(function(s) {
      var tl = getTl(s); if (tl.base) return;
      if (spotLiveOverride[s.id]) o.kendi++;
      var h = tl.hours24[0], p = []; for (var i = 0; i < 24; i++) p.push(scoreSpotHour(tl, i, s).total);
      o.saat0 = Date.UTC(h.y, h.m - 1, h.d, h.hr) - 108e5; o.mera[s.id] = p; o.ad[s.id] = shortName(s);
    });
    return o; })()`);
  const n = Object.keys(r.mera).length;
  if (!Number.isFinite(r.saat0) || n < 32) {
    const kez = +process.env.KEZ || 1, sn = (process.env.ARA || '60,180').split(',')[kez - 1];
    console.error(kez + '. deneme: hava verisi eksik, mera:', n, 'geri çevrilen:', JSON.stringify(ret));
    if (!sn) { console.error('Eski skor.json kalır.'); process.exit(1); }
    console.error(sn + ' saniye sonra yeniden denenecek.'); await bekle(sn * 1000);
    process.exit(require('child_process').spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, KEZ: kez + 1 } }).status === 0 ? 0 : 1);
  }
  if (Math.abs(r.saat0 - simdi()) > 72e5) { console.error('Saat uyuşmuyor', new Date(r.saat0).toISOString()); process.exit(1); }
  r.uretim = simdi();
  fs.writeFileSync(CIKTI, JSON.stringify(r));
  console.log(n + ' mera,', r.kendi, 'kendi havasıyla, ilk saat', new Date(r.saat0).toISOString(), 'en yüksek', Math.max(...Object.values(r.mera).flat()));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
