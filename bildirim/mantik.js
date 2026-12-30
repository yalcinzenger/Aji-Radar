// Bildirim sunucusunun hesapları: şifreleme, alarm kuralı, tur. worker.js kullanır.
const SKOR = 'https://raw.githubusercontent.com/yalcinzenger/Aji-Radar/veri/skor.json';
export const SITE = 'https://yalcinzenger.github.io', KONU = SITE + '/Aji-Radar/';
export const IZINLI = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
const SAAT = 36e5, TUR = 40; // ücretsiz planda bir turda en çok 50 dış istek var

export const enc = new TextEncoder();
export const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const birlestir = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

/* Sunucunun imza anahtarı ilk istekte üretilir ve yalnız Cloudflare'de durur */
export async function anahtar(env) {
  let k = await env.KAYIT.get('anahtar', 'json');
  if (!k) {
    const c = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    k = { acik: b64(await crypto.subtle.exportKey('raw', c.publicKey)), gizli: await crypto.subtle.exportKey('jwk', c.privateKey) };
    await env.KAYIT.put('anahtar', JSON.stringify(k));
  }
  return k;
}
async function imza(env, adres) {
  const k = await anahtar(env), g = await crypto.subtle.importKey('jwk', k.gizli, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const j = o => b64(enc.encode(JSON.stringify(o)));
  const m = j({ typ: 'JWT', alg: 'ES256' }) + '.' + j({ aud: new URL(adres).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: KONU });
  return 'vapid t=' + m + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, g, enc.encode(m))) + ', k=' + k.acik;
}
/* Bildirim metnini yalnız o telefonun açabileceği şekilde şifreler (RFC 8291, aes128gcm) */
export async function sifrele(metin, p256dh, auth) {
  const ua = unb(p256dh), c = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', c.publicKey)), tuz = crypto.getRandomValues(new Uint8Array(16));
  const pk = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ortak = await crypto.subtle.deriveBits({ name: 'ECDH', public: pk }, c.privateKey, 256);
  const hkdf = async (ikm, salt, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const ikm = await hkdf(ortak, unb(auth), birlestir(enc.encode('WebPush: info\0'), ua, as), 32);
  const cek = await hkdf(ikm, tuz, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(ikm, tuz, enc.encode('Content-Encoding: nonce\0'), 12);
  const g = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), birlestir(enc.encode(metin), new Uint8Array([2]))));
  return birlestir(tuz, new Uint8Array([0, 0, 16, 0, as.length]), as, g);
}
export async function yolla(env, sub, ileti) {
  if (APNS.test(sub.endpoint)) return apnsYolla(env, sub.endpoint, ileti);
  const r = await fetch(sub.endpoint, { method: 'POST', body: await sifrele(JSON.stringify(ileti), sub.keys.p256dh, sub.keys.auth),
    headers: { Authorization: await imza(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '7200', Urgency: 'high' } });
  return r.status;
}

/* iPhone uygulaması (ios/): bildirim Apple'ın kendi yolundan gider, telefondaki kalama.wav çalar.
   Cloudflare'de üç gizli değer ister: APNS_KEY (.p8 dosyasının içi), APNS_KEY_ID, APNS_TEAM_ID */
export const APNS = /^https:\/\/api\.push\.apple\.com\/3\/device\/[0-9a-f]{64,200}$/;
export const apnsVar = env => !!(env.APNS_KEY && env.APNS_KEY_ID && env.APNS_TEAM_ID);
async function apnsImza(env) {
  // Apple aynı imzanın 20 dakikadan sık yenilenmesini istemez, bir saatten eskisini de kabul etmez
  const s = Math.floor(Date.now() / 1000), e = await env.KAYIT.get('apns-imza', 'json');
  if (e && e.kid === env.APNS_KEY_ID && s - e.iat < 2700) return e.imza;
  const ham = Uint8Array.from(atob(env.APNS_KEY.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const g = await crypto.subtle.importKey('pkcs8', ham, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']), j = o => b64(enc.encode(JSON.stringify(o)));
  const m = j({ alg: 'ES256', kid: env.APNS_KEY_ID }) + '.' + j({ iss: env.APNS_TEAM_ID, iat: s });
  const imza = m + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, g, enc.encode(m)));
  await env.KAYIT.put('apns-imza', JSON.stringify({ kid: env.APNS_KEY_ID, iat: s, imza }));
  return imza;
}
async function apnsYolla(env, adres, ileti) {
  const mera = (/^aji-([a-z]+)$/.exec(ileti.etiket) || [])[1];
  const r = await fetch(adres, { method: 'POST', body: JSON.stringify({ aps: { alert: { title: ileti.baslik, body: ileti.metin }, sound: 'kalama.wav' }, mera }),
    headers: { authorization: 'bearer ' + await apnsImza(env), 'content-type': 'application/json', 'apns-topic': env.APNS_KONU || 'com.yalcinzenger.ajiradar', 'apns-push-type': 'alert', 'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 7200), 'apns-collapse-id': ileti.etiket } });
  if (r.status === 200) return 200;
  const n = await r.json().catch(() => ({}));
  console.log('apns', r.status, n.reason);
  return n.reason === 'BadDeviceToken' ? 410 : r.status; // geçersiz adres kayıttan silinir
}

/* Uygulamadaki alarmBak ile aynı kural: aralık başına bir haber, seviye altına inince ya da 12 saat geçince yeniden kurulur */
export function bak(skor, alarmlar, simdi) {
  const i0 = Math.floor((simdi - skor.saat0) / SAAT), out = [];
  let degisti = false;
  const gun = t => new Date(t + 3 * SAAT).getUTCDate(), saat = i => (gun(skor.saat0 + i * SAAT) !== gun(simdi) ? 'yarın ' : 'bugün ') + String(new Date(skor.saat0 + (i + 3) * SAAT).getUTCHours()).padStart(2, '0') + ':00';
  for (const a of alarmlar) {
    const p = skor.mera[a.id];
    if (!p || i0 < 0 || i0 >= p.length) continue;
    let ilk = -1, top = i0;
    for (let i = i0; i < p.length; i++) { if (ilk < 0 && p[i] >= a.lv) ilk = i; if (p[i] > p[top]) top = i; }
    if (ilk < 0 || ilk - i0 > a.z) { if (a.caldi) { a.caldi = 0; degisti = true; } continue; }
    if (a.caldi && simdi - a.caldi < 12 * SAAT) continue;
    a.caldi = simdi; degisti = true;
    const s = saat(ilk);
    out.push({ baslik: skor.ad[a.id] + ': skor ' + p[ilk], metin: (ilk > i0 ? s[0].toUpperCase() + s.slice(1) + ' başlıyor' : 'Şu an ' + a.lv + ' ve üstü') + '. En yüksek ' + p[top] + ', ' + saat(top) + '.', etiket: 'aji-' + a.id });
  }
  return { out, degisti };
}

export async function tur(env, simdi = Date.now()) {
  const r = await fetch(SKOR, { cf: { cacheTtl: 300 } });
  if (!r.ok) return { hata: 'skor ' + r.status };
  const skor = await r.json();
  let imlec, n = 0, yollanan = 0;
  do {
    const l = await env.KAYIT.list({ prefix: 'k:', cursor: imlec });
    for (const { name } of l.keys) {
      if (yollanan >= TUR) return { n, yollanan, kalan: true };
      const k = await env.KAYIT.get(name, 'json'); n++;
      if (!k) continue;
      const { out, degisti } = bak(skor, k.alarmlar, simdi);
      let sil = false;
      for (const i of out) { const d = await yolla(env, k.sub, i).catch(() => 0); yollanan++; if (d === 404 || d === 410) { sil = true; break; } }
      if (sil) await env.KAYIT.delete(name); else if (degisti) await env.KAYIT.put(name, JSON.stringify(k));
    }
    imlec = l.list_complete ? null : l.cursor;
  } while (imlec);
  return { n, yollanan };
}

