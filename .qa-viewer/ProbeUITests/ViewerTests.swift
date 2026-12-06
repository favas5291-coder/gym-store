import XCTest

final class ViewerTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let root = "https://www.gymdrobe.com"
    func evidence(_ name: String) {
        let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        shot.name=name; shot.lifetime = .keepAlways; add(shot)
    }
    func button(_ label: String) -> XCUIElement { safari.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch }
    func testPhotoViewer() throws {
        continueAfterFailure=false
        addTeardownBlock {
            let tree = XCTAttachment(string: self.safari.debugDescription)
            tree.name = "product-hit-geometry-final"; tree.lifetime = .keepAlways; self.add(tree)
        }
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
        evidence("01-product")
        // Tap the visible upper half of the photo, clear of Safari's bottom tips.
        let appFrame = safari.frame
        let target = main.frame.intersection(appFrame)
        XCTAssertFalse(target.isEmpty)
        let geometry = XCTAttachment(string: "App frame \(appFrame), product image \(main.frame), target \(target)\n" + safari.debugDescription)
        geometry.name="product-hit-geometry"; geometry.lifetime = .keepAlways; add(geometry)
        safari.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: target.midX-appFrame.minX, dy: target.minY+target.height*0.32-appFrame.minY)).tap()
        XCTAssertTrue(button("Close dialog").waitForExistence(timeout: 15))
        evidence("02-single-tap-viewer")
        let web = safari.webViews.firstMatch
        web.pinch(withScale: 2, velocity: 1)
        let out = button("Zoom out")
        XCTAssertTrue(out.isEnabled, "Pinching should enable Zoom out")
        let middle = web.coordinate(withNormalizedOffset: CGVector(dx:0.48,dy:0.47))
        middle.press(forDuration:0.12,thenDragTo:web.coordinate(withNormalizedOffset:CGVector(dx:0.65,dy:0.57)))
        evidence("03-pinched-and-panned")
        for _ in 0..<4 {
            if !out.isEnabled { break }
            out.tap()
        }
        XCTAssertFalse(out.isEnabled)
        web.coordinate(withNormalizedOffset:CGVector(dx:0.76,dy:0.5)).press(forDuration:0.10,thenDragTo:web.coordinate(withNormalizedOffset:CGVector(dx:0.23,dy:0.5)))
        XCTAssertTrue(button("Previous photo").exists)
        Thread.sleep(forTimeInterval:0.6)
        evidence("04-next-photo")
        button("Close dialog").tap()
        XCTAssertTrue(main.waitForExistence(timeout:15))
        XCTAssertFalse(button("Close dialog").exists)
        evidence("05-returned-to-product")
    }
}
