@preconcurrency import AVFoundation
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

// All inputs are snapshots created by Sorolla in a private working directory.
// The manifest contains only values and format choices, never external URLs.
struct Plan: Decodable {
    struct Layer: Decodable {
        let start: Double
        let trim: Double
        let duration: Double
        let volume: Float
        let mp3: Bool
    }
    struct Span: Decodable {
        let start: Double
        let end: Double
    }
    struct Recolor: Decodable {
        struct Region: Decodable {
            let x, y, w, h: Double
        }
        let from, to: String
        let start, end, tolerance: Double?
        let region: Region?
    }
    struct Clip: Decodable {
        let file: String
        let start: Double
        let trim: Double
        let duration: Double
    }
    struct SourceAudio: Decodable {
        let start: Double
        let trim: Double
        let duration: Double
        let volume: Float
    }
    struct Adjust: Decodable {
        let brightness: Double
        let contrast: Double
        let saturation: Double
        let exposure: Double
    }
    let volume: Float
    let clips: [Clip]?
    let sourceAudio: [SourceAudio]?
    let adjust: Adjust?
    let layers: [Layer]
    let captions: [Span]
    enum Track: String, Decodable { case audio, video }
    let track: Track?
    let keep: [Span]?
    let recolor: [Recolor]?
    struct Output: Decodable {
        enum Format: String, Decodable { case mp4, mov, gif, m4a, wav }
        enum Codec: String, Decodable { case h264, hevc, prores }
        let format: Format
        let codec: Codec?
        let side, fps: Double?
        let bits: Double
    }
    let output: Output?
}

enum Failure: Int32, Error { case movie = 10, audio, caption, render, edit, limit, silent, length }

func asset(_ name: String) -> AVURLAsset {
    AVURLAsset(url: URL(fileURLWithPath: name), options: [
        AVURLAssetReferenceRestrictionsKey: AVAssetReferenceRestrictions.forbidAll.rawValue,
        AVURLAssetPreferPreciseDurationAndTimingKey: true
    ])
}

func time(_ seconds: Double) -> CMTime {
    CMTime(seconds: seconds, preferredTimescale: 60_000)
}

// Compute the lookup table once per requested change, never per frame. Color
// matching works in display sRGB (the same space as the editor's hex values).
private struct HSL {
    let hue, saturation, lightness, chroma: Double
    typealias RGB = SIMD3<Double>

    init(_ rgb: RGB) {
        let high = rgb.max(), low = rgb.min()
        chroma = high - low
        lightness = (high + low) / 2
        saturation = chroma == 0 ? 0 : chroma / (1 - abs(2 * lightness - 1))
        if chroma == 0 { hue = 0 }
        else if high == rgb.x { hue = 60 * (rgb.y - rgb.z) / chroma }
        else if high == rgb.y { hue = 60 * (2 + (rgb.z - rgb.x) / chroma) }
        else { hue = 60 * (4 + (rgb.x - rgb.y) / chroma) }
    }

    init(_ hex: String) throws {
        guard hex.count == 7, hex.first == "#", let n = UInt32(hex.dropFirst(), radix: 16)
        else { throw Failure.edit }
        self.init(RGB(Double(n >> 16), Double((n >> 8) & 255), Double(n & 255)) / 255)
    }

    static func rgb(_ h: Double, _ s: Double, _ l: Double) -> RGB {
        let depth = s * min(l, 1 - l)
        func channel(_ shift: Double) -> Double {
            let k = (shift + 12 + h / 30).truncatingRemainder(dividingBy: 12)
            return l - depth * max(-1, min(1, k - 3, 9 - k))
        }
        return RGB(channel(0), channel(8), channel(4))
    }
}

private func smooth(_ value: Double) -> Double {
    let x = min(1, max(0, value))
    return x * x * (3 - 2 * x)
}

private struct Tint {
    static let dimension = 33
    let cube: Data
    let start, end: Double
    let region: Plan.Recolor.Region?

