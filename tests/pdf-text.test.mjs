import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { PDFDocument } from 'pdf-lib'

test(
  'PDFKit extracts only bounded local attachment text',
  { skip: process.platform !== 'darwin' },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'sorolla-pdf-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const folder = join(root, 'dist')
    mkdirSync(folder)
    const binary = join(folder, 'SorollaPDF')
    execFileSync('swiftc', ['scripts/PDFText.swift', '-o', binary])
    const adapter = join(folder, 'reader.cjs')
    await build({
      entryPoints: ['desktop/pdf-text.ts'],
      platform: 'node',
      bundle: true,
      outfile: adapter,
    })
    const require = createRequire(import.meta.url)
    const { pdfText } = require(adapter)
    const pdf = await PDFDocument.create()
    pdf.addPage().drawText('A synthetic proposal')
    pdf.addPage().drawText('Page two with café')
    const bytes = await pdf.save()
    const expected = 'A synthetic proposal\n\nPage two with café'

    await t.test('ordered Unicode text from two pages, also using the packaged helper layout', async () => {
      assert.equal(await pdfText(bytes), expected)
      const packaged = join(root, 'Contents', 'Resources', 'app', 'main.cjs')
      const installed = join(root, 'Contents', 'MacOS')
      mkdirSync(join(root, 'Contents', 'Resources', 'app'), { recursive: true })
      mkdirSync(installed)
      copyFileSync(adapter, packaged)
      copyFileSync(binary, join(installed, 'SorollaPDF'))
      assert.equal(await require(packaged).pdfText(bytes), expected)
    })
    await t.test('invalid, oversized and image-only attachments fail closed', async () => {
      await assert.rejects(pdfText(new Uint8Array()), /Could not read/)
      await assert.rejects(pdfText(Buffer.from('not a PDF')), /Could not read/)
      await assert.rejects(pdfText(new Uint8Array(8 * 1024 * 1024 + 1)), /8 MB/)
      const empty = await PDFDocument.create()
      empty.addPage().drawRectangle({ x: 0, y: 0, width: 20, height: 30 })
      await assert.rejects(pdfText(await empty.save()), /OCR/)
    })
    await t.test('encrypted documents are rejected without requesting a password', async () => {
      const encrypted = execFileSync(
        'swift',
        [
          '-e',
          `
      import PDFKit
      let pdf=PDFDocument(data:FileHandle.standardInput.readDataToEndOfFile())!
      let options:[PDFDocumentWriteOption:Any] = [.userPasswordOption: "fixture",.ownerPasswordOption: "fixture-owner"]
      FileHandle.standardOutput.write(pdf.dataRepresentation(options:options)!)
    `,
        ],
        { input: bytes },
      )
      await assert.rejects(pdfText(encrypted), /unencrypted/)
    })
    await t.test('page and text limits stop large inputs without returning partial results', async () => {
      const pages = await PDFDocument.create()
      for (let i = 0; i < 257; i++) pages.addPage()
      await assert.rejects(pdfText(await pages.save({ useObjectStreams: false })), /256 pages/)
      const long = await PDFDocument.create()
      for (let i = 0; i < 10; i++) {
        long
          .addPage()
          .drawText(('x'.repeat(90) + '\n').repeat(50), { x: 10, y: 780, size: 8, lineHeight: 12 })
      }
      await assert.rejects(pdfText(await long.save()), /40,000/)
    })
    await t.test('failed helper launch returns a clear local error', async () => {
      rmSync(binary)
      await assert.rejects(pdfText(bytes), /reader unavailable/)
    })
  },
)
