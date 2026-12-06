import XCTest
import UIKit

final class GymDrobeUITests: XCTestCase {
    func testShoppingTabs() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let origin = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        let category = app.links["Categories"].firstMatch
        XCTAssertTrue(category.waitForExistence(timeout: 45))
        func picture(_ name: String) {
            let screenshot = XCTAttachment(screenshot: app.screenshot())
            screenshot.name = name
            screenshot.lifetime = .keepAlways
            add(screenshot)
        }
        var summary = [String]()
        for method in ["ax-tap","label-center","icon-center"] {
            let frame = category.frame
            XCTAssertTrue(category.isHittable)
            picture(method + "-before")
            if method == "ax-tap" { category.tap() }
            else {
                let point = CGVector(dx: frame.midX, dy: method == "icon-center" ? frame.minY - 17 : frame.midY)
                origin.withOffset(point).tap()
            }
            let opened = app.webViews.staticTexts["Shop by category"].firstMatch.waitForExistence(timeout: 16)
            summary.append("\(method) => \(opened), Categories \(frame)")
            picture(method + "-after")
            if opened {
                let home = app.links["Home"].firstMatch
                XCTAssertTrue(home.exists)
                let frame = home.frame
                origin.withOffset(CGVector(dx: frame.midX, dy: frame.minY - 17)).tap()
                if !app.webViews.staticTexts["Gear for every workout."].firstMatch.waitForExistence(timeout: 10) {
                    summary.append("Home reset uncertain after \(method)")
                    break
                }
            }
        }
        XCTAssertEqual(summary.filter { $0.contains("=> true") }.count, 3, summary.joined(separator: "\n"))
        let notes = XCTAttachment(string: summary.joined(separator: "\n"))
        notes.name = "shopping-navigation-trials"; notes.lifetime = .keepAlways; add(notes)
    }
}
