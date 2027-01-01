import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import ImageIO

// The encoder receives bounded JPEGs and a validated numeric score. It never sees
// design markup, credentials, provider output or a user-selected file path.
enum MovieError: Error { case input, picture, encoder }

func readExactly(_ size: Int) throws -> Data {
    var data = Data()
    data.reserveCapacity(size)
    while data.count < size {
        guard let part = try FileHandle.standardInput.read(upToCount: size - data.count),
              !part.isEmpty else { throw MovieError.input }
        data.append(part)
    }
    return data
}

func nextPicture(pool: CVPixelBufferPool, width: Int, height: Int) throws -> CVPixelBuffer {
    let length = try readExactly(4).reduce(0) { ($0 << 8) | Int($1) }
    guard length > 4, length <= 8 * 1024 * 1024 else { throw MovieError.input }
    let jpeg = try readExactly(length)
    guard jpeg.starts(with: [0xff, 0xd8, 0xff]),
          let source = CGImageSourceCreateWithData(jpeg as CFData, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          image.width == width, image.height == height else { throw MovieError.picture }

    var allocation: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &allocation) == kCVReturnSuccess,
          let buffer = allocation,
          CVPixelBufferLockBaseAddress(buffer, []) == kCVReturnSuccess else { throw MovieError.picture }
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    let bitmap = CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue
    guard CVPixelBufferGetWidth(buffer) == width, CVPixelBufferGetHeight(buffer) == height,
          let space = CGColorSpace(name: CGColorSpace.sRGB),
          let bytes = CVPixelBufferGetBaseAddress(buffer),
          let context = CGContext(data: bytes, width: width, height: height, bitsPerComponent: 8,
                                  bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
                                  space: space, bitmapInfo: bitmap)
    else { throw MovieError.picture }
    context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
    return buffer
}

// Exactly 2,000 mono PCM samples per captured frame. Interleave the inputs so
// neither track can fill the writer queue while waiting on the other one.
struct Layer: Decodable {
    enum Wave: String, Decodable { case sine, triangle, saw, square, noise }
    let wave: Wave
    let notes: [[Double]]
    let attack: Double
    let release: Double
}

// Mix independent oscillators once, then stream the samples with the picture.
// One bounded 30-second mono buffer occupies under 6 MB.
func synthesize(_ layers: [Layer], count: Int) throws -> [Float] {
    guard layers.count <= 24 else { throw MovieError.input }
    var pcm = [Float](repeating: 0, count: count)
    var budget = 480 * 48000
    var noise: UInt32 = 1
    for layer in layers {
        guard layer.notes.count <= 512, layer.attack > 0, layer.release > 0 else { throw MovieError.input }
        for note in layer.notes {
            guard note.count == 5, (0...30).contains(note[0]), (0...30).contains(note[1]),
                  (10...18000).contains(note[2]), (0...1).contains(note[3]),
                  (10...18000).contains(note[4]) else { throw MovieError.input }
            let start = Int(note[0] * 48000)
            let length = min(count - start, Int(note[1] * 48000))
            if length <= 0 { continue }
            budget -= length
            guard budget >= 0 else { throw MovieError.input }
            let attack = layer.attack * 48000, release = layer.release * 48000
            let slide = (note[4] - note[2]) / Double(length)
            var phase = 0.0, filtered = 0.0
            for i in 0..<length {
                let step = (note[2] + slide * Double(i)) / 48000
                let sample: Double
                switch layer.wave {
                case .sine: sample = sin(2 * Double.pi * phase)
                case .triangle: sample = 1 - 4 * abs(phase - 0.5)
                case .saw: sample = phase * 2 - 1 - edge(phase, step)
                case .square:
                    let shifted = phase < 0.5 ? phase + 0.5 : phase - 0.5
                    sample = (phase < 0.5 ? 1 : -1) + edge(phase, step) - edge(shifted, step)
                case .noise:
                    // Deterministic noise with a sweepable low-pass cutoff.
                    noise = noise &* 1664525 &+ 1013904223
                    let white = Double(Int32(bitPattern: noise)) / 2147483648
                    filtered += (white - filtered) * (1 - exp(-2 * Double.pi * step))
                    sample = filtered
                }
                let env = min(1, Double(i) / attack, Double(length - i) / release)
                pcm[start + i] += Float(note[3] * env * sample)
                phase += step
                if phase >= 1 { phase -= 1 }
            }
        }
    }
    return pcm
}

