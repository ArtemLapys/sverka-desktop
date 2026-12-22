import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Book } from '../src/core/book'
import { Store } from '../src/core/store'
import { Job } from '../src/core/job'
import { plan } from '../src/core/input'
import { initial, defaults } from '../src/model'
import { report, saveCopy } from '../src/core/report'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
async function main() {
  const root = mkdtempSync(join(tmpdir(), 'Сверка нагрузка '))
  const path = join(root, 'Коды.xlsx')
  const b = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: path })
  const s = b.addWorksheet('Предприятия')
  s.addRow(['ОКВЭД', 'Город', 'ID']).commit()
  for (let n = 0; n < 30000; n++)
    s.addRow([['85.22.1', '01.11', '46.51.2', '10.20'][n % 4], 'Город', n]).commit()
  await b.commit()
  const start = Date.now()
  const book = await new Book(path).open()
  const p = book.preview(),
    config = { ...initial, local: true, header: p.header, sheet: p.sheet, map: p.map, persist: false }
  const rows = plan(book.sources(config), config).rows
  const j = new Job(
    {
      id: randomUUID(),
      date: Date.now(),
      digest: book.digest,
      signature: '',
      headers: p.headers,
      config,
      path,
      risk: '',
      account: '',
      hits: 0,
    },
    rows,
    new Store(new DatabaseSync(':memory:')),
    async () => {
      throw Error('Сеть запрещена')
    },
  )
  const t1 = Date.now()
  await j.run()
  assert.equal(j.summary().done, 30000)
  assert.equal(
    j.page({ filter: 'Все строки', query: '', sort: 'n', desc: true, offset: 20000 }).rows[0].n,
    10001,
  )
  const opts = { ...defaults, report: 'short' as const }
  const result = report(j, book, opts)
  assert.equal(result.preview.total, 30000)
  const t2 = Date.now()
  await saveCopy(join(root, 'Результат.xlsx'), book, j, opts, result)
  console.log(
    '30 000 строк. Импорт и классификация, мс',
    t1 - start,
    'Сортировка и план, мс',
    t2 - t1,
    'Экспорт с повторным открытием, мс',
    Date.now() - t2,
    'Пик МБ',
    Math.round(process.resourceUsage().maxRSS / 1024),
  )
}
void main()
