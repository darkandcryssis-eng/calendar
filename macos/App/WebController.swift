import Cocoa
import UniformTypeIdentifiers
import WebKit
import WidgetKit

/// Hosts the ChronoGlass web app (bundled in Resources/web) in a WKWebView and
/// bridges it to macOS: persistence, the widget, window dragging and downloads.
@MainActor
final class WebController: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let webView: WKWebView
    private weak var window: NSWindow?
    private var ready = false
    private var pendingDate: String?
    private let saveQueue = DispatchQueue(label: "chronoglass.save", qos: .utility)
    private let storageKey = "chronoglass_mac_state_v1"

    init(window: NSWindow) {
        self.window = window
        let webRoot = Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(root: webRoot), forURLScheme: "chronoglass-app")
        config.websiteDataStore = .default()

        let controller = WKUserContentController()
        controller.addUserScript(WKUserScript(source: WebController.bootScript(storageKey: storageKey), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = controller

        webView = WKWebView(frame: .zero, configuration: config)
        super.init()

        controller.add(WeakScriptHandler(self), name: "chronoglass")
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsMagnification = false
        webView.allowsBackForwardNavigationGestures = false
        if #available(macOS 13.3, *) { webView.isInspectable = true }
    }

    func load() {
        webView.load(URLRequest(url: URL(string: "chronoglass-app://app/index.html")!))
    }

    /// Restores the native copy of the data before any page script runs.
    private static func bootScript(storageKey: String) -> String {
        var stateLine = ""
        if let data = try? Data(contentsOf: SharedStore.stateFile),
           let text = String(data: data, encoding: .utf8),
           let literal = try? String(data: JSONEncoder().encode(text), encoding: .utf8) {
            stateLine = "window.__CHRONOGLASS_STATE__ = \(literal);"
        }
        return """
        window.__CHRONOGLASS_NATIVE__ = true;
        \(stateLine)
        try { if (typeof window.__CHRONOGLASS_STATE__ === 'string') localStorage.setItem('\(storageKey)', window.__CHRONOGLASS_STATE__); } catch (e) {}
        """
    }

    // MARK: - Bridge

    fileprivate func handle(message body: Any) {
        guard let msg = body as? [String: Any], let type = msg["type"] as? String else { return }
        switch type {
        case "save":
            if let json = msg["state"] as? String { persist(stateJSON: json) }
        case "scheme":
            applyScheme(dark: (msg["value"] as? String) == "dark")
        case "drag":
            dragWindow()
        case "zoom":
            window?.zoom(nil)
        case "ready":
            ready = true
            if let key = pendingDate { pendingDate = nil; openDate(key) }
        default:
            break
        }
    }

    private func persist(stateJSON json: String) {
        saveQueue.async {
            do {
                try FileManager.default.createDirectory(at: SharedStore.folder, withIntermediateDirectories: true)
                try Data(json.utf8).write(to: SharedStore.stateFile, options: .atomic)
                if let snapshot = SharedStore.makeSnapshot(fromStateJSON: json) {
                    try SharedStore.write(snapshot: snapshot)
                }
            } catch {
                NSLog("ChronoGlass: could not save state: \(error)")
            }
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    func openDate(_ key: String?) {
        guard let key, key.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil else { return }
        guard ready else { pendingDate = key; return }
        webView.evaluateJavaScript("window.ChronoGlassBridge && window.ChronoGlassBridge.openDate('\(key)')", completionHandler: nil)
    }

    func applyScheme(dark: Bool) {
        guard let window else { return }
        window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
        // The transparent titlebar strip shows the window colour: match the app's header.
        let color = dark
            ? NSColor(srgbRed: 0.118, green: 0.102, blue: 0.122, alpha: 1)
            : NSColor(srgbRed: 0.886, green: 0.835, blue: 0.863, alpha: 1)
        window.backgroundColor = color
        webView.underPageBackgroundColor = color
    }

    /// Moves the window while the mouse stays pressed on the app's titlebar.
    private func dragWindow() {
        guard let window, NSEvent.pressedMouseButtons & 1 != 0 else { return }
        let start = NSEvent.mouseLocation
        let origin = window.frame.origin
        while let event = window.nextEvent(matching: [.leftMouseDragged, .leftMouseUp]) {
            if event.type == .leftMouseUp { break }
            let p = NSEvent.mouseLocation
            window.setFrameOrigin(NSPoint(x: origin.x + p.x - start.x, y: origin.y + p.y - start.y))
        }
    }

    // MARK: - Navigation, downloads, file picker

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 preferences: WKWebpagePreferences) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
        if navigationAction.shouldPerformDownload { return (.download, preferences) }
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(),
           !["chronoglass-app", "blob", "about", "data"].contains(scheme) {
            NSWorkspace.shared.open(url)
            return (.cancel, preferences)
        }
        return (.allow, preferences)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        navigationResponse.canShowMIMEType ? .allow : .download
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        panel.canCreateDirectories = true
        let result: NSApplication.ModalResponse
        if let window { result = await panel.beginSheetModal(for: window) } else { result = panel.runModal() }
        guard result == .OK, let url = panel.url else { return nil }
        try? FileManager.default.removeItem(at: url)
        return url
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        NSLog("ChronoGlass: download failed: \(error)")
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.json]
        let result: NSApplication.ModalResponse
        if let window { result = await panel.beginSheetModal(for: window) } else { result = panel.runModal() }
        return result == .OK ? panel.urls : nil
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        load()
    }
}

/// Avoids a retain cycle between WKUserContentController and the controller.
@MainActor
private final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WebController?
    init(_ target: WebController) { self.target = target }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.handle(message: message.body)
    }
}

/// Serves the bundled web app from a real origin (chronoglass-app://app), so CSP 'self'
/// and localStorage behave exactly like on the web.
@MainActor
private final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    init(root: URL) { self.root = root.standardizedFileURL }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path), let data = try? Data(contentsOf: file) else {
            urlSchemeTask.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let headers = [
            "Content-Type": BundleSchemeHandler.mime(for: file.pathExtension),
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
            "Access-Control-Allow-Origin": "*",
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}

    private static func mime(for ext: String) -> String {
        switch ext.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "json", "webmanifest": return "application/json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "txt": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
