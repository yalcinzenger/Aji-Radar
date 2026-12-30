// Aji Radar bildirim sunucusu (Cloudflare Worker, ücretsiz plan).
// Telefonun bildirim adresini ve seçilen alarmları saklar, yarım saatte bir skor.json'a bakar, seviye tutunca bildirim yollar.
// İsim, e-posta, konum tutulmaz. Alarmlar silinince kayıt da silinir.
import { SITE, IZINLI, APNS, apnsVar, enc, b64, unb, anahtar, yolla, tur } from './mantik.js';

const temiz = a => a && /^[a-z]{3,20}$/.test(a.id) && Number.isInteger(a.lv) && a.lv >= 40 && a.lv <= 90 && Number.isInteger(a.z) && a.z >= 0 && a.z <= 6 ? { id: a.id, lv: a.lv, z: a.z } : null;

export default {
  async fetch(q, env, ctx) {
    const h = { 'Access-Control-Allow-Origin': env.SITE || SITE, 'Access-Control-Allow-Headers': 'content-type', Vary: 'Origin' };
    const de = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...h, 'content-type': 'application/json' } });
    if (q.method === 'OPTIONS') return new Response(null, { headers: h });
    const yol = new URL(q.url).pathname;
    if (q.method === 'GET' && yol === '/anahtar') return de({ acik: (await anahtar(env)).acik });
    if (q.method === 'GET' && yol === '/') return new Response('Aji Radar bildirim sunucusu çalışıyor.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
    if (q.method !== 'POST' || yol !== '/kayit') return de({ hata: 'yok' }, 404);
    const t = await q.text(); let v;
    if (t.length > 4000) return de({ hata: 'uzun' }, 413);
    try { v = JSON.parse(t); const u = new URL(v.sub.endpoint); if (u.hostname === 'api.push.apple.com') { if (!APNS.test(v.sub.endpoint)) throw 0; } else if (u.protocol !== 'https:' || !IZINLI.some(x => x.test(u.hostname)) || unb(v.sub.keys.p256dh).length !== 65 || unb(v.sub.keys.auth).length !== 16) throw 0; } catch (e) { return de({ hata: 'adres' }, 400); }
    const elma = APNS.test(v.sub.endpoint);
    if (elma && !apnsVar(env)) return de({ hata: 'apple anahtarı yok' }, 503);
    const ad = 'k:' + b64(await crypto.subtle.digest('SHA-256', enc.encode(v.sub.endpoint)));
    const yeni = (Array.isArray(v.alarmlar) ? v.alarmlar : []).slice(0, 32).map(temiz).filter(Boolean);
    if (!yeni.length) { await env.KAYIT.delete(ad); return de({ alarm: 0 }); }
    const eski = await env.KAYIT.get(ad, 'json');
    // Değişmeyen alarm yeniden çalmasın
    for (const a of yeni) { const e = eski && eski.alarmlar.find(x => x.id === a.id && x.lv === a.lv && x.z === a.z); a.caldi = e ? e.caldi || 0 : 0; }
    const sub = elma ? { endpoint: v.sub.endpoint } : { endpoint: v.sub.endpoint, keys: { p256dh: v.sub.keys.p256dh, auth: v.sub.keys.auth } };
    await env.KAYIT.put(ad, JSON.stringify({ sub, alarmlar: yeni }));
    if (v.selam) ctx.waitUntil(yolla(env, sub, { baslik: 'Alarm kuruldu', metin: 'Uygulama kapalıyken de böyle haber vereceğim.', etiket: 'aji-selam' }).catch(() => {}));
    return de({ alarm: yeni.length });
  },
  async scheduled(o, env, ctx) { ctx.waitUntil(tur(env).then(r => console.log(JSON.stringify(r)))); }
};
