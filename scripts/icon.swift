import AppKit
let image = NSImage(contentsOfFile: "assets/Sorolla-art.png")!
for size in [16,32,128,256,512] {
 for factor in [1,2] {
 let n = size * factor
 let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:n,pixelsHigh:n,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
 NSGraphicsContext.saveGraphicsState()
 NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
 let k = CGFloat(n)/1024
 // Pixel-align tiny edges. Legacy Finder icon representations otherwise
 // turn the long translucent sides into a visible white fringe.
 let inset = n <= 32 ? (100*k).rounded() : 100*k
 let edge = CGFloat(n)-2*inset
 let rect = NSRect(x:inset,y:inset,width:edge,height:edge)
 let shape = NSBezierPath(roundedRect:rect,xRadius:185*k,yRadius:185*k)
 let shadow = NSShadow()
 shadow.shadowOffset = NSSize(width:0,height:-11*k)
 shadow.shadowBlurRadius = 19*k
 shadow.shadowColor = NSColor.black.withAlphaComponent(0.28)
 NSGraphicsContext.saveGraphicsState()
 shadow.set()
 NSColor.white.setFill()
 shape.fill()
 NSGraphicsContext.restoreGraphicsState()
 shape.addClip()
 NSGraphicsContext.current?.imageInterpolation = .high
 image.draw(in:rect,from:.zero,operation:.sourceOver,fraction:1)
 NSColor.white.withAlphaComponent(0.33).setStroke()
 shape.lineWidth = 6*k
 shape.stroke()
 NSGraphicsContext.restoreGraphicsState()
 let suffix = factor == 1 ? "" : "@2x"
 try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"dist/Sorolla.iconset/icon_\(size)x\(size)\(suffix).png"))
 }
}
