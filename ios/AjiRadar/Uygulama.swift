import SwiftUI

/// Aji Radar'ın iPhone kabuğu: siteyi tam ekran açar, bildirimi ve kalama sesini telefona bağlar.
@main
struct AjiRadar: App {
    @UIApplicationDelegateAdaptor(Temsilci.self) private var temsilci
    @Environment(\.scenePhase) private var evre

    var body: some Scene {
        WindowGroup {
            Sayfa()
                .ignoresSafeArea()
                .background(Color("Lacivert").ignoresSafeArea())
        }
        .onChange(of: evre) { yeni in
            if yeni == .active { SayfaDenetcisi.ortak.oneGeldi() }
        }
    }
}

struct Sayfa: UIViewRepresentable {
    func makeUIView(context: Context) -> UIView { SayfaDenetcisi.ortak.gorunum }
    func updateUIView(_ v: UIView, context: Context) {}
}