    init(_ edit: Plan.Recolor, duration: Double) throws {
        let source = try HSL(edit.from), target = try HSL(edit.to)
        let radius = edit.tolerance ?? 22
        start = edit.start ?? 0
        end = edit.end ?? duration
        region = edit.region
        guard (5...65).contains(radius), start >= 0, start < duration, end > start, end <= duration + 0.05
        else { throw Failure.edit }
        if let region {
            guard region.x >= 0, region.y >= 0, region.w > 0, region.h > 0,
                  region.x + region.w <= 1, region.y + region.h <= 1 else { throw Failure.edit }
        }
        let n = Self.dimension
        var table = [SIMD4<Float>]()
        table.reserveCapacity(n * n * n)
        for b in 0..<n {
            for g in 0..<n {
                for r in 0..<n {
                    let pixel = HSL.RGB(Double(r), Double(g), Double(b)) / Double(n - 1)
                    let color = HSL(pixel)
                    let delta = abs(color.hue - source.hue)
                    let weight: Double
                    if source.chroma < 0.09 {
                        weight = smooth(1 - abs(color.lightness - source.lightness) * 90 / radius)
                            * smooth((0.16 - color.chroma) / 0.1)
                    } else {
                        // Desaturate the mask near grays to leave the hardware,
                        // neutral backdrop and specular reflections untouched.
                        weight = smooth((radius - min(delta, 360 - delta)) / (radius * 0.48))
                            * smooth((color.chroma - 0.075) / min(0.18, source.chroma * 0.5))
                    }
                    var result = pixel
                    if weight > 0 {
                        let saturation = min(1, target.saturation * min(1.15,
                            color.saturation / max(0.2, source.saturation)))
                        let light = color.lightness
                        let pivot = min(0.97, max(0.03, source.lightness))
                        // Anchor the new pigment at the sampled color, rolling
                        // highlights up to white and shadows down to black.
                        let value = light < pivot ? target.lightness * light / pivot :
                            target.lightness + (1 - target.lightness) * (light - pivot) / (1 - pivot)
                        let replacement = HSL.rgb(target.hue, saturation, value)
                        result += (replacement - pixel) * weight
                    }
                    table.append(SIMD4<Float>(SIMD3<Float>(result), 1))
                }
            }
        }
        cube = table.withUnsafeBytes { Data($0) }
    }

    func apply(to image: CIImage) -> CIImage {
        let transformed = image.applyingFilter("CILinearToSRGBToneCurve")
            .applyingFilter("CIColorCube", parameters: ["inputCubeDimension": Self.dimension, "inputCubeData": cube])
            .applyingFilter("CISRGBToneCurveToLinear")
        guard let region else { return transformed }
        let rect = image.extent
        let zone = CGRect(x: rect.minX + region.x * rect.width,
                          y: rect.maxY - (region.y + region.h) * rect.height,
                          width: region.w * rect.width, height: region.h * rect.height)
        let mask = CIImage(color: .white).cropped(to: zone).composited(over: CIImage(color: .black))
            .applyingGaussianBlur(sigma: min(6, min(zone.width, zone.height) * 0.025))
        return transformed.applyingFilter("CIBlendWithMask", parameters: [
            kCIInputBackgroundImageKey: image, kCIInputMaskImageKey: mask
        ]).cropped(to: rect)
    }
}

// A chosen format goes through a reader and writer, which allow an exact
// size, frame rate and bitrate and report how far the encoder has come.
private struct Encoder {
    let output: Plan.Output
    let composition: AVComposition
    let mix: AVAudioMix?
    let picture: AVVideoComposition?
    let duration: CMTime

    private func report(_ at: CMTime) {
        let step = Int(100 * at.seconds / duration.seconds)
        guard at.seconds.isFinite, step > Self.reported else { return }
        Self.reported = step
        print("progress \(Double(min(100, step)) / 100)")
        fflush(stdout)
    }
    nonisolated(unsafe) private static var reported = 0

    // Never enlarge the picture. Encoders need even dimensions.
    private func size(of picture: CGSize) -> CGSize {
        var scale = min(1, (output.side ?? .infinity) / min(picture.width, picture.height))
        if output.codec == .h264 { scale = min(scale, 4096 / max(picture.width, picture.height)) }
        func even(_ n: Double) -> Double { max(2, (n * scale / 2).rounded() * 2) }
        return CGSize(width: even(picture.width), height: even(picture.height))
    }

