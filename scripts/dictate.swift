@preconcurrency import AVFoundation
import Foundation
import Speech

private struct VoiceError: LocalizedError {
  let errorDescription: String?
  init(_ text: String) { errorDescription = text }
}

// The pipe carries only UTF-8 transcripts and errors. The host never receives audio samples.
private func send(_ event: String, _ text: String) {
  guard var row = try? JSONSerialization.data(withJSONObject: ["event": event, "text": text]) else {
    return
  }
  row.append(0x0A)
  FileHandle.standardOutput.write(row)
}

@available(macOS 26, *)
private final class Samples: @unchecked Sendable {
  private let converter: AVAudioConverter
  private let output: AVAudioFormat

  init(from format: AVAudioFormat, to output: AVAudioFormat) throws {
    guard (1...32).contains(format.channelCount), (1000...768000).contains(format.sampleRate),
      let converter = AVAudioConverter(from: format, to: output)
    else {
      throw VoiceError("Unsupported audio input. Try a different microphone or a WAV file.")
    }
    self.converter = converter
    self.output = output
    converter.primeMethod = .none
  }

  // Called serially by a single tap or file reader. Each sample batch gets its
  // own buffer because AVAudioEngine may reuse its storage after the callback.
  func convert(_ buffer: AVAudioPCMBuffer) throws -> AnalyzerInput? {
    guard buffer.format == converter.inputFormat else {
      throw VoiceError("The audio device changed. Start dictation again.")
    }
    let count = ceil(Double(buffer.frameLength) * output.sampleRate / buffer.format.sampleRate)
    guard
      let converted = AVAudioPCMBuffer(
        pcmFormat: output, frameCapacity: AVAudioFrameCount(count + 128))
    else {
      throw VoiceError("Could not allocate an audio buffer.")
    }
    var error: NSError?
    var used = false
    let status = converter.convert(to: converted, error: &error) { _, flag in
      if used {
        flag.pointee = .noDataNow
        return nil
      }
      used = true
      flag.pointee = .haveData
      return buffer
    }
    guard status != .error else {
      throw VoiceError("Could not convert this audio. Try a WAV file.")
    }
    return converted.frameLength > 0 ? AnalyzerInput(buffer: converted) : nil
  }
}

@available(macOS 26, *)
private func microphone(_ analyzer: SpeechAnalyzer, format: AVAudioFormat) async throws -> CMTime? {
  guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
    throw VoiceError(
      "Allow Sorolla in System Settings → Privacy & Security → Microphone, then reopen Sorolla.")
  }
  let engine = AVAudioEngine()
  let node = engine.inputNode
  let source = node.outputFormat(forBus: 0)
  let converter = try Samples(from: source, to: format)
  let (stream, pipe) = AsyncThrowingStream<AnalyzerInput, Error>.makeStream(
    bufferingPolicy: .bufferingOldest(128))
  let append: @Sendable (AVAudioPCMBuffer) -> Void = { buffer in
    do {
      if let sample = try converter.convert(buffer), case .dropped = pipe.yield(sample) {
        pipe.finish(throwing: VoiceError("Audio processing fell behind. Try a shorter recording."))
      }
    } catch { pipe.finish(throwing: error) }
  }
  #if compiler(>=6.4)
    if #available(macOS 27, *) {
      try node.installAudioTap(onBus: 0, bufferSize: 4096, format: source) { buffer, _ in
        append(AVAudioPCMBuffer(copying: buffer))
      }
    } else {
      node.installTap(onBus: 0, bufferSize: 4096, format: source) { buffer, _ in append(buffer) }
    }
  #else
    node.installTap(onBus: 0, bufferSize: 4096, format: source) { buffer, _ in append(buffer) }
  #endif
  defer {
    engine.stop()
    node.removeTap(onBus: 0)
    pipe.finish()
  }
  engine.prepare()
  try engine.start()
  send("ready", "")
  // A closed parent pipe must not leave the microphone running.
  DispatchQueue.global().async {
    if readLine() == "finish" { pipe.finish() } else { exit(2) }
  }
  return try await analyzer.analyzeSequence(stream)
}

