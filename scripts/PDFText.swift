import Foundation
import PDFKit

// The helper accepts only a byte stream. Exit statuses, never document data or
// parser diagnostics, are translated into user-visible errors by the caller.
enum Failure: Int32 {
    case tooLarge = 10, invalid, encrypted, tooLong, noText, tooManyPages
}

func fail(_ reason: Failure) -> Never {
    exit(reason.rawValue)
}

do {
    var data = Data()
    let limit = 8 * 1024 * 1024
    while let chunk = try FileHandle.standardInput.read(upToCount: 65536), !chunk.isEmpty {
        guard chunk.count <= limit - data.count else { fail(.tooLarge) }
        data.append(chunk)
    }
    guard data.starts(with: "%PDF-".utf8), let pdf = PDFDocument(data: data) else {
        fail(.invalid)
    }
    guard !pdf.isEncrypted && !pdf.isLocked else { fail(.encrypted) }
    guard pdf.pageCount <= 256 else { fail(.tooManyPages) }
    var pages: [String] = []
    var remaining = 40000
    for index in 0..<pdf.pageCount {
        autoreleasepool {
            guard let page = pdf.page(at: index) else { fail(.invalid) }
            guard let text = page.string?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !text.isEmpty else { return }
            remaining -= text.utf16.count + (pages.isEmpty ? 0 : 2)
            guard remaining >= 0 else { fail(.tooLong) }
            pages.append(text)
        }
    }
    guard !pages.isEmpty else { fail(.noText) }
    try FileHandle.standardOutput.write(contentsOf: Data(pages.joined(separator: "\n\n").utf8))
} catch {
    fail(.invalid)
}
