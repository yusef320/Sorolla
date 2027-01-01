import AppKit

// Lay out the transparent web mark on a sky-blue macOS tile.
let boat = NSImage(contentsOfFile: "design/brand/sailboat.png")!
let side = 1254
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side,
    bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
NSGraphicsContext.current?.imageInterpolation = .high
// Cool blue separates the warm sail from the sky. Lighten the base behind the hull.
let sky = NSColor(srgbRed: 182/255, green: 218/255, blue: 247/255, alpha: 1)
let haze = NSColor(srgbRed: 245/255, green: 251/255, blue: 1, alpha: 1)
NSGradient(starting: sky, ending: haze)!.draw(
    in: NSRect(x: 0, y: 0, width: side, height: side), angle: -90)
// Lift the hull slightly to balance the weight at the bottom of the sail.
boat.draw(in: NSRect(x: 125, y: 151, width: 1004, height: 1004),
          from: .zero, operation: .sourceOver, fraction: 1)
let png = bitmap.representation(using: .png, properties: [:])!
for path in ["assets/Sorolla-art.png", "design/brand/app-icon.png"] {
    try png.write(to: URL(fileURLWithPath: path), options: .atomic)
}
