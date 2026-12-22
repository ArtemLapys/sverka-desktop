import { build } from 'esbuild'
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import sharp from 'sharp'

await mkdir('dist', { recursive: true })
const parts = await Promise.all(
  [16, 32, 48, 64, 128, 256].map((n) =>
    sharp('assets/logo.svg', { density: 600 }).resize(n, n).png().toBuffer(),
  ),
)
const header = Buffer.alloc(6 + 16 * parts.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(parts.length, 4)
let offset = header.length
parts.forEach((part, i) => {
  const at = 6 + 16 * i
  header[at] = header[at + 1] = [16, 32, 48, 64, 128, 0][i]
  header.writeUInt16LE(1, at + 4)
  header.writeUInt16LE(32, at + 6)
  header.writeUInt32LE(part.length, at + 8)
  header.writeUInt32LE(offset, at + 12)
  offset += part.length
})
await writeFile('assets/icon.ico', Buffer.concat([header, ...parts]))
await sharp('assets/logo.svg', { density: 1200 }).resize(1024, 1024).png().toFile('assets/icon.png')
await copyFile('assets/icon.png', 'dist/icon.png')
await copyFile('node_modules/@fontsource-variable/onest/LICENSE', 'dist/Onest-LICENSE.txt')
await build({
  entryPoints: ['src/main.ts', 'src/preload.ts', 'src/worker.ts'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node22',
  external: ['electron', 'exceljs', 'jszip', 'csv-parse', 'zod'],
})
