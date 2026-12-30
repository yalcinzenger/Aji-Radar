import UIKit
import WebKit

/// Yayındaki siteyi gösterir; internet yoksa uygulamanın içindeki kopyayı açar.
@MainActor
final class SayfaDenetcisi: NSObject {
    static let ortak = SayfaDenetcisi()
    static let adres = URL(string: "https://yalcinzenger.github.io/Aji-Radar/")!
    private static let tazelik: TimeInterval = 6 * 3600

    let gorunum: WKWebView
    private var yuklendi: Date?
    private var hazir = false
    private var yedekte = false
    private var bekleyenMera: String?

    private override init() {
        let a = WKWebViewConfiguration()
        a.allowsInlineMediaPlayback = true
        a.mediaTypesRequiringUserActionForPlayback = []
        gorunum = WKWebView(frame: .zero, configuration: a)
        super.init()
        let kopru = Bundle.main.url(forResource: "kopru", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        a.userContentController.addUserScript(WKUserScript(source: kopru, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        a.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "aji")
        gorunum.navigationDelegate = self
        gorunum.uiDelegate = self
        gorunum.isOpaque = false
        gorunum.backgroundColor = UIColor(named: "Lacivert")
        gorunum.scrollView.backgroundColor = UIColor(named: "Lacivert")
        gorunum.scrollView.contentInsetAdjustmentBehavior = .never
        yukle()
    }

    func yukle() {
        hazir = false; yedekte = false; yuklendi = Date()
        gorunum.load(URLRequest(url: Self.adres, cachePolicy: .reloadRevalidatingCacheData, timeoutInterval: 12))
    }
    /// Uygulama öne gelince: yedek açıksa ya da sayfa eskidiyse yeniden yükler
    func oneGeldi() {
        guard let t = yuklendi, hazir else { return }
        if yedekte || Date().timeIntervalSince(t) > Self.tazelik { yukle() }
    }
    func meraAc(_ id: String) {
        guard id.range(of: "^[a-z]{3,20}$", options: .regularExpression) != nil else { return }
        guard hazir else { bekleyenMera = id; return }
        gorunum.evaluateJavaScript("if (spotById('\(id)')) { switchTab('today'); selectSpot('\(id)'); } 0")
    }
    private func yedek() {
        guard !yedekte, let u = Bundle.main.url(forResource: "index", withExtension: "html"),
              let h = try? String(contentsOf: u, encoding: .utf8) else { return }
        yedekte = true
        // Aynı adresle açılır, böylece favoriler ve alarmlar kaybolmaz
        gorunum.loadSimulatedRequest(URLRequest(url: Self.adres), responseHTML: h)
    }
}

extension SayfaDenetcisi: WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    func webView(_ w: WKWebView, decidePolicyFor n: WKNavigationAction, decisionHandler karar: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        guard let u = n.request.url, n.targetFrame?.isMainFrame ?? true else { return karar(.allow) }
        if u.host == Self.adres.host || u.scheme == "about" { return karar(.allow) }
        // Dış bağlantılar Safari'de açılır
        if ["https", "mailto"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
        karar(.cancel)
    }
    func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler karar: @escaping @MainActor (WKNavigationResponsePolicy) -> Void) {
        if r.isForMainFrame, let h = r.response as? HTTPURLResponse, h.statusCode >= 400 { karar(.cancel); yedek() } else { karar(.allow) }
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) {
        hazir = true
        if let m = bekleyenMera { bekleyenMera = nil; meraAc(m) }
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        let k = e as NSError
        if k.domain == NSURLErrorDomain && k.code != NSURLErrorCancelled { yedek() }
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { yukle() }

    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for n: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = n.request.url, u.scheme == "https" { UIApplication.shared.open(u) }
        return nil
    }

    /// kopru.js'in sorduğu üç şey: izin durumu, izin isteme, bildirim adresi
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler yanit: @escaping @MainActor (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == Self.adres.host, let is_ = m.body as? String else { return yanit(nil, "izin yok") }
        Task {
            switch is_ {
            case "izin": yanit(await Bildirim.ortak.izin(), nil)
            case "iste": yanit(await Bildirim.ortak.izinIste(), nil)
            case "adres": yanit(await Bildirim.ortak.adres() ?? "", nil)
            default: yanit(nil, "bilinmiyor")
            }
        }
    }
}
