# Aji Radar iPhone uygulaması

Kabuk, yayındaki siteyi açar. Site güncellenince uygulama da güncellenir, yeni sürüm yüklemek gerekmez. İnternet yoksa içindeki `index.html` kopyası açılır.

- `AjiRadar/kopru.js`: sitedeki web bildirimi kodunu iPhone bildirimine bağlar. Site kodu değişmez.
- `AjiRadar/kalama.wav`: bildirim sesi, `kalama.mp3` ile aynı kayıt (Apple mp3 kabul etmez, en çok 30 saniye).
- Sunucu tarafı: `bildirim/mantik.js` içindeki `apnsYolla`.
- Derleme: `.github/workflows/iphone.yml`. Her değişiklikte simülatörde dener; elle "TestFlight'a yükle" seçilince Apple'a gönderir. TestFlight sürümleri 90 gün sonra biter.

## Gizli değerler

GitHub (Settings > Secrets and variables > Actions), TestFlight'a yüklemek için: `ASC_KEY` (App Store Connect API anahtarı, .p8 içi, Admin yetkili), `ASC_KEY_ID`, `ASC_ISSUER_ID`, `APPLE_TEAM_ID`.

Cloudflare (Worker aji-radar > Settings > Variables and Secrets), bildirim için: `APNS_KEY` (APNs anahtarı, .p8 içi), `APNS_KEY_ID`, `APNS_TEAM_ID`.

Paket kimliği `com.yalcinzenger.ajiradar`, Apple Developer sayfasında Push Notifications açık olarak kaydedilmeli.
