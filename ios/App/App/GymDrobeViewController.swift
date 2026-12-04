import Capacitor
import WebKit

class GymDrobeViewController: CAPBridgeViewController, WKScriptMessageHandler {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(GymDrobeSecureSessionPlugin())
        bridge?.registerPluginInstance(GymDrobeCheckoutPlugin())
        bridge?.registerPluginInstance(GymDrobeAppleSignInPlugin())
        webView?.allowsBackForwardNavigationGestures = true
        guard let content = webView?.configuration.userContentController else { return }
        content.add(self, name: "navTrace")
        content.addUserScript(WKUserScript(source: Self.observeNavigation, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "navTrace",
              let result = message.body as? [String: Any],
              JSONSerialization.isValidJSONObject(result),
              let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              var data = try? JSONSerialization.data(withJSONObject: result) else { return }
        data.append(0x0A)
        let path = directory.appendingPathComponent("nav-trace.jsonl")
        if !FileManager.default.fileExists(atPath: path.path) {
            FileManager.default.createFile(atPath: path.path, contents: nil)
        }
        if let file = try? FileHandle(forWritingTo: path) {
            defer { try? file.close() }
            file.seekToEndOfFile()
            file.write(data)
        }
    }

    private static let observeNavigation = #"""
(() => {
    function describe(e) {
        return e ? {tag:e.tagName, cls:String(e.className?.baseVal||e.className||"").slice(0,90), href:e.closest("a")?.getAttribute("href")||""} : null;
    }
    const rect = a => a && [a.x,a.y,a.width,a.height].map(Math.round);
    const state = () => {
        const cat=document.querySelector('.shopping-bottom-nav [href="/categories"]');
        return {path:location.pathname, h1:document.querySelector("h1")?.textContent||"", size:[innerWidth,innerHeight], y:scrollY,
            link:rect(cat?.getBoundingClientRect()), icon:rect(cat?.firstElementChild?.getBoundingClientRect()),
            label:rect(cat?.lastElementChild?.getBoundingClientRect()), inert:Boolean(cat?.closest("[inert]")),
            active:document.querySelector('.shopping-bottom-nav [aria-current]')?.getAttribute("href")||"",
            hit88:describe(document.elementFromPoint(88,650)),hitCenter:describe(document.elementFromPoint(112,650)),
            hitIcon:describe(document.elementFromPoint(112,625))};
    };
    const emit = extra => window.webkit.messageHandlers.navTrace.postMessage({at:new Date().toISOString(), ...state(), ...extra});
    for(const type of ["pointerdown","pointerup","pointercancel","click","touchstart","touchend","touchcancel"]) {
        window.addEventListener(type,e=>{
            const pos=e.changedTouches?.[0]||e;
            const id=Math.round(performance.now());
            emit({type,id,trusted:e.isTrusted,target:describe(e.target),xy:[pos.clientX,pos.clientY],hit:describe(document.elementFromPoint(pos.clientX,pos.clientY))});
            if(type==="click"||type==="pointerup")for(const ms of [80,900,4000])setTimeout(()=>emit({type:"after-"+type,id,ms,prevented:e.defaultPrevented}),ms);
        },{capture:true,passive:true});
    }
    let t=0; const timer=setInterval(()=>{emit({type:"clock"});if(++t>=90)clearInterval(timer);},2000);
})();
"""#
}
