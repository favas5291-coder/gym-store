import XCTest

final class GymDrobeUITests: XCTestCase {
    func testRecoverNativeProductDraft() {
        continueAfterFailure = false
        let app = XCUIApplication()

        func waitForPhase(_ name: String) {
            let expected = NSPredicate(format: "label BEGINSWITH %@", "GYM NATIVE " + name)
            let marker = app.descendants(matching: .any).matching(expected).firstMatch
            let found = marker.waitForExistence(timeout: 75)
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.name = "iOS-WKWebView-" + name
            if found {
                let info = XCTAttachment(string: marker.label)
                info.name = "Session-storage-" + name
                info.lifetime = .keepAlways
                add(info)
            }
            screenshot.lifetime = .keepAlways
            add(screenshot)
            XCTAssertTrue(found, app.debugDescription)
        }

        app.launch()
        waitForPhase("SAVED")
        app.terminate()
        XCTAssertEqual(app.state, .notRunning)
        app.launch()
        waitForPhase("RESTORED")
    }
}
