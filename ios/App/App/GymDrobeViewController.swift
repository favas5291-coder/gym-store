import Capacitor
import WebKit

class GymDrobeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GymDrobeSecureSessionPlugin())
        bridge?.registerPluginInstance(GymDrobeCheckoutPlugin())
        bridge?.registerPluginInstance(GymDrobeAppleSignInPlugin())
        webView?.allowsBackForwardNavigationGestures = true
        webView?.configuration.userContentController.add(self, name: "gymNativeEvidence")
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "gymNativeEvidence",
              let result = message.body as? [String: Any],
              JSONSerialization.isValidJSONObject(result),
              let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? JSONSerialization.data(withJSONObject: result) else { return }
        try? data.write(to: directory.appendingPathComponent("native-qa-progress.json"), options: .atomic)
    }
}
