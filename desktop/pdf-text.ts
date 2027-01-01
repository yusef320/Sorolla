import { spawn } from 'node:child_process'
import { basename, join } from 'node:path'

const errors: Record<number, string> = {
  10: 'Choose a PDF of 8 MB or less.',
  11: 'Could not read this PDF. Try exporting it again.',
  12: 'Choose an unencrypted PDF.',
  13: 'PDF text exceeds 40,000 characters. Attach a shorter excerpt.',
  14: 'No selectable text found. Run OCR on scanned pages before attaching.',
  15: 'Choose a PDF with no more than 256 pages.',
}

export async function pdfText(data: Uint8Array): Promise<string> {
  if (!(data instanceof Uint8Array) || !data.byteLength) throw Error(errors[11])
  if (data.byteLength > 8 * 1024 * 1024) throw Error(errors[10])
  const helper = join(__dirname, basename(__dirname) === 'dist' ? 'SorollaPDF' : '../../MacOS/SorollaPDF')
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin' },
    })
    const stop = (message: string) => {
      child.kill('SIGKILL')
      reject(Error(message))
    }
    const timer = setTimeout(() => stop('PDF extraction timed out. Try a shorter excerpt.'), 10000)
    let text = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (text.length + chunk.length > 40000) return stop(errors[13])
      text += chunk
    })
    // A parser failure may close stdin early. Preserve the more specific exit status.
    child.stdin.on('error', () => {})
    child.stdout.on('error', () => stop(errors[11]))
    child.on('error', () => {
      clearTimeout(timer)
      reject(Error('PDF reader unavailable. Rebuild or reinstall Sorolla.'))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) reject(Error(errors[code ?? -1] ?? errors[11]))
      else if (!text.trim()) reject(Error(errors[14]))
      else resolve(text)
    })
    child.stdin.end(data)
  })
}
