import XCTest
import UIKit

final class GymDrobeUITests: XCTestCase {
    func testShoppingTabs() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        XCTAssertEqual(app.state, .runningForeground)
        XCTAssertTrue(app.links["Categories"].firstMatch.waitForExistence(timeout: 45))
        XCTAssertTrue(app.links["Categories"].firstMatch.isHittable)
        capture("iPhone-home", app: app)
        tapVisibleTab("Categories", app: app)
        let heading = app.webViews.staticTexts["Shop by category"].firstMatch
        let arrived = heading.waitForExistence(timeout: 15)
        func record(_ name: String) {
            let tree = XCTAttachment(string: app.debugDescription)
            tree.name = name + "-tree"; tree.lifetime = .keepAlways; add(tree)
            let shot = XCTAttachment(screenshot: app.screenshot())
            shot.name = name + "-screen"; shot.lifetime = .keepAlways; add(shot)
        }
        record("after-first-category-tap")
        if !arrived {
            let arrivedLater = heading.waitForExistence(timeout: 28)
            record(arrivedLater ? "delayed-category" : "still-on-home")
            if !arrivedLater {
                app.links["Categories"].firstMatch.tap()
                _ = heading.waitForExistence(timeout: 15)
                record("after-second-category-tap")
            }
        }
        XCTAssertTrue(arrived, "Single touch must navigate in 15 seconds")
        XCTAssertTrue(app.webViews.staticTexts["Workout clothing"].firstMatch.waitForExistence(timeout: 60), "Capture a loaded collection, not the catalogue loading state")
        capture("iPhone-categories", app: app)
        XCTAssertFalse(app.buttons["Search by photo"].firstMatch.exists, "Free release must hide deferred photo search")
        tapVisibleTab("Wishlist", app: app)
        XCTAssertTrue(app.webViews.staticTexts["Your wishlist is waiting"].firstMatch.waitForExistence(timeout: 15))
    }
    private func tapVisibleTab(_ label: String, app: XCUIApplication) {
        let link = app.links[label].firstMatch
        XCTAssertTrue(link.isHittable)
        // WebKit exposes the label bounds separately from the full tab.
        // Tap the visible label at its screen location, as a shopper would.
        let bounds = link.frame
        XCTAssertTrue(app.frame.contains(CGPoint(x: bounds.midX, y: bounds.midY)))
        app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: bounds.midX - app.frame.minX, dy: bounds.midY - app.frame.minY)).tap()
    }

    private func capture(_ name: String, app: XCUIApplication) {
        // A WebKit accessibility tree can arrive before its first composited
        // frame. Wait for visible pixels too, with the same nonblank threshold.
        // A persistently white app must still fail and retain its evidence.
        let visible = NSPredicate { _, _ in
            (self.contentPixelCount(app.screenshot()) ?? 0) > 64
        }
        let rendered = XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: visible, object: nil)], timeout: 15)
        let screenshot = app.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if rendered != .completed {
            let display = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            display.name = name + "-full-display-failure"
            display.lifetime = .keepAlways
            add(display)
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = name + "-accessibility-failure"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
        }
        XCTAssertEqual(rendered, .completed, "Shopping content must become visible within 15 seconds after its controls exist")
        XCTAssertGreaterThan(contentPixelCount(screenshot) ?? 0, 64, "The visible app must contain shopping content, not an empty window")
    }

    private func contentPixelCount(_ screenshot: XCUIScreenshot) -> Int? {
        // Accessibility elements can exist behind an empty visible window.
        // Catch the observed all-white captures outside the system status bar.
        guard let image = screenshot.image.cgImage else {
            return nil
        }
        let width = 64, height = 128
        var pixels = [UInt8](repeating: 255, count: width * height * 4)
        let rendered = pixels.withUnsafeMutableBytes { buffer -> Bool in
            guard let context = CGContext(data: buffer.baseAddress, width: width, height: height,
                bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            context.setFillColor(UIColor.white.cgColor)
            let bounds = CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height))
            context.fill(bounds)
            context.draw(image, in: bounds)
            return true
        }
        guard rendered else { return nil }
        var contentPixels = 0
        for y in 15..<115 {
            for x in 0..<width {
                let offset = (y * width + x) * 4
                if pixels[offset] < 240 || pixels[offset + 1] < 240 || pixels[offset + 2] < 240 {
                    contentPixels += 1
                }
            }
        }
        return contentPixels
    }
}
