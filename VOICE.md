# Voice input

Sorolla uses [Apple SpeechAnalyzer](https://developer.apple.com/videos/play/wwdc2025/277/) on macOS 26 or newer. Audio recognition runs locally and requires an installed language model. You can dictate and transcribe files before connecting a chat provider.

- **Dictate a message.** Choose the microphone in the chat composer. Grant microphone access when prompted. Speak, then choose the checkmark to finish and append the transcript to your draft. Select × or press Escape to discard the current recording. Dictation finishes automatically after four minutes.
- **Transcribe a local recording.** Choose **Chat tools → Transcribe audio**. Select a WAV, AIFF, CAF, MP3 or M4A file up to ten minutes and 100 MB. The available codecs depend on macOS. This path does not request microphone access.
- **Pick a language.** Choose **Chat tools → Voice language**. The default uses your first preferred macOS language. Choose English or Spanish explicitly when it differs from the recording. If the language is unavailable, check **System Settings → Keyboard → Dictation** and install a supported language. Sorolla uses the local speech transcription model first, then the local Dictation model for that language. The app does not download speech models.

Review the transcript before sending. Sorolla keeps no recording and leaves source files unchanged. The text becomes part of the saved local draft. Choosing **Send** shares that text with the selected chat provider. [Apple explains the distinction between local processing and server-based recognition](https://developer.apple.com/documentation/speech/asking-permission-to-use-speech-recognition).

## Troubleshooting

If Sorolla cannot access your microphone, check **System Settings → Privacy & Security → Microphone**, then quit and reopen the app. Development runs may appear as Electron. If an audio file fails, try exporting it to a standard PCM WAV file and choose the matching language. For clearer results, use a recording with one speaker at a time.

## Developer verification

The build places the Swift helper at `dist/SorollaDictate` and the app bundles it inside `Contents/MacOS`. The app requests microphone permission for explicit microphone input. The Swift helper verifies access before starting an audio tap. Apple SpeechAnalyzer does not need the legacy server speech-recognition authorization.

Run `node --test tests/dictation.test.mjs` to compile the native helper and process speech fixtures generated with macOS `say`. The tests use temporary audio files and a separate test process for microphone controls. They never open a microphone or show a permission prompt. The synthetic recordings exercise the same audio conversion and recognition code as live capture. A microphone recording still needs manual verification on a Mac with permission granted.