@available(macOS 26, *)
private func audioFile(_ file: AVAudioFile, _ analyzer: SpeechAnalyzer, format: AVAudioFormat)
  async throws -> CMTime?
{
  let converter = try Samples(from: file.processingFormat, to: format)
  let sequence = AsyncThrowingStream<AnalyzerInput, Error>(unfolding: {
    while file.framePosition < file.length {
      guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 8192)
      else {
        throw VoiceError("Could not allocate an audio buffer.")
      }
      try file.read(into: buffer)
      if buffer.frameLength == 0 { return nil }
      if let sample = try converter.convert(buffer) { return sample }
    }
    return nil
  })
  return try await analyzer.analyzeSequence(sequence)
}

@available(macOS 26, *)
private func recognize<M: SpeechModule>(
  _ module: M, file: AVAudioFile?,
  extract: @escaping @Sendable (M.Result) -> AttributedString
) async throws -> String {
  let modules: [any SpeechModule] = [module]
  guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: modules) else {
    throw VoiceError("No compatible on-device speech model is available for this language.")
  }
  let analyzer = SpeechAnalyzer(modules: modules)
  try await analyzer.prepareToAnalyze(in: format)
  let results = Task {
    var final = ""
    var lastUpdate = Date.distantPast
    for try await part in module.results {
      let phrase = String(extract(part).characters)
      let current = final + phrase
      if part.isFinal { final = current }
      if Date().timeIntervalSince(lastUpdate) > 0.1 {
        send("partial", current.trimmingCharacters(in: .whitespacesAndNewlines))
        lastUpdate = Date()
      }
    }
    return final.trimmingCharacters(in: .whitespacesAndNewlines)
  }
  do {
    let end: CMTime?
    if let file {
      end = try await audioFile(file, analyzer, format: format)
    } else {
      end = try await microphone(analyzer, format: format)
    }
    guard let end else { throw VoiceError("No audio was received. Try again.") }
    try await analyzer.finalizeAndFinish(through: end)
    return try await results.value
  } catch {
    results.cancel()
    await analyzer.cancelAndFinishNow()
    throw error
  }
}

@available(macOS 26, *)
private func transcribe(_ args: [String]) async throws -> String {
  let file: AVAudioFile?
  if args.first == "--file", args.count == 3 {
    guard let input = try? AVAudioFile(forReading: URL(fileURLWithPath: args[1])), input.length > 0
    else {
      throw VoiceError("Could not read the audio file. Try a WAV, AIFF, MP3 or M4A recording.")
    }
    guard input.processingFormat.sampleRate > 0,
      Double(input.length) / input.processingFormat.sampleRate <= 600
    else {
      throw VoiceError("Choose an audio file up to 10 minutes long.")
    }
    file = input
  } else if args.first == "--mic", args.count == 2 {
    file = nil
  } else {
    throw VoiceError("Choose a local audio file or start dictation in Sorolla.")
  }

  let language = args.last ?? ""
  let preferred =
    language.isEmpty ? Locale.preferredLanguages.first ?? Locale.current.identifier : language
  let requested = Locale(identifier: preferred)
  // The installed locale lists also include shared system models available to
  // this process. No asset installation or speech server calls are requested.
  if SpeechTranscriber.isAvailable,
    let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested)
  {
    let module = SpeechTranscriber(
      locale: locale, preset: file == nil ? .progressiveTranscription : .transcription)
    if await SpeechTranscriber.installedLocales.contains(locale) {
      return try await recognize(module, file: file) { $0.text }
    }
  }
  if let locale = await DictationTranscriber.supportedLocale(equivalentTo: requested) {
    let module = DictationTranscriber(
      locale: locale, preset: file == nil ? .progressiveLongDictation : .longDictation)
    if await DictationTranscriber.installedLocales.contains(locale) {
      return try await recognize(module, file: file) { $0.text }
    }
  }
  throw VoiceError(
    "No local speech model for \(preferred). Set up this language in System Settings → Keyboard → Dictation, then try again."
  )
}

@main
private struct SorollaDictate {
  static func main() async {
    guard #available(macOS 26, *) else {
      send("error", "On-device transcription requires macOS 26 or newer.")
      exit(1)
    }
    do {
      let text = try await transcribe(Array(CommandLine.arguments.dropFirst()))
      guard !text.isEmpty else {
        throw VoiceError("No speech detected. Check the language and try again.")
      }
      send("final", text)
    } catch {
      send("error", error.localizedDescription)
      exit(1)
    }
  }
}