    private func frames() throws -> (AVMutableVideoComposition, AVAssetReaderVideoCompositionOutput) {
        guard let picture, let timed = picture.mutableCopy() as? AVMutableVideoComposition else { throw Failure.render }
        if let fps = output.fps {
            // A filter composition follows the source track until it is unset.
            timed.sourceTrackIDForFrameTiming = kCMPersistentTrackID_Invalid
            timed.frameDuration = CMTime(value: 600, timescale: CMTimeScale(fps * 600))
        }
        timed.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
        timed.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
        timed.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        let format = output.format == .gif ? kCVPixelFormatType_32BGRA
            : output.codec == .prores ? kCVPixelFormatType_422YpCbCr10BiPlanarVideoRange
            : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        let frames = AVAssetReaderVideoCompositionOutput(
            videoTracks: composition.tracks(withMediaType: .video),
            videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: format])
        frames.videoComposition = timed
        frames.alwaysCopiesSampleData = false
        return (timed, frames)
    }

    func gif(to url: URL) throws {
        let reader = try AVAssetReader(asset: composition)
        reader.timeRange = CMTimeRange(start: .zero, duration: duration)
        let (timed, frames) = try frames()
        let target = size(of: timed.renderSize), fps = output.fps ?? 15
        guard target.width * target.height * duration.seconds * fps <= 242_000_000 else { throw Failure.length }
        reader.add(frames)
        guard reader.startReading(),
              let file = CGImageDestinationCreateWithURL(url as CFURL, UTType.gif.identifier as CFString, 0, nil)
        else { throw Failure.render }
        CGImageDestinationSetProperties(file, [
            kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]
        ] as CFDictionary)
        let context = CIContext(), space = CGColorSpace(name: CGColorSpace.sRGB)!
        var count = 0
        while let sample = frames.copyNextSampleBuffer() {
            try autoreleasepool {
                guard let buffer = CMSampleBufferGetImageBuffer(sample) else { return }
                // Players show video levels as sRGB. Converting them would wash
                // out the GIF next to the same clip.
                let image = CIImage(cvPixelBuffer: buffer, options: [.colorSpace: space])
                let scaled = image.applyingFilter("CILanczosScaleTransform", parameters: [
                    kCIInputScaleKey: target.height / image.extent.height,
                    kCIInputAspectRatioKey: (target.width / image.extent.width) / (target.height / image.extent.height)
                ])
                guard let still = context.createCGImage(scaled, from: CGRect(origin: .zero, size: target),
                                                        format: .RGBA8, colorSpace: space) else { throw Failure.render }
                // GIF delays are whole hundredths. Spread the remainder so the
                // clip keeps its length at 15 frames per second.
                let delay = ((Double(count + 1) * 100 / fps).rounded() - (Double(count) * 100 / fps).rounded()) / 100
                CGImageDestinationAddImage(file, still, [
                    kCGImagePropertyGIFDictionary: [
                        kCGImagePropertyGIFDelayTime: delay, kCGImagePropertyGIFUnclampedDelayTime: delay
                    ]
                ] as CFDictionary)
                count += 1
                report(CMTimeMultiplyByFloat64(CMSampleBufferGetPresentationTimeStamp(sample), multiplier: 0.9))
            }
        }
        guard reader.status == .completed, count > 0, CGImageDestinationFinalize(file) else { throw Failure.render }
        // ImageIO can label the file GIF87a, a version without delays or loops.
        let header = try FileHandle(forUpdating: url)
        try header.seek(toOffset: 0)
        try header.write(contentsOf: Data("GIF89a".utf8))
        try header.close()
    }

    func movie(to url: URL) async throws {
        let reader = try AVAssetReader(asset: composition)
        reader.timeRange = CMTimeRange(start: .zero, duration: duration)
        let type: AVFileType = switch output.format {
        case .mov: .mov
        case .m4a: .m4a
        case .wav: .wav
        default: .mp4
        }
        let writer = try AVAssetWriter(url: url, fileType: type)
        writer.shouldOptimizeForNetworkUse = output.format != .wav
        var pairs = [(AVAssetReaderOutput, AVAssetWriterInput)]()
        if output.format == .mp4 || output.format == .mov {
            let (timed, frames) = try frames()
            let target = size(of: timed.renderSize)
            var settings: [String: Any] = [
                AVVideoWidthKey: Int(target.width), AVVideoHeightKey: Int(target.height),
                AVVideoScalingModeKey: AVVideoScalingModeResize,
                AVVideoColorPropertiesKey: [
                    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
                ]
            ]
            if output.codec == .prores {
                settings[AVVideoCodecKey] = AVVideoCodecType.proRes422
            } else {
                settings[AVVideoCodecKey] = output.codec == .hevc ? AVVideoCodecType.hevc : .h264
                settings[AVVideoCompressionPropertiesKey] = [
                    AVVideoAverageBitRateKey: max(200_000, Int(target.width * target.height * 30 * output.bits)),
                    AVVideoMaxKeyFrameIntervalDurationKey: 2
                ]
            }
            guard writer.canApply(outputSettings: settings, forMediaType: .video) else { throw Failure.render }
            pairs.append((frames, AVAssetWriterInput(mediaType: .video, outputSettings: settings)))
        }
        let tracks = composition.tracks(withMediaType: .audio)
        if !tracks.isEmpty {
            let pcm: [String: Any] = [
                AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 2,
                AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false,
                AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false
            ]
            let sound = AVAssetReaderAudioMixOutput(audioTracks: tracks, audioSettings: pcm)
            sound.audioMix = mix
            sound.alwaysCopiesSampleData = false
            let raw = output.format == .wav || output.codec == .prores
            pairs.append((sound, AVAssetWriterInput(mediaType: .audio, outputSettings: raw ? pcm : [
                AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48_000,
                AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 256_000
            ])))
        }
        for (samples, input) in pairs {
            input.expectsMediaDataInRealTime = false
            guard reader.canAdd(samples), writer.canAdd(input) else { throw Failure.render }
            reader.add(samples)
            writer.add(input)
        }
        guard writer.startWriting(), reader.startReading() else { throw Failure.render }
        writer.startSession(atSourceTime: .zero)
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            let group = DispatchGroup()
            for (index, pair) in pairs.enumerated() {
                group.enter()
                // Each track is only ever touched on its own serial queue.
                nonisolated(unsafe) let (samples, input) = pair
                nonisolated(unsafe) let (source, target) = (reader, writer)
                nonisolated(unsafe) var finished = false
                input.requestMediaDataWhenReady(on: DispatchQueue(label: "sorolla.export.\(index)")) {
                    while !finished, input.isReadyForMoreMediaData {
                        if let sample = samples.copyNextSampleBuffer(), input.append(sample) {
                            if index == 0 { report(CMSampleBufferGetPresentationTimeStamp(sample)) }
                            continue
                        }
                        // A failed writer never becomes ready for the other track.
                        if target.status == .failed || source.status == .failed { exit(Failure.render.rawValue) }
                        finished = true
                        input.markAsFinished()
                        group.leave()
                    }
                }
            }
            group.notify(queue: .global()) { done.resume() }
        }
        guard reader.status == .completed else { throw Failure.render }
        writer.endSession(atSourceTime: duration)
        await writer.finishWriting()
        guard writer.status == .completed else { throw Failure.render }
    }
}

