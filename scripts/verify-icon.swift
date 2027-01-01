import Foundation
import CoreGraphics
import ImageIO

func pixels(_ url: URL, _ size: Int) -> [UInt8] {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          image.width == size, image.height == size
    else { fatalError("Unexpected icon size for \(url.lastPathComponent)") }
    var data = [UInt8](repeating: 0, count: size*size*4)
    data.withUnsafeMutableBytes { raw in
        let bitmap = CGContext(data: raw.baseAddress, width: size, height: size, bitsPerComponent: 8,
                               bytesPerRow: size*4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                               bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        bitmap.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
    }
    return data
}

let directories = CommandLine.arguments.dropFirst().map { URL(fileURLWithPath: $0) }
for size in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let suffix = scale == 2 ? "@2x" : ""
        let name = "icon_\(size)x\(size)\(suffix).png"
        let samples = directories.map { pixels($0.appendingPathComponent(name), size * scale) }
        // Sample the blue margin, clear of the sailboat and rounded corners.
        let n = size * scale
        if n >= 64 {
            for x in [n / 5, n * 4 / 5] {
                let offset = (n / 2 * n + x) * 4
                let rgb = samples[1][offset..<(offset + 3)].map(Int.init)
                let expected = [214, 235, 251] // Sky gradient at mid-height.
                precondition(samples[1][offset + 3] == 255 &&
                             zip(rgb, expected).allSatisfy { abs($0 - $1) <= 5 },
                             "Unexpected sky background in \(name): \(rgb)")
            }
        }
        let diff = zip(samples[0], samples[1]).reduce(0) { $0 + abs(Int($1.0)-Int($1.1)) }
        let mean = Double(diff) / Double(samples[0].count)
        // iconutil uses legacy representations at 16 and 32 points at 1x.
        // Those resample edge alpha. Other representations are lossless.
        let tolerance = scale == 1 && size <= 32 ? 4.0 : 0.0
        precondition(mean <= tolerance, "Mismatched artwork for \(name)")
    }
}
