import XCTest
import UIKit

final class GymDrobeUITests: XCTestCase {
    func testShoppingTabs() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 20), "The app never reached the foreground")
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 30), "Capacitor did not mount its WebView")
        tapVisibleTab("Categories", app: app, captureBeforeTap: "iPhone-home")
        XCTAssertTrue(app.webViews.staticTexts["Shop by category"].firstMatch.waitForExistence(timeout: 15), "Categories did not open")
        // The saved directory uses a heading and the live directory uses a
        // department switcher. Both require a non-empty Workout collection.
        let heading = app.webViews.staticTexts["Workout clothing"].firstMatch
        let button = app.webViews.buttons["Workout clothing"].firstMatch
        let deadline = ProcessInfo.processInfo.systemUptime + 60
        while !heading.exists && !button.exists && ProcessInfo.processInfo.systemUptime < deadline {
            Thread.sleep(forTimeInterval: 0.3)
        }
        XCTAssertTrue(heading.exists || button.exists, "Workout clothing was absent from the loaded directory")
        capture("iPhone-categories", app: app)
        XCTAssertFalse(app.buttons["Search by photo"].firstMatch.exists, "Free release must hide deferred photo search")
        tapVisibleTab("Wishlist", app: app)
        XCTAssertTrue(app.webViews.staticTexts["Your wishlist is waiting"].firstMatch.waitForExistence(timeout: 15), "Wishlist did not open")
    }

    private func tapVisibleTab(_ label: String, app: XCUIApplication, captureBeforeTap: String? = nil) {
        // Mobile drawers and the footer can expose identically named links.
        // A tab has to be visible and tappable in the bottom navigation itself.
        let candidates = app.links.matching(NSPredicate(format: "label == %@ OR identifier == %@", label, label))
        let deadline = ProcessInfo.processInfo.systemUptime + 45
        var captureName = captureBeforeTap
        repeat {
            let window = app.frame
            for link in candidates.allElementsBoundByIndex {
                let bounds = link.frame
                let centre = CGPoint(x: bounds.midX, y: bounds.midY)
                guard window.contains(centre), centre.y > window.maxY - 140, link.isHittable else { continue }
                if let name = captureName {
                    capture(name, app: app)
                    captureName = nil
                    // Re-read the frame after capture in case safe insets settled.
                    break
                }
                app.coordinate(withNormalizedOffset: .zero)
                    .withOffset(CGVector(dx: centre.x - window.minX, dy: centre.y - window.minY)).tap()
                return
            }
            Thread.sleep(forTimeInterval: 0.3)
        } while ProcessInfo.processInfo.systemUptime < deadline
        let display = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        display.name = "Missing-" + label
        display.lifetime = .keepAlways
        add(display)
        XCTFail("No tappable bottom tab for \(label). Matching links: \(candidates.count), WebViews: \(app.webViews.count)")
    }

    private func capture(_ name: String, app: XCUIApplication) {
        // A WebKit accessibility tree can arrive before its first composited
        // frame. Wait for visible pixels too, with the same nonblank threshold.
        // A persistently white app must still fail and retain its evidence.
        let start = ProcessInfo.processInfo.systemUptime
        var screenshot = app.screenshot()
        var contentPixels = contentPixelCount(screenshot) ?? 0
        // An XCTest screenshot can itself span the waiter's deadline on a
        // cold simulator. Validate the exact frame attached to the result.
        while contentPixels <= 64 && ProcessInfo.processInfo.systemUptime - start < 15 {
            Thread.sleep(forTimeInterval: 0.3)
            screenshot = app.screenshot()
            contentPixels = contentPixelCount(screenshot) ?? 0
        }
        let elapsed = ProcessInfo.processInfo.systemUptime - start
        let timing = XCTAttachment(string: "Capture took \(elapsed) seconds and contained \(contentPixels) content pixels")
        timing.name = name + "-capture-timing"
        timing.lifetime = .keepAlways
        add(timing)
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if contentPixels <= 64 {
            let display = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            display.name = name + "-full-display-failure"
            display.lifetime = .keepAlways
            add(display)
            let hierarchy = XCTAttachment(string: app.debugDescription)
            hierarchy.name = name + "-accessibility-failure"
            hierarchy.lifetime = .keepAlways
            add(hierarchy)
        }
        XCTAssertGreaterThan(contentPixels, 64, "The visible app must contain shopping content, not an empty window")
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
