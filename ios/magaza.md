# TestFlight ve App Store Connect'e yazılacaklar

| Alan | Yazılacak |
|---|---|
| Ad | Aji Radar |
| Alt başlık | İstanbul kıyı istavrit rehberi |
| Paket kimliği (Bundle ID) | com.yalcinzenger.ajiradar |
| SKU | aji-radar |
| Ana dil | Türkçe |
| Kategori | Spor (ikinci: Hava Durumu) |
| Gizlilik adresi | https://yalcinzenger.github.io/Aji-Radar/gizlilik.html |
| Giriş gerekli mi | Hayır |
| Şifreleme | Yalnız standart HTTPS (uygulamada işaretli) |

## Beta açıklaması

Aji Radar, İstanbul kıyısında ajing yapanlar için istavrit rehberi. 32 mera için rüzgar, akıntı, dalga ve deniz sıcaklığından saat saat AJİ skoru çıkarır. Alarm sekmesinde meranı ve skor seviyeni seç; skor oraya çıkınca, istersen birkaç saat önceden, telefonun kalama sesiyle haber verir.

## Ne denensin

1. Alarm sekmesinde bir mera ve seviye seç, "Alarmı kur"a bas, bildirime izin ver.
2. "Alarm kuruldu" bildirimi kalama sesiyle gelmeli.
3. Uygulamayı kapat; skor seviyeye çıkınca bildirim gelmeli, dokununca o mera açılmalı.

## Apple'ın inceleme ekibine not (İngilizce)

Aji Radar is a shore-fishing forecast for horse mackerel at 32 spots in Istanbul. No login is needed. The app computes an hourly score per spot from wind, current, wave and sea temperature data (Open-Meteo, Copernicus Marine). Native parts: push notifications with a custom fishing-reel sound for user-set score alarms, opening the alarmed spot from the notification, and an offline copy of the app. To test: open the last tab "Alarm", choose a level, tap "Alarmı kur" and allow notifications; a confirmation notification arrives within seconds. Location is optional and stays on the device.

## Uygulama gizliliği soruları

- Veri topluyor musunuz: Evet. Tür: Cihaz kimliği (bildirim adresi). Amaç: Uygulama işlevi. Kimliğe bağlı değil. İzleme yok.
- Konum: Toplanmıyor, yalnız telefonda kullanılıyor.
