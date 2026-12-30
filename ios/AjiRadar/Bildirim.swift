import UIKit
import UserNotifications

/// Apple'ın bu telefona verdiği bildirim adresini alır, gelen bildirimi karşılar.
final class Temsilci: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }
    func application(_ app: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken d: Data) {
        Bildirim.ortak.bitir(d.map { String(format: "%02x", $0) }.joined())
    }
    func application(_ app: UIApplication, didFailToRegisterForRemoteNotificationsWithError e: Error) {
        Bildirim.ortak.bitir(nil)
    }
    // Uygulama açıkken kalama sesini sayfa kendisi çalar; ses iki kez çıkmasın
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler bitti: @escaping (UNNotificationPresentationOptions) -> Void) {
        bitti([.banner, .list])
    }
    // Bildirime dokununca o mera açılır
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse,
                                withCompletionHandler bitti: @escaping () -> Void) {
        if let mera = r.notification.request.content.userInfo["mera"] as? String { SayfaDenetcisi.ortak.meraAc(mera) }
        bitti()
    }
}

@MainActor
final class Bildirim {
    static let ortak = Bildirim()
    private var bekleyen: [(String?) -> Void] = []

    /// Web'deki Notification.permission karşılığı
    func izin() async -> String {
        switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
        case .notDetermined: return "default"
        case .denied: return "denied"
        default: return "granted"
        }
    }
    func izinIste() async -> String {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
        return await izin()
    }
    /// Adres her açılışta yeniden istenir, çünkü Apple onu değiştirebilir
    func adres() async -> String? {
        guard await izin() == "granted" else { return nil }
        return await withCheckedContinuation { s in
            bekleyen.append { s.resume(returning: $0) }
            if bekleyen.count == 1 {
                UIApplication.shared.registerForRemoteNotifications()
                Task { try? await Task.sleep(nanoseconds: 15_000_000_000); bitir(nil) }
            }
        }
    }
    func bitir(_ a: String?) {
        let b = bekleyen; bekleyen = []
        b.forEach { $0(a) }
    }
}