// Polynomial correction at saw and square wave discontinuities reduces aliasing.
func edge(_ phase: Double, _ step: Double) -> Double {
    if phase < step {
        let x = phase / step - 1
        return -x * x
    }
    if phase > 1 - step {
        let x = (phase - 1) / step + 1
        return x * x
    }
    return 0
}

struct Composition: Decodable {
    let layers: [Layer]?
}

struct Score: Decodable {
    let style: String
    let bpm: Int
    let melody: [Int]
    let hits: [Double]
}

final class Soundtrack {
    let rate = 48000.0
    let format = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000,
        AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 96000
    ])
    let score: Score?
    let pcmMix: [Float]
    let tones: [Double]
    let beat: Double
    let end: Double

    init?(frames: Int) throws {
        guard let data = FileManager.default.contents(atPath: "score.json") else { return nil }
        end = Double(frames) / 24
        if let layers = try JSONDecoder().decode(Composition.self, from: data).layers {
            pcmMix = try synthesize(layers, count: frames * 2000)
            score = nil
            tones = []
            beat = 0
            return
        }
        pcmMix = []
        let s = try JSONDecoder().decode(Score.self, from: data)
        guard (50...180).contains(s.bpm), (s.style == "effects" || !s.melody.isEmpty), s.melody.count <= 64,
              s.melody.allSatisfy({ (36...90).contains($0) }), s.hits.count <= 64
        else { throw MovieError.input }
        score = s
        beat = 60 / Double(s.bpm)
        tones = s.melody.map { 2 * Double.pi * 440 * pow(2, Double($0 - 69) / 12) }
    }

    func legacySample(_ t: Double, score: Score, hits: [Double]) -> Float {
        var mix = 0.0
        if score.style != "effects" {
            let index = Int(t / beat)
            let local = t - Double(index) * beat
            let pulse = score.style == "pulse"
            let cinema = score.style == "cinematic"
            // Overlapping plucks with a decaying overtone and a soft attack.
            for note in max(0, index - 3)...index {
                let dt = t - Double(note) * beat
                let phase = tones[note % tones.count] * dt
                let decay = exp(-(pulse ? 5 : 2) * dt / beat)
                let env = min(1, dt * (pulse ? 180 : 28)) * decay
                mix += 0.23 * env * (sin(phase) + 0.32 * decay * sin(phase * 2.003))
            }
            let bass = tones[(index / 4 * 4) % tones.count] / 4
            let bar = t - Double(index / 4 * 4) * beat
            let sustain = sin(Double.pi * bar / (4 * beat))
            mix += (cinema ? 0.19 : 0.11) * sustain * (sin(bass * bar) + 0.45 * sin(1.5 * bass * bar))
            if pulse {
                mix += 0.29 * exp(-12 * local) * sin(320 * local + 9 * (1 - exp(-45 * local)))
            }
        }
        // Short pitch sweeps mark cuts independently of the beat grid.
        for hit in hits {
            let dt = t - hit
            if dt >= 0 && dt < 0.6 {
                mix += 0.42 * exp(-10 * dt) * sin(300 * dt + 21 * (1 - exp(-53 * dt)))
            }
        }
        return Float(tanh(mix) * min(1, t * 120, (end - t) * 5))
    }

    func append(_ index: Int) throws {
        let start = index * 2000
        let now = Double(start) / rate
        guard let pcm = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 2000),
              let samples = pcm.floatChannelData?[0] else { throw MovieError.encoder }
        pcm.frameLength = 2000
        if let score {
            let hits = score.hits.filter { $0 >= now - 0.6 && $0 < now + 1 / 24.0 }
            for i in 0..<2000 {
                samples[i] = legacySample(Double(start + i) / rate, score: score, hits: hits)
            }
        } else {
            for i in 0..<2000 { samples[i] = tanhf(pcmMix[start + i]) }
        }
        var timing = CMSampleTimingInfo(duration: CMTime(value: 1, timescale: 48000),
            presentationTimeStamp: CMTime(value: Int64(start), timescale: 48000), decodeTimeStamp: .invalid)
        var buffer: CMSampleBuffer?
        guard CMSampleBufferCreate(allocator: nil, dataBuffer: nil, dataReady: false,
            makeDataReadyCallback: nil, refcon: nil, formatDescription: format.formatDescription,
            sampleCount: 2000, sampleTimingEntryCount: 1, sampleTimingArray: &timing,
            sampleSizeEntryCount: 0, sampleSizeArray: nil, sampleBufferOut: &buffer) == noErr,
            let buffer,
            CMSampleBufferSetDataBufferFromAudioBufferList(buffer, blockBufferAllocator: nil,
                blockBufferMemoryAllocator: nil, flags: 0, bufferList: pcm.audioBufferList) == noErr,
            CMSampleBufferSetDataReady(buffer) == noErr, input.append(buffer)
        else { throw MovieError.encoder }
    }
}

