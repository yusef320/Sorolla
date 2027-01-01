import AppKit

// Finder uses a fixed light background. Read the editor's light palette.
let css = try String(contentsOfFile: "design/tokens.css", encoding: .utf8)
func color(_ name: String) -> NSColor {
    guard let start = css.range(of: "--ui-\(name): #")?.upperBound,
          let value = Int(css[start...].prefix(6), radix: 16) else {
        fatalError("Missing color token --ui-\(name)")
    }
    return NSColor(srgbRed: CGFloat(value >> 16) / 255,
                   green: CGFloat((value >> 8) & 255) / 255,
                   blue: CGFloat(value & 255) / 255, alpha: 1)
}
let titleFont = NSFont(name: "Iowan Old Style", size: 36)
    ?? NSFont(name: "Palatino", size: 36) ?? NSFont.systemFont(ofSize: 36)
let bounds = NSRect(x: 0, y: 0, width: 640, height: 360)
let canvas = NSRect(x: 16, y: 16, width: 608, height: 224)

for scale in [1, 2] {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: 640 * scale, pixelsHigh: 360 * scale,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!
    // AppKit maps points to pixels using this size, including on Retina displays.
    bitmap.size = bounds.size
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSColor.white.setFill()
    bounds.fill()

    func label(_ text: String, centerY: CGFloat, font: NSFont, ink: NSColor, tracking: CGFloat = 0) {
        let line = NSAttributedString(string: text, attributes: [
            .font: font, .foregroundColor: ink, .kern: tracking
        ])
        let size = line.size()
        line.draw(at: NSPoint(x: round(bounds.midX - size.width / 2),
                              y: round(centerY - size.height / 2)))
    }
    label("Install Sorolla", centerY: 310, font: titleFont, ink: color("text"), tracking: -1.5)
    label("Drag Sorolla to Applications.", centerY: 272, font: .systemFont(ofSize: 15),
          ink: color("secondary"))

    // Match the design reference canvas, leaving room below the icons for Finder labels.
    color("subtle").setFill()
    NSBezierPath(roundedRect: canvas, xRadius: 15, yRadius: 15).fill()
    color("muted").withAlphaComponent(0.13).setFill()
    for x in stride(from: 24, to: 624, by: 16) {
        for y in stride(from: 24, to: 240, by: 16) {
            NSBezierPath(ovalIn: NSRect(x: x - 1, y: y - 1, width: 2, height: 2)).fill()
        }
    }

    // Finder draws the two draggable icons 216 points from the top.
    let center = NSPoint(x: bounds.midX, y: 144)
    color("selection").setFill()
    NSBezierPath(ovalIn: NSRect(x: center.x - 22, y: center.y - 22, width: 44, height: 44)).fill()
    let arrow = NSBezierPath()
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    arrow.lineWidth = 2
    arrow.move(to: NSPoint(x: 311, y: 144))
    arrow.line(to: NSPoint(x: 329, y: 144))
    arrow.move(to: NSPoint(x: 322, y: 151))
    arrow.line(to: NSPoint(x: 329, y: 144))
    arrow.line(to: NSPoint(x: 322, y: 137))
    color("blue").setStroke()
    arrow.stroke()
    NSGraphicsContext.restoreGraphicsState()
    let filename = scale == 1 ? "dist/installer.png" : "dist/installer@2x.png"
    try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: filename))
}
