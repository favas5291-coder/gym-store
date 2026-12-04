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
        for app in apps {
            for name in names {
                let predicate = NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", name, name)
                for element in app.descendants(matching: .any).matching(predicate).allElementsBoundByIndex where element.isHittable {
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
        let icon = spring.icons.matching(NSPredicate(format:"label CONTAINS[c] %@", "GymDrobe")).firstMatch
        for _ in 0..<4 {
            if icon.exists && icon.isHittable { break }
            spring.swipeLeft()
        }
        XCTAssertTrue(icon.waitForExistence(timeout: 8), diagnostics())
        capture("installed-home-screen-icon")
        icon.tap()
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
        if tip.exists && tip.isHittable {tip.tap()}
        capture("opened-in-safari")
        if action(["Share", "Share…", "Share Page"], in: [safari]) == nil {
            try select(["More","More Options","Page Menu","More Menu","ToolbarMoreButton"], in: [safari])
        }
        try select(["Share","Share…","Share Page"], in: [safari])
        capture("safari-share-sheet")
        let containers = [safari, spring, sharing]
        for _ in 0..<4 {
            if action(["Add to Home Screen"], in: containers) != nil {break}
            safari.swipeUp()
        }
        if action(["Add to Home Screen"], in: containers) == nil, let edit = action(["Edit Actions…","Edit Actions","More"], in: containers) {edit.tap()}
        try select(["Add to Home Screen"], in: containers)
        capture("shortcut-confirmation")
        try select(["Add"], in: containers)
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
