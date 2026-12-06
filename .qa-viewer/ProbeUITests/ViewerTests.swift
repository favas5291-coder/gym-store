import XCTest

final class ViewerTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let root = "http://127.0.0.1:4476"
    typealias State = [String: Any]

    func events() -> [State] {
        let prefix = "Viewer telemetry "
        let marker = safari.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
        if marker.exists, let data = String(marker.label.dropFirst(prefix.count)).data(using: .utf8),
           let states = try? JSONSerialization.jsonObject(with: data) as? [State] { return states }
        guard let url = URL(string: root+"/__viewer_state?t="+String(Date().timeIntervalSince1970)),
              let data = try? Data(contentsOf: url),
              let states = try? JSONSerialization.jsonObject(with: data) as? [State] else { return [] }
        return states
    }
    func waitFor(_ name: String, _ predicate: (State) -> Bool) throws -> State {
        let end = Date().addingTimeInterval(35)
        while Date() < end {
            if let state = events().last, predicate(state) {return state}
            Thread.sleep(forTimeInterval: 0.25)
        }
        throw NSError(domain:"ViewerProbe",code:1,userInfo:[NSLocalizedDescriptionKey:"Timed out \(name), last state \(events().last ?? [:])"])
    }
    func evidence(_ name: String) {
        let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        shot.name=name; shot.lifetime = .keepAlways; add(shot)
    }
    func button(_ label: String) -> XCUIElement { safari.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch }
    func testPhotoViewer() throws {
        continueAfterFailure=false
        safari.launch()
        XCUIDevice.shared.system.open(URL(string:root+"/robots.txt")!)
        for label in ["Continue","Not Now","Maybe Later","Start Browsing","Done"] {
            let b=safari.buttons[label].firstMatch
            if b.exists && b.isHittable {b.tap()}
        }
        let coachmark = safari.staticTexts.containing(NSPredicate(format:"label CONTAINS[c] %@", "Share Menu")).firstMatch
        if coachmark.waitForExistence(timeout: 5) {
            let close = safari.buttons.matching(NSPredicate(format:"label CONTAINS[c] %@", "close")).firstMatch
            if close.exists && close.isHittable { close.tap() }
        }
        let tip=safari.otherElements["TipView"].buttons["Close"]
        if tip.waitForExistence(timeout:3) && tip.isHittable {tip.tap()}
        // New Safari profiles can show a toolbar tip that consumes the next
        // gesture anywhere on screen. Its close glyph is at this position on
        // the pinned iPhone 17 portrait simulator. Clear browser UI on the
        // inert robots document, before beginning the one-tap product test.
        XCTAssertTrue(safari.webViews.firstMatch.waitForExistence(timeout:30))
        safari.coordinate(withNormalizedOffset:CGVector(dx:0.91,dy:0.71)).tap()
        XCUIDevice.shared.system.open(URL(string:root+"/product/6ad2351ed8f991271e3d1a8b?colour=BLACK&size=M&photo=2")!)
        let main=button("Enlarge Compression Half Sleeves T-shirt image")
        XCTAssertTrue(main.waitForExistence(timeout:40), "Missing product photo button: " + safari.debugDescription)
        _ = try waitFor("loaded product") { ($0["currentSrc"] as? String)?.isEmpty == false }
        evidence("01-product")
        // Tap the visible upper half of the photo, clear of Safari's bottom tips.
        let appFrame = safari.frame
        let target = main.frame.intersection(appFrame)
        XCTAssertFalse(target.isEmpty)
        let geometry = XCTAttachment(string: "App frame \(appFrame), product image \(main.frame), target \(target)\n" + safari.debugDescription)
        geometry.name="product-hit-geometry"; geometry.lifetime = .keepAlways; add(geometry)
        safari.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: target.midX-appFrame.minX, dy: target.minY+target.height*0.32-appFrame.minY)).tap()
        let initial=try waitFor("opened second photo") { ($0["count"] as? String) == "Photo 2 of 5" && ($0["src"] as? String)?.isEmpty == false }
        guard let tap=events().last(where:{($0["step"] as? String) == "tap"}) else {return XCTFail("No trusted product tap")}
        XCTAssertEqual(tap["trusted"] as? Bool,true)
        XCTAssertEqual(initial["src"] as? String,tap["currentSrc"] as? String)
        evidence("02-fullscreen")
        let web=safari.webViews.firstMatch
        web.pinch(withScale: 2.6, velocity: 1.5)
        _ = try waitFor("real two-finger zoom") { ($0["scale"] as? Double ?? 0) > 1.2 }
        let before=events().last!
        let middle=web.coordinate(withNormalizedOffset:CGVector(dx:0.48,dy:0.47))
        middle.press(forDuration:0.12,thenDragTo:web.coordinate(withNormalizedOffset:CGVector(dx:0.65,dy:0.57)))
        _ = try waitFor("pan without paging") { state in
            let dx=abs((state["panX"] as? Double ?? 0) - (before["panX"] as? Double ?? 0))
            let dy=abs((state["panY"] as? Double ?? 0) - (before["panY"] as? Double ?? 0))
            return dx+dy>5 && state["count"] as? String == "Photo 2 of 5"
        }
        evidence("03-pinched-and-panned")
        let out=button("Zoom out")
        for _ in 0..<4 {
            if !out.isEnabled {break}
            out.tap()
        }
        _ = try waitFor("base zoom") { ($0["scale"] as? Double) == 1 }
        web.coordinate(withNormalizedOffset:CGVector(dx:0.76,dy:0.5)).press(forDuration:0.10,thenDragTo:web.coordinate(withNormalizedOffset:CGVector(dx:0.23,dy:0.5)))
        _ = try waitFor("swiped to third photo") { ($0["count"] as? String) == "Photo 3 of 5" }
        evidence("04-next-photo")
        button("Close dialog").tap()
        _ = try waitFor("returned to the original variant, photo and position") { state in
            (state["viewer"] as? Bool) == false && (state["query"] as? String) == (tap["query"] as? String)
            && (state["currentSrc"] as? String) == (tap["currentSrc"] as? String)
            && abs((state["scroll"] as? Double ?? -10000) - (tap["scroll"] as? Double ?? 0)) < 2
        }
        evidence("05-returned-to-product")
    }
}
