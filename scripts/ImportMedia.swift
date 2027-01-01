import AVFoundation
import Foundation

// The caller supplies one bounded, private copy in the working directory.
// Never resolve references to other files or to the network.
func localAsset(_ url: URL) -> AVURLAsset {
    AVURLAsset(url: url, options: [
        AVURLAssetReferenceRestrictionsKey: AVAssetReferenceRestrictions.forbidAll.rawValue,
        AVURLAssetPreferPreciseDurationAndTimingKey: true
    ])
}

enum Failure: Int32, Error {
    case invalid = 10, protected, tooLarge, conversion
}

struct Playback: Encodable {
    let format: String
    let duration: Double
    let converted: Bool
}

func checkTrack(_ asset: AVAsset, _ track: AVAssetTrack) async throws -> FourCharCode {
    let isVideo = track.mediaType == .video
    guard let description = try await track.load(.formatDescriptions).first else { throw Failure.invalid }
    if isVideo {
        let size = try await track.load(.naturalSize)
        guard size.width > 0, size.height > 0, size.width <= 8192, size.height <= 8192,
              size.width * size.height <= 36_000_000 else { throw Failure.invalid }
    }
    // Container metadata alone can survive a truncated or corrupt recording.
    let settings: [String: Any] = isVideo
        ? [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
        : [AVFormatIDKey: kAudioFormatLinearPCM]
    let reader = try AVAssetReader(asset: asset)
    let trackOutput = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    guard reader.canAdd(trackOutput) else { throw Failure.invalid }
    let provider = reader.outputProvider(for: trackOutput)
    try reader.start()
    defer { reader.cancelReading() }
    guard try await provider.next() != nil else { throw Failure.invalid }
    return CMFormatDescriptionGetMediaSubType(description)
}

func prepare(_ ext: String) async throws -> Playback {
    let video = ["mp4", "mov", "m4v"].contains(ext)
    guard video || ["mp3", "m4a", "wav"].contains(ext) else { throw Failure.invalid }
    let input = URL(fileURLWithPath: "source." + ext)
    let source = localAsset(input)
    let size = try input.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
    guard size > 0, size <= 300 * 1024 * 1024 else { throw Failure.tooLarge }
    guard try await !source.load(.hasProtectedContent) else { throw Failure.protected }
    let duration = try await source.load(.duration).seconds
    guard duration.isFinite, duration > 0, try await source.load(.isPlayable) else {
        throw Failure.invalid
    }
    let picture = try await source.loadTracks(withMediaType: .video).first
    let sound = try await source.loadTracks(withMediaType: .audio).first
    guard (picture != nil) == video, video || sound != nil else { throw Failure.invalid }
    var compatible = true
    if let picture {
        compatible = try await checkTrack(source, picture) == kCMVideoCodecType_H264
    }
    if let sound {
        let codec = try await checkTrack(source, sound)
        let expected = ext == "mp3" ? kAudioFormatMPEGLayer3 : kAudioFormatMPEG4AAC
        compatible = compatible && codec == expected
    }
    // Base64 consumes 4/3 of the binary size. Leave room for other assets
    // under the editor's 40 MiB per-frame limit.
    let target = 29 * 1024 * 1024
    let review = 60 * 1024 * 1024
    let original = Playback(format: video ? "mp4" : ext, duration: duration, converted: false)
    let canKeep = compatible && ext != "mov" && ext != "wav"
    if canKeep && size <= target { return original }

    let format = video ? "mp4" : "m4a"
    let output = URL(fileURLWithPath: "playback." + format)
    // Remux compatible QuickTime tracks without recompressing. Otherwise
    // produce an H.264/AAC copy, keeping the complete timeline.
    var presets = [AVAssetExportPresetAppleM4A]
    if video {
        presets = [AVAssetExportPreset640x480]
        if duration <= 130 { presets.insert(AVAssetExportPreset1280x720, at: 0) }
        if compatible && size <= target { presets.insert(AVAssetExportPresetPassthrough, at: 0) }
    }
    var tooLarge = false
    for preset in presets {
        guard let session = AVAssetExportSession(asset: source, presetName: preset) else { continue }
        do {
            session.shouldOptimizeForNetworkUse = true
            if video && preset != AVAssetExportPresetPassthrough {
                // AVFoundation can exceed the requested size on VBR sources.
                session.fileLengthLimit = 26 * 1024 * 1024
            }
            try await session.export(to: output, as: video ? .mp4 : .m4a)
            let bytes = try output.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            let seconds = try await localAsset(output).load(.duration).seconds
            guard bytes > 0, seconds.isFinite, seconds > 0, abs(seconds - duration) < 0.25
            else { throw Failure.conversion }
            if bytes > target && preset == AVAssetExportPreset1280x720 {
                try FileManager.default.removeItem(at: output)
                continue
            }
            guard bytes <= review else { tooLarge = true; break }
            if canKeep && bytes >= size { return original }
            return Playback(format: format, duration: seconds, converted: true)
        } catch {
            try? FileManager.default.removeItem(at: output)
        }
    }
    if canKeep && size <= review { return original }
    throw tooLarge || size > review ? Failure.tooLarge : Failure.conversion
}

@main
struct ImportMedia {
    static func main() async {
        do {
            guard CommandLine.arguments.count == 2 else { throw Failure.invalid }
            let result = try await prepare(CommandLine.arguments[1])
            try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(result))
        } catch let failure as Failure {
            exit(failure.rawValue)
        } catch {
            exit(Failure.invalid.rawValue)
        }
    }
}
