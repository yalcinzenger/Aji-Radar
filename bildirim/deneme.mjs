// node bildirim/deneme.mjs : şifreleme, alarm kuralı ve kayıt denemesi (dış bağımlılık: http_ece, yalnız denemede)
import assert from 'node:assert'; import crypto2 from 'node:crypto'; import { createRequire } from 'node:module';
import { sifrele, bak, tur } from './mantik.js'; import worker from './worker.js';
const ece = createRequire(process.env.ECE || import.meta.url)('http_ece');
const ua = crypto2.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto2.randomBytes(16), P = ua.getPublicKey('base64url');
const coz = b => ece.decrypt(Buffer.from(b), { version: 'aes128gcm', privateKey: ua, dh: P, authSecret: auth }).toString();
assert.equal(coz(await sifrele('Kuleli: skor 72 ışığı', P, auth.toString('base64url'))), 'Kuleli: skor 72 ışığı');
// kural
const S = Date.UTC(2026, 11, 7, 17), H = 36e5, skor = { saat0: S, ad: { kuleli: 'Kuleli' }, mera: { kuleli: [60, 60, 60, 72, 78, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 71, 50, 50, 50, 50, 50] } };
const A = z => [{ id: 'kuleli', lv: 70, z, caldi: 0 }];
assert.equal(bak(skor, A(0), S).out.length, 0); assert.equal(bak(skor, A(2), S).out.length, 0);
let a = A(3); let r = bak(skor, a, S + 60e3); assert.deepEqual(r.out[0], { baslik: 'Kuleli: skor 72', metin: 'Bugün 23:00 başlıyor. En yüksek 78, yarın 00:00.', etiket: 'aji-kuleli' });
assert.equal(bak(skor, a, S + H).out.length, 0, 'aynı aralıkta ikinci kez çalmaz'); assert.equal(bak(skor, a, S + 6 * H).degisti, true); assert.equal(bak(skor, a, S + 15 * H).out.length, 1, 'sonraki aralıkta yine çalar');
assert.match(bak(skor, A(0), S + 3 * H).out[0].metin, /^Şu an 70 ve üstü/); assert.equal(bak(skor, A(6), S + 40 * H).out.length, 0, 'eski skor kullanılmaz');
// kayıt ve tur, sahte depo ve sahte bildirim servisi
const d = new Map(), env = { KAYIT: { get: async (k, t) => d.has(k) ? (t === 'json' ? JSON.parse(d.get(k)) : d.get(k)) : null, put: async (k, v) => void d.set(k, v), delete: async k => void d.delete(k), list: async ({ prefix }) => ({ keys: [...d.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) } };
const gelen = []; let durum = 201, bekleyen = [];
globalThis.fetch = async (u, o) => { if (String(u).includes('skor.json')) return Response.json(skor); gelen.push({ u, h: o.headers, m: JSON.parse(coz(o.body)) }); return new Response(null, { status: durum }); };
const ctx = { waitUntil: p => bekleyen.push(p) }, sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: P, auth: auth.toString('base64url') } };
const at = v => worker.fetch(new Request('https://x/kayit', { method: 'POST', body: JSON.stringify(v) }), env, ctx);
assert.equal((await at({ sub: { ...sub, endpoint: 'https://kotu.example/x' }, alarmlar: A(3) })).status, 400);
assert.equal((await (await at({ sub, alarmlar: [...A(3), { id: '<b>', lv: 70, z: 1 }], selam: true })).json()).alarm, 1); await Promise.all(bekleyen);
assert.equal(gelen[0].m.baslik, 'Alarm kuruldu');
const { acik } = await (await worker.fetch(new Request('https://x/anahtar'), env, ctx)).json();
const [, jwt, k] = gelen[0].h.Authorization.match(/t=([^,]+), k=(.+)/); assert.equal(k, acik);
const [b, g, i] = jwt.split('.'); const pub = await crypto.subtle.importKey('raw', Buffer.from(acik, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(i, 'base64url'), Buffer.from(b + '.' + g))); assert.equal(JSON.parse(Buffer.from(g, 'base64url')).aud, 'https://fcm.googleapis.com');
assert.deepEqual(await tur(env, S), { n: 1, yollanan: 1 }); assert.deepEqual(await tur(env, S + H), { n: 1, yollanan: 0 }); assert.equal(gelen[1].m.baslik, 'Kuleli: skor 72');
await at({ sub, alarmlar: A(3) }); assert.equal((await tur(env, S + H)).yollanan, 0, 'aynı ayar yeniden kaydedilince çalmaz');
durum = 410; await at({ sub, alarmlar: A(4) }); await tur(env, S + H); assert.equal([...d.keys()].filter(k => k[0] === 'k' && k[1] === ':').length, 0, 'silinen telefon kayıttan düşer');
durum = 201; await at({ sub, alarmlar: A(4) }); await at({ sub, alarmlar: [] }); assert.equal([...d.keys()].join(), 'anahtar');
// iPhone uygulaması: Apple yolu
const ak = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), elma = { endpoint: 'https://api.push.apple.com/3/device/' + 'ab'.repeat(32) };
assert.equal((await at({ sub: elma, alarmlar: A(3) })).status, 503, 'anahtar yokken kayıt almaz');
env.APNS_KEY = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', ak.privateKey)).toString('base64').replace(/(.{64})/g, '$1\n') + '\n-----END PRIVATE KEY-----\n'; env.APNS_KEY_ID = 'KEY1234567'; env.APNS_TEAM_ID = 'TEAM123456';
assert.equal((await at({ sub: { endpoint: 'https://api.push.apple.com/3/device/../x' }, alarmlar: A(3) })).status, 400);
let ist = [], cevap = () => new Response(null, { status: 200 });
globalThis.fetch = async (u, o) => { if (String(u).includes('skor.json')) return Response.json(skor); ist.push({ u, h: o.headers, m: JSON.parse(o.body) }); return cevap(); };
bekleyen = []; assert.equal((await at({ sub: elma, alarmlar: A(3), selam: true })).status, 200); await Promise.all(bekleyen);
assert.equal(ist[0].u, elma.endpoint); assert.equal(ist[0].m.aps.sound, 'kalama.wav'); assert.equal(ist[0].h['apns-topic'], 'com.yalcinzenger.ajiradar');
const [jb, jg, ji] = ist[0].h.authorization.slice(7).split('.'); assert(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, ak.publicKey, Buffer.from(ji, 'base64url'), Buffer.from(jb + '.' + jg)));
assert.equal(JSON.parse(Buffer.from(jb, 'base64url')).kid, 'KEY1234567'); assert.equal(JSON.parse(Buffer.from(jg, 'base64url')).iss, 'TEAM123456');
await tur(env, S + H); assert.equal(ist[1].m.mera, 'kuleli'); assert.equal(ist[1].m.aps.alert.title, 'Kuleli: skor 72'); assert.equal(ist[1].h.authorization, ist[0].h.authorization, 'imza yeniden kullanılır');
cevap = () => Response.json({ reason: 'BadDeviceToken' }, { status: 400 }); await at({ sub: elma, alarmlar: A(4) }); await tur(env, S + H); assert.equal([...d.keys()].filter(k => k.startsWith('k:')).length, 0, 'geçersiz iPhone adresi silinir');
console.log('bildirim denemeleri tamam');