// Remove gaps from back to front so every time in the edit list refers to
// the original media. Removing them from the composition cuts sound in sync.
private struct Cuts {
    let duration: CMTime
    let pieces: [(output: Double, offset: Double)]

    init(_ keep: [Plan.Span]?, _ input: AVMutableComposition, duration: CMTime) throws {
        guard let keep else {
            self.duration = duration
            pieces = []
            return
        }
        guard (1...32).contains(keep.count) else { throw Failure.edit }
        var source = CMTime.zero, target = CMTime.zero
        var gaps = [CMTimeRange]()
        var map = [(Double, Double)]()
        for entry in keep {
            let start = time(entry.start), end = min(time(entry.end), duration)
            guard start >= source, end - start >= time(0.05) - time(0.001),
                  entry.end <= duration.seconds + 0.05 else { throw Failure.edit }
            if start > source { gaps.append(CMTimeRange(start: source, end: start)) }
            map.append((target.seconds, (start - target).seconds))
            target = target + (end - start)
            source = end
        }
        if source < duration { gaps.append(CMTimeRange(start: source, end: duration)) }
        for gap in gaps.reversed() { input.removeTimeRange(gap) }
        self.duration = target
        pieces = map
    }

    func original(_ at: Double) -> Double {
        at + (pieces.last { $0.output <= at }?.offset ?? 0)
    }
}