func encode() throws {
    let args = CommandLine.arguments
    guard args.count == 4,
          let w = Int(args[1]), let h = Int(args[2]), let count = Int(args[3]),
          (16...1920).contains(w), (16...1920).contains(h), w % 2 == 0, h % 2 == 0,
          min(w, h) <= 1080, (24...720).contains(count) else { throw MovieError.input }
    let fps: Int32 = 24
    let writer = try AVAssetWriter(outputURL: URL(fileURLWithPath: "movie.mp4"), fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let compression: [String: Any] = [
        AVVideoAverageBitRateKey: min(6_200_000, max(350_000, w * h * 4)),
        AVVideoMaxKeyFrameIntervalKey: Int(fps),
        AVVideoExpectedSourceFrameRateKey: Int(fps),
        AVVideoAllowFrameReorderingKey: false
    ]
    let settings: [String: Any] = [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: w, AVVideoHeightKey: h,
        // Avoid platform-specific SD color defaults on smaller artboards.
        AVVideoColorPropertiesKey: [
            AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
            AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
            AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
        ],
        AVVideoCompressionPropertiesKey: compression
    ]
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
    input.expectsMediaDataInRealTime = false
    let attributes: [String: Any] = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
        kCVPixelBufferCGImageCompatibilityKey as String: true,
        kCVPixelBufferCGBitmapContextCompatibilityKey as String: true
    ]
    let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input,
                                                       sourcePixelBufferAttributes: attributes)
    guard writer.canAdd(input) else { throw MovieError.encoder }
    writer.add(input)
    let sound = try Soundtrack(frames: count)
    if let sound {
        guard writer.canAdd(sound.input) else { throw MovieError.encoder }
        writer.add(sound.input)
    }
    guard writer.startWriting() else { throw MovieError.encoder }
    writer.startSession(atSourceTime: .zero)
    guard let pool = adapter.pixelBufferPool else { throw MovieError.encoder }

    // AAC and H.264 apply back pressure independently. Waiting for both
    // inputs before each frame can stall after a few seconds.
    let audioFinished = DispatchSemaphore(value: 0)
    if let sound {
        DispatchQueue.global(qos: .userInitiated).async {
            for index in 0..<count {
                while !sound.input.isReadyForMoreMediaData {
                    guard writer.status == .writing else { return }
                    Thread.sleep(forTimeInterval: 0.003)
                }
                do { try autoreleasepool { try sound.append(index) } }
                catch { exit(1) }
            }
            sound.input.markAsFinished()
            audioFinished.signal()
        }
    }

    for index in 0..<count {
        try autoreleasepool {
            let frame = try nextPicture(pool: pool, width: w, height: h)
            let deadline = ProcessInfo.processInfo.systemUptime + 15
            while !input.isReadyForMoreMediaData {
                guard writer.status == .writing, ProcessInfo.processInfo.systemUptime < deadline
                else { throw MovieError.encoder }
                Thread.sleep(forTimeInterval: 0.003)
            }
            let timestamp = CMTime(value: Int64(index), timescale: fps)
            guard adapter.append(frame, withPresentationTime: timestamp) else { throw MovieError.encoder }
        }
    }
    input.markAsFinished()
    if sound != nil && audioFinished.wait(timeout: .now() + 15) != .success {
        throw MovieError.encoder
    }
    writer.endSession(atSourceTime: CMTime(value: Int64(count), timescale: fps))
    let complete = DispatchSemaphore(value: 0)
    writer.finishWriting { complete.signal() }
    guard complete.wait(timeout: .now() + 60) == .success, writer.status == .completed
    else { throw MovieError.encoder }
}

do {
    try encode()
} catch {
    exit(1)
}
