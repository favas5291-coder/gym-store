import XCTest

final class ShortcutTests: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let origin = "http://127.0.0.1:4268"
    let sharing = XCUIApplication(bundleIdentifier: "com.apple.UIKit.activity.RemoteService")
    func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
    func action(_ names: [String], in apps: [XCUIApplication]) -> XCUIElement? {
        for app in apps where app.state != .notRunning && app.state != .unknown {
            for name in names {
                let predicate = NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", name, name)
                for element in app.descendants(matching: .any).matching(predicate).allElementsBoundByIndex where element.isHittable && element.isEnabled {
                    return element
                }
            }
        }
        return nil
    }
    func diagnostics() -> String {
        capture("last-system-interface")
        return String((safari.debugDescription + "\n" + spring.debugDescription).prefix(25000))
    }
    func select(_ names: [String], in apps: [XCUIApplication]) throws {
        guard let element = action(names, in: apps) else {
            XCTFail("Missing \(names). \(diagnostics())")
            return
        }
        element.tap()
        Thread.sleep(forTimeInterval: 0.8)
    }
    func hasEvent(_ name: String) -> Bool {
        guard let bytes = try? Data(contentsOf: URL(string: origin + "/__state?nonce=" + UUID().uuidString)!),
              let data = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any],
              let events = data["events"] as? [[String: Any]] else {return false}
        return events.contains { $0["step"] as? String == name }
    }
    func waitEvent(_ name: String) {
        for _ in 0..<120 {
            if hasEvent(name) { return }
            if hasEvent("failed") || hasEvent("shortcut-failed") { break }
            Thread.sleep(forTimeInterval: 1)
        }
        XCTFail("Missing \(name). \(diagnostics())")
    }
    func launchIcon() {
        XCUIDevice.shared.press(.home)
        let icons = spring.icons.matching(NSPredicate(format:"label CONTAINS[c] %@", "GymDrobe"))
        for page in 0..<5 {
            for _ in 0..<4 {
                if let icon = icons.allElementsBoundByIndex.first(where: { $0.isHittable }) {
                    capture("installed-home-screen-icon")
                    icon.tap()
                    return
                }
                Thread.sleep(forTimeInterval: 1)
            }
            if page < 4 {spring.swipeLeft()}
        }
        XCTFail("Installed icon missing. " + diagnostics())
    }
    func testInstallAndSave() throws {
        continueAfterFailure = false
        safari.launch()
        XCUIDevice.shared.system.open(URL(string: origin + "/")!)
        waitEvent("loaded-in-safari")
        for name in ["Continue", "Not Now", "Maybe Later", "Start Browsing", "Done"] {
            action([name], in: [safari, spring])?.tap()
        }
        let tip = safari.otherElements["TipView"].buttons["Close"]
        let shareNames = ["Share", "Share…", "Share Page"]
        capture("opened-in-safari")
        var share: XCUIElement?
        for attempt in 0..<30 {
            // A first-launch coaching tip can arrive after tapping More and
            // cover the whole menu. Give it priority whenever it appears.
            if tip.exists && tip.isHittable {
                tip.tap()
                Thread.sleep(forTimeInterval: 1)
            }
            if let button = action(shareNames, in: [safari]) {share = button;break}
            if attempt.isMultiple(of: 4),
               let more = action(["More", "More Options", "ToolbarMoreButton"], in: [safari]) {
                more.tap()
            }
            Thread.sleep(forTimeInterval: 1)
        }
        guard let shareButton = share else {XCTFail("Safari Share remained unavailable. " + diagnostics());return}
        shareButton.tap()
        let containers = [safari, spring, sharing, XCUIApplication(bundleIdentifier:"com.apple.SharingViewService")]
        // Loading the system controller on a cold simulator can take several
        // seconds. Wait for its standard actions before operating the sheet.
        for _ in 0..<45 {
            if action(["Copy","Add to Bookmarks","Add to Home Screen"], in: containers) != nil {break}
            Thread.sleep(forTimeInterval: 1)
        }
        capture("safari-share-sheet")
        if action(["Add to Home Screen"], in: containers) == nil {
            // iOS 26 has two More buttons. The lower row contains webpage
            // actions; the upper row selects applications to share with.
            var choices: [XCUIElement] = []
            for app in containers where app.state != .notRunning && app.state != .unknown {
                choices += app.descendants(matching: .any).matching(NSPredicate(format:"label ==[c] %@", "More")).allElementsBoundByIndex.filter { $0.isHittable }
            }
            if let actionsMenu = choices.max(by: { $0.frame.midY < $1.frame.midY }) {
                actionsMenu.tap()
                Thread.sleep(forTimeInterval: 2)
            }
        }
        capture("share-actions")
        for _ in 0..<5 {
            if action(["Add to Home Screen"], in: containers) != nil {break}
            let start = safari.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.86))
            start.press(forDuration:0.1, thenDragTo:safari.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.32)))
        }
        try select(["Add to Home Screen"], in: containers)
        // Safari first draws a disabled Add button with an empty preview.
        // Wait for SpringBoard to resolve the web clip title and manifest.
        var addButton: XCUIElement?
        for _ in 0..<70 {
            let fields = safari.textFields.allElementsBoundByIndex.filter { $0.isHittable }
            let titled = fields.contains { String(describing: $0.value ?? "").localizedCaseInsensitiveContains("GymDrobe") }
            if titled || safari.staticTexts.matching(NSPredicate(format:"label CONTAINS[c] %@", "GymDrobe")).firstMatch.exists {
                addButton = action(["Add"], in: containers)
                if addButton != nil {break}
            }
            Thread.sleep(forTimeInterval: 1)
        }
        if let mode = safari.switches.matching(NSPredicate(format:"label CONTAINS[c] %@", "Web App")).allElementsBoundByIndex.first(where: { $0.isHittable }),
           mode.value as? String == "0" {mode.tap()}
        capture("shortcut-confirmation")
        guard let add = addButton else {XCTFail("The named web clip never became ready. " + diagnostics());return}
        add.tap()
        XCTAssertTrue(add.waitForNonExistence(timeout:30), diagnostics())
        launchIcon()
        waitEvent("updated-with-saved-draft")
        capture("saved-draft-after-worker-upgrade")
    }
    func testRecoverAfterRestart() {
        continueAfterFailure = false
        launchIcon()
        waitEvent("restored")
        capture("restored-draft-after-simulator-restart")
    }
}