func render(_ plan: Plan) async throws -> Double {
    let source = asset("base.mp4")
    let duration = try await source.load(.duration)
    let composition = AVMutableComposition()
    let editing = plan.keep != nil || plan.recolor != nil
    guard duration.seconds.isFinite, duration.seconds > 0,
          let video = try await source.loadTracks(withMediaType: .video).first,
          let picture = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw Failure.movie }
    if editing {
        let size = try await video.load(.naturalSize)
        guard size.width > 0, size.height > 0, size.width <= 8192, size.height <= 8192,
              size.width * size.height <= 36_000_000, duration.seconds <= 86_400,
              plan.captions.isEmpty, plan.layers.isEmpty, (plan.recolor?.count ?? 0) <= 8 else { throw Failure.edit }
    }
    let range = try await video.load(.timeRange)
    var totalSeconds = duration.seconds
    if let clips = plan.clips, !clips.isEmpty {
        let sorted = clips.sorted { $0.start < $1.start }
        totalSeconds = max(0.1, sorted.map { $0.start + $0.duration }.max() ?? duration.seconds)
        for clip in sorted {
            let clipAsset = clip.file == "base.mp4" ? source : asset(clip.file)
            guard let clipTrack = try await clipAsset.loadTracks(withMediaType: .video).first else {
                throw Failure.movie
            }
            let available = try await clipTrack.load(.timeRange)
            let offset = max(available.start.seconds, clip.trim)
            let count = min(available.end.seconds - offset, clip.duration)
            guard clip.start >= 0, clip.trim >= 0, count > 0 else { throw Failure.movie }
            try picture.insertTimeRange(
                CMTimeRange(start: time(offset), duration: time(count)),
                of: clipTrack,
                at: time(clip.start)
            )
        }
    } else {
        try picture.insertTimeRange(range, of: video, at: range.start)
    }
    picture.preferredTransform = try await video.load(.preferredTransform)
    let totalDuration = time(totalSeconds)
    var inputs = [AVAudioMixInputParameters]()

    func addSound(_ audio: AVAssetTrack, at start: Double, trim: Double,
                  length: Double, volume: Float) async throws {
        let available = try await audio.load(.timeRange)
        let offset = max(available.start.seconds, trim)
        let count = min(available.end.seconds - offset, length, totalSeconds - start)
        guard start >= 0, trim >= 0, count > 0, (0...1).contains(volume),
              let track = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
        else { throw Failure.audio }
        let section = CMTimeRange(start: time(offset), duration: time(count))
        if plan.track == .audio, let spans = plan.keep {
            for span in spans {
                let part = CMTimeRange(start: time(span.start), end: time(span.end)).intersection(section)
                if part.duration > .zero {
                    try track.insertTimeRange(part, of: audio, at: part.start)
                }
            }
        } else {
            try track.insertTimeRange(section, of: audio, at: time(start))
        }
        let parameters = AVMutableAudioMixInputParameters(track: track)
        parameters.setVolume(volume, at: .zero)
        inputs.append(parameters)
    }

    if let sourceBlocks = plan.sourceAudio {
        if let original = try await source.loadTracks(withMediaType: .audio).first {
            for block in sourceBlocks where block.volume > 0 {
                try await addSound(original, at: block.start, trim: block.trim, length: block.duration, volume: block.volume)
            }
        }
    } else if plan.volume > 0, let original = try await source.loadTracks(withMediaType: .audio).first {
        let offset = max(0, try await original.load(.timeRange).start.seconds)
        try await addSound(original, at: offset, trim: offset, length: totalSeconds, volume: plan.volume)
    }
    for (index, layer) in plan.layers.enumerated() {
        let music = asset("audio-\(index)." + (layer.mp3 ? "mp3" : "m4a"))
        guard let sound = try await music.loadTracks(withMediaType: .audio).first else { throw Failure.audio }
        try await addSound(sound, at: layer.start, trim: layer.trim, length: layer.duration, volume: layer.volume)
    }

    if plan.track == .audio && inputs.isEmpty { throw Failure.audio }
    let cuts = try Cuts(plan.track == nil ? plan.keep : nil, composition, duration: totalDuration)
    let visible = plan.track == .video ? plan.keep : nil
    let tints = try (plan.recolor ?? []).map { try Tint($0, duration: totalSeconds) }
    var mix: AVMutableAudioMix?
    if !inputs.isEmpty {
        mix = AVMutableAudioMix()
        mix?.inputParameters = inputs
    }
    let audioOnly = plan.output?.format == .m4a || plan.output?.format == .wav
    if audioOnly && inputs.isEmpty { throw Failure.silent }
    var filtered: AVVideoComposition?
    let hasAdjust = plan.adjust.map {
        abs($0.brightness) > 0.001 || abs($0.contrast - 1) > 0.001 || abs($0.saturation - 1) > 0.001 || abs($0.exposure) > 0.001
    } ?? false
    // Cuts require a fresh picture track even without any color filter. An
    // edit list alone can retain frames before the cut and makes Chromium
    // expose extra time around non-keyframe boundaries.
    if (plan.output != nil && !audioOnly) || editing || !plan.captions.isEmpty || hasAdjust || (plan.clips != nil && !plan.clips!.isEmpty) {
        // Transparent, full-frame snapshots use the same text layout, colors
        // and alignment as the editor. Only blend them inside their time range.
        let layers = try plan.captions.enumerated().map { index, caption in
            guard caption.start >= 0, caption.start < totalSeconds, caption.end > caption.start,
                  let image = CIImage(contentsOf: URL(fileURLWithPath: "caption-\(index).png"))
            else { throw Failure.caption }
            return (caption, image)
        }
        let adjust = hasAdjust ? plan.adjust : nil
        filtered = try await AVVideoComposition(applyingFiltersTo: composition) { request in
            let at = cuts.original(request.compositionTime.seconds)
            var frame = request.sourceImage
            let rect = frame.extent
            if let visible, !visible.contains(where: { at >= $0.start && at < $0.end }) {
                return AVCIImageFilteringResult(resultImage: CIImage(color: .black).cropped(to: rect))
            }
            if let adjust {
                if abs(adjust.exposure) > 0.001 {
                    frame = frame.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: adjust.exposure])
                }
                if abs(adjust.brightness) > 0.001 || abs(adjust.contrast - 1) > 0.001 || abs(adjust.saturation - 1) > 0.001 {
                    frame = frame.applyingFilter("CIColorControls", parameters: [
                        kCIInputBrightnessKey: adjust.brightness,
                        kCIInputContrastKey: adjust.contrast,
                        kCIInputSaturationKey: adjust.saturation
                    ])
                }
            }
            for tint in tints where at >= tint.start && at < tint.end {
                frame = tint.apply(to: frame)
            }
            for (caption, overlay) in layers where at >= caption.start && at < caption.end {
                let scale = CGAffineTransform(scaleX: rect.width / overlay.extent.width,
                                              y: rect.height / overlay.extent.height)
                let position = CGAffineTransform(translationX: rect.minX, y: rect.minY)
                frame = overlay.transformed(by: scale.concatenating(position)).composited(over: frame)
            }
            return AVCIImageFilteringResult(resultImage: frame.cropped(to: rect))
        }
    }
    if let output = plan.output {
        let encoder = Encoder(output: output, composition: composition, mix: mix, picture: filtered, duration: totalDuration)
        let url = URL(fileURLWithPath: "movie." + output.format.rawValue)
        if output.format == .gif {
            try encoder.gif(to: url)
            return totalSeconds
        }
        try await encoder.movie(to: url)
        let result = asset(url.lastPathComponent)
        let seconds = try await result.load(.duration).seconds
        guard seconds.isFinite, seconds > 0, audioOnly || abs(seconds - totalSeconds) < 0.3 else { throw Failure.render }
        return seconds
    }
    guard let session = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetHighestQuality)
    else { throw Failure.render }
    session.audioMix = mix
    session.videoComposition = filtered
    session.shouldOptimizeForNetworkUse = true
    session.timeRange = CMTimeRange(start: .zero, duration: cuts.duration)
    session.fileLengthLimit = (editing ? 58 : 500) * 1024 * 1024
    try await session.export(to: URL(fileURLWithPath: "movie.mp4"), as: .mp4)
    let result = asset("movie.mp4")
    let seconds = try await result.load(.duration).seconds
    guard seconds.isFinite, seconds > 0, abs(seconds - cuts.duration.seconds) < (editing ? 0.08 : 0.3),
          try await !result.loadTracks(withMediaType: .video).isEmpty,
          try await result.loadTracks(withMediaType: .audio).isEmpty == inputs.isEmpty else { throw Failure.render }
    return seconds
}

@main
struct ExportVideo {
    static func main() async {
        do {
            let input = try Data(contentsOf: URL(fileURLWithPath: "mix.json"))
            let plan = try JSONDecoder().decode(Plan.self, from: input)
            guard plan.layers.count <= 8, plan.captions.count <= 24 else { throw Failure.render }
            print(try await render(plan))
        } catch let failure as Failure {
            exit(failure.rawValue)
        } catch {
            exit(Failure.render.rawValue)
        }
    }
}
