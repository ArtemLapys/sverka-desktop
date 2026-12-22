import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { parse } from 'csv-parse/sync'
import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { fields, type Field, type Config, type Source, type Mapping, type Preview } from '../model'
import { hash } from './api'
import { dictionary } from './industry'

const aliases: Record<Field, string[]> = {
  name: [
    'Название компании (сумма)',
    'Название компании',
    'Наименование',
    'Наименование организации',
    'Компания',
    'Организация',
    'Место работы',
    'Название',
    'Работодатель',
  ],
  inn: ['ИНН', 'ИНН организации', 'ИНН компании', 'ИНН работодателя'],
  ogrn: ['ОГРН', 'ОГРНИП', 'ОГРН/ОГРНИП'],
  kpp: ['КПП'],
  city: ['Город', 'Населённый пункт'],
  country: ['Страна'],
  id: ['ID', 'ID для сверки', 'Идентификатор'],
  code: ['ОКВЭД', 'Код ОКВЭД', 'ОКВЭД-2', 'Основной ОКВЭД', 'ОКВЭД 2'],
  industry: ['Отрасль', 'Добавить отрасль'],
  newName: ['Добавить название', 'Организация по DaData'],
  newInn: ['Добавлено ИНН', 'Добавить ИНН', 'ИНН по DaData'],
  codeState: ['Статус ОКВЭД'],
  confidence: ['Уверен или нет', 'Уверенность', 'Уверенность в компании'],
}
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[\s_-]+/g, '')
const lookup = new Map(
  Object.entries(aliases).flatMap(([k, a]) => a.map((s) => [normalize(s), k as Field] as const)),
)
export function readCell(cell?: ExcelJS.Cell) {
  if (!cell || cell.value == null) return { text: '', type: '' }
  let v = cell.value
  let type: string = typeof v
  if (typeof v === 'object') {
    if ('formula' in v || 'sharedFormula' in v) {
      if (v.result == null) return { text: '', type: 'missing' }
      v = v.result
      type = 'formula'
    } else if ('richText' in v) v = v.richText.map((t) => t.text).join('')
    else if ('text' in v) v = v.text
  }
  if (typeof v === 'number' && (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER)) type = 'unsafe'
  if (v instanceof Date) return { text: v.toLocaleDateString('ru-RU'), type: 'date' }
  if (typeof v === 'object') return { text: '', type: 'missing' }
  return { text: String(v).trim(), type }
}
function columns(s: ExcelJS.Worksheet, header: number, width: number) {
  const row = s.getRow(header),
    map: Mapping = {},
    ambiguous: string[] = []
  const headers = Array.from({ length: width }, (_, i) => {
    const str = readCell(row.findCell(i + 1)).text
    const field = lookup.get(normalize(str))
    if (field) {
      if (map[field]) ambiguous.push(fields[field])
      else map[field] = i + 1
    }
    return str
  })
  return { headers, map, ambiguous }
}
export function detect(s: ExcelJS.Worksheet) {
  let header = 1,
    score = -1,
    width = 0
  s.eachRow((row, n) => {
    row.eachCell((_c, i) => {
      width = Math.max(i, width)
    })
    if (n > 100) return
    const found = new Set<Field>()
    row.eachCell((c) => {
      const key = lookup.get(normalize(readCell(c).text))
      if (key) found.add(key)
    })
    const rank = found.size + Number(['name', 'inn', 'ogrn', 'code'].some((k) => found.has(k as Field))) * 5
    if (rank > score) {
      score = rank
      header = n
    }
  })
  return { header, score, width }
}
export class Book {
  book = new ExcelJS.Workbook()
  widths = new Map<string, number>()
  headers = new Map<string, number>()
  best = ''
  risk = ''
  digest = ''
  csv = false
  constructor(public path: string) {}
  async open(separator = ';', encoding = 'utf-8') {
    const bytes = await readFile(this.path)
    this.digest = hash(bytes)
    if (/\.csv$/i.test(this.path)) {
      this.csv = true
      const rows = parse(new TextDecoder(encoding).decode(bytes), {
        delimiter: separator,
        bom: true,
        relax_column_count: true,
        relax_quotes: true,
        skip_empty_lines: false,
      })
      this.book.addWorksheet('CSV').addRows(rows)
    } else {
      try {
        const zip = await JSZip.loadAsync(bytes)
        if (
          Object.keys(zip.files).some((p) =>
            /^xl\/(drawings|charts|pivot|externalLinks|embeddings|activeX|vba|slicers|model)|^_xmlsignatures/i.test(
              p,
            ),
          )
        )
          this.risk = 'Книга содержит сложные объекты. Рекомендуем отдельный отчёт.'
        let slim = false
        for (const part of zip.file(/^xl\/worksheets\/[^/]+\.xml$/)) {
          const xml = await part.async('string')
          if (xml.includes('<sheetProtection')) this.risk = 'Лист защищён. Используйте отдельный отчёт.'
          if (xml.length < 250000) continue
          // Строки с одной разметкой убираются только из представления для чтения.
          const end = xml.indexOf('</sheetData>')
          const last = Math.max(...['</v>', '</is>', '</f>'].map((tag) => xml.lastIndexOf(tag, end)))
          const cut = last < 0 ? 0 : xml.indexOf('</row>', last) + 6
          const trimmed =
            cut > 5 && end > cut && !/<(?:v|is|f)\b/.test(xml.slice(cut, end))
              ? xml.slice(0, cut) + xml.slice(end)
              : xml
          const small = trimmed.replace(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (m) =>
            /<(?:v|is|f)\b/.test(m) ? m : '',
          )
          if (small.length !== xml.length) {
            zip.file(part.name, small)
            slim = true
          }
        }
        await this.book.xlsx.load((slim ? await zip.generateAsync({ type: 'nodebuffer' }) : bytes) as any)
      } catch {
        throw Error(
          'Не удалось прочитать XLSX. Сохраните доступную копию без пароля в Excel или LibreOffice. Можно выгрузить отдельный отчёт по такой копии.',
        )
      }
    }
    let top = -1
    for (const s of this.book.worksheets) {
      const { header, width, score } = detect(s)
      if (!width) continue
      this.headers.set(s.name, header)
      this.widths.set(s.name, width)
      if (score > top) {
        top = score
        this.best = s.name
      }
    }
    if (!this.best) throw Error('В книге нет листов с данными.')
    return this
  }
  sheet(name: string) {
    const s = this.book.getWorksheet(name)
    if (!s || !this.widths.has(name)) throw Error('Выберите лист с данными.')
    return s
  }
  preview(name = this.best, header = this.headers.get(name)!): Preview {
    const s = this.sheet(name),
      width = this.widths.get(name)!
    const samples: Preview['samples'] = []
    s.eachRow((r, n) => {
      if (n > header && samples.length < 15)
        samples.push({
          n,
          hidden: r.hidden,
          data: Array.from({ length: width }, (_, i) => readCell(r.findCell(i + 1)).text),
        })
    })
    return {
      file: basename(this.path),
      sheets: [...this.widths.keys()],
      sheet: name,
      header,
      ...columns(s, header, width),
      samples,
      risk: this.risk,
      csv: this.csv,
    }
  }
  sources({ sheet, header, map }: Pick<Config, 'sheet' | 'header' | 'map'>) {
    const s = this.sheet(sheet),
      rows: Source[] = []
    const entries = Object.entries(map) as [Field, number][]
    if (
      new Set(Object.values(map)).size !== entries.length ||
      entries.some(([, i]) => i > this.widths.get(sheet)!)
    )
      throw Error('Каждому полю нужен отдельный столбец.')
    s.eachRow((row, n) => {
      if (n <= header) return
      const values: Source['values'] = {},
        types: Source['types'] = {}
      for (const [key, i] of entries) {
        const { text, type } = readCell(row.findCell(i))
        if (type) {
          values[key] = text
          types[key] = type
        }
      }
      rows.push({ n, values, types, hidden: !!row.hidden })
    })
    return rows
  }
  rules(sheet: string, header: number, map: Mapping) {
    if (!map.code || !map.industry) throw Error('Укажите столбцы «ОКВЭД» и «Отрасль».')
    return dictionary(
      basename(this.path),
      sheet,
      this.sources({ sheet, header, map }).map((r) => [
        r.n,
        r.values.code || '',
        r.values.industry || '',
        r.types.code || '',
      ]),
    )
  }
}
