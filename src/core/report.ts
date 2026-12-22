import { basename, dirname, join, parse } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, link, unlink, statfs, stat, realpath } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { Book } from './book'
import { hash } from './api'
import { profile } from './match'
import {
  chosen,
  acceptedByUser,
  confidenceOf,
  certainOf,
  confirmed,
  orgStatus,
  manual,
  maybe,
  sure,
  unsure,
  classifier,
  letters,
  type Output,
  type ExportPreview,
  type Field,
} from '../model'
import type { Job } from './job'

type Cell = { value: string; style: number; replace?: boolean }
type Grid = Map<number, Map<number, Cell>>
type Tab = { name: string; headers: string[]; lines: string[][] }
const date = (s?: string) => (s ? new Date(s).toLocaleString('ru-RU') : '')
export function proposedPath(j: Job) {
  const s = j.summary(),
    now = new Date(),
    two = (v: number) => String(v).padStart(2, '0')
  const stamp =
    [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-') +
    ' ' +
    two(now.getHours()) +
    '-' +
    two(now.getMinutes())
  const { dir, name } = parse(j.meta.path)
  return join(
    dir,
    name +
      ' — результат ' +
      (s.trial ? 'проба ' : '') +
      (s.total > s.done + s.skipped ? 'частично ' : '') +
      stamp +
      '.xlsx',
  )
}
export function report(job: Job, book: Book, out: Output) {
  const m = job.meta,
    c = m.config,
    s = book.sheet(c.sheet),
    summary = job.summary(),
    users =
      c.sheet === 'Все пользователи' ||
      book.preview(c.sheet, c.header).headers.some((t) => /^место работы$/i.test(t))
  const codes = c.getCode !== false && !c.local,
    sectors = c.getIndustry !== false
  const grid: Grid = new Map(),
    tabs: Tab[] = []
  const columns: string[] = [],
    used = new Set(out.separate ? ['Результаты'] : book.book.worksheets.map((w) => w.name.toLowerCase()))
  const preview: ExportPreview = {
    sheets: [],
    columns,
    writes: {},
    total: 0,
    offers: 0,
    occupied: 0,
    file: proposedPath(job),
    token: randomUUID(),
  }
  const allocate = (name: string, headers: string[]) => {
    let n = 1,
      title = name
    while (used.has(title.toLowerCase())) title = name + ' ' + ++n
    used.add(title.toLowerCase())
    const tab: Tab = { name: title, headers, lines: [] }
    tabs.push(tab)
    return tab
  }
  const push = (tab: Tab, values: unknown[]) => {
    if (tab.lines.length >= 1048575) tab = allocate(tab.name.replace(/ \d+$/, ''), tab.headers)
    tab.lines.push(values.map((v) => String(v ?? '')))
    return tab
  }
  const standard = out.report !== 'short'
  const scores = out.scores && out.report === 'full'
  let candidates =
    standard && !c.local
      ? allocate('Кандидаты', [
          'Лист',
          'Строка',
          'ID',
          'Исходное имя',
          'ИНН',
          'Краткое имя',
          'Полное имя',
          'ОГРН',
          'КПП',
          'Тип',
          'Статус',
          'Местность',
          'Адрес',
          ...(codes ? ['ОКВЭД'] : []),
          ...(sectors ? ['Отрасль'] : []),
          'Источник',
          'Получено',
          'Аргументы',
          'Выбор',
          ...(scores ? ['Балл сходства'] : []),
        ])
      : undefined
  let events =
    out.report === 'full'
      ? allocate('Ход проверки', [
          'Лист',
          'Строка',
          'ID',
          'Этап',
          'Преобразования и ответы',
          'Кандидаты',
          'Отличия',
          'Решение',
          'Обоснование',
        ])
      : undefined
  let width = out.separate ? 0 : book.widths.get(c.sheet)!
  const start = width
  const header = out.separate ? 1 : c.header
  const write = (n: number, i: number, value: string, style = 0, replace = false) => {
    if (!i || !value) return
    if (value.length > 32767)
      throw Error('Превышен размер ячейки XLSX в строке ' + n + '. Выберите более короткий отчёт.')
    if (!grid.has(n)) grid.set(n, new Map())
    grid.get(n)!.set(i, { value, style, replace })
  }
  const col = (title: string, key?: Field) => {
    if (
      !codes &&
      (key === 'code' ||
        key === 'codeState' ||
        ['Источник кода', 'Предложен ОКВЭД', 'Код в DaData'].includes(title))
    )
      return 0
    if (
      !sectors &&
      (key === 'industry' || ['Правило отрасли', 'Статус отрасли', 'Предложена отрасль'].includes(title))
    )
      return 0
    if (c.local && ['confidence', 'newInn', 'newName'].includes(key || '')) return 0
    if (
      c.local &&
      [
        '100% по ИНН',
        'ИНН в DaData',
        'Название в DaData',
        'Статус',
        'Регион или город',
        'Другие варианты ИНН',
        'Вариант названия',
        'Ответ DaData',
        'Предложен ИНН',
        'Предложено название',
        'Автоматический ИНН',
        'Автоматическое имя',
      ].includes(title)
    )
      return 0
    const i = (key && !out.separate && c.map[key]) || ++width
    if (i > 16384) throw Error('Нет свободных столбцов. Выберите отдельный отчёт.')
    if (i > start) write(header, i, title, 1)
    else if (
      key === 'newInn' &&
      !s.getCell(header, i).isMerged &&
      typeof s.getCell(header, i).value === 'string' &&
      /^(Добавить ИНН|ИНН по DaData)$/i.test(s.getCell(header, i).text.trim())
    )
      write(header, i, title, 1, true)
    columns.push(letters(i) + ' · ' + title)
    return i
  }
  const input = out.separate
    ? ['Строка', 'ID', 'Название', 'Номер', 'ОКВЭД из файла', 'Исходная отрасль'].map((n) => col(n))
    : []
  const dst: Record<string, number> = {}
  const target = (key: Field, title: string) => {
    dst[key] = col(title, key)
  }
  if (users) {
    target('code', 'ОКВЭД')
    target('industry', 'Отрасль')
    target('codeState', 'Статус ОКВЭД')
    target('newName', 'Организация по DaData')
    target('newInn', 'Добавлено ИНН')
  } else {
    target('newInn', 'Добавлено ИНН')
    target('newName', 'Добавить название')
    target('industry', 'Добавить отрасль')
  }
  target('confidence', users ? 'Уверенность в компании' : 'Уверенность')
  const certain = col('100% по ИНН'),
    why = col('Основание оценки')
  const more = standard
    ? [
        'ИНН в DaData',
        'Название в DaData',
        'Статус',
        'Регион или город',
        'Способ проверки',
        'Другие варианты ИНН',
        'Вариант названия',
      ].map((n) => col(n))
    : []
  if (!users) {
    target('code', 'Основной ОКВЭД')
    target('codeState', 'Статус ОКВЭД')
  }
  const other = [
    'Источник кода',
    'Правило отрасли',
    'Статус отрасли',
    'Ответ DaData',
    'Состояние проверки',
    'Решение пользователя',
    'Предложен ИНН',
    'Предложено название',
    'Предложен ОКВЭД',
    'Предложена отрасль',
    'Примечание к записи',
    'Комментарий',
    'Автоматический ИНН',
    'Автоматическое имя',
    'Код в DaData',
  ].map((n) => col(n))
  const put = (n: number, cols: number[], values: (string | undefined)[]) =>
    cols.forEach((v, i) => write(n, v, values[i] || ''))
  const labels: Record<string, string> = {
    newInn: 'Новые ИНН',
    newName: 'Названия',
    industry: 'Отрасли',
    code: 'Коды',
  }
  for (const [index, r] of job.rows.entries()) {
    const n = out.separate ? index + 2 : r.n,
      a = r.activity,
      d = r.result,
      card = chosen(r),
      user = acceptedByUser(r),
      grade = confidenceOf(r),
      owner = user ? card : d.owner || d.selected
    const v = r.values,
      base = [c.sheet, r.n, v.id]
    put(n, input, [String(r.n), v.id, v.name, v.inn || v.ogrn, v.code, v.industry])
    const notes: string[] = []
    const occupied = (i: number) =>
      !out.separate && (s.getRow(n).findCell(i)?.value != null || s.getRow(n).findCell(i)?.isMerged)
    const style =
      user || d.confidence === sure ? 2 : d.confidence === maybe ? 3 : d.confidence === unsure ? 4 : 0
    const allow = out.policy !== 'view' && r.action?.kind !== 'skip'
    const accepted =
      allow && (user ? true : d.confidence === sure || (out.policy === 'both' && d.confidence === maybe))
    const original = !!r.fileCode && !r.action?.code && !r.action?.refresh
    const offer = (key: string, value: string | undefined, ok: boolean, color = style) => {
      if (!value || !dst[key]) return
      preview.offers++
      const i = dst[key],
        label = key === 'newInn' && v.inn ? 'Исправления ИНН' : labels[key]
      if (user && key === 'newInn' && out.separate) {
        write(n, i, value, color)
        return
      }
      const replace =
        user &&
        key === 'newInn' &&
        occupied(i) &&
        !s.getCell(n, i).isMerged &&
        /^(Добавить ИНН|Добавлено ИНН|ИНН по DaData)$/i.test(s.getCell(header, i).text.trim()) &&
        /^\d{10}(\d{2})?$/.test(s.getCell(n, i).text.trim()) &&
        !s.getCell(n, i).formula
      if (occupied(i) && !replace) {
        notes.push(letters(i) + ' · Уже заполнено')
        preview.occupied++
        return
      }
      if (!ok || out.separate) return
      write(n, i, value, color, replace)
      preview.total++
      preview.writes[label] = (preview.writes[label] || 0) + 1
    }
    if (user || users || !v.inn || r.kind !== 'ИНН') offer('newInn', card?.inn, accepted)
    if (users || !r.title) offer('newName', card?.label, accepted)
    if (!original) offer('code', a?.code, r.action?.code ? allow && out.manual : accepted)
    offer(
      'industry',
      a?.title,
      r.action?.industry || r.action?.code ? allow && out.manual : original ? allow : accepted,
      original ? 0 : style,
    )
    for (const [i, value] of [
      [dst.confidence, grade],
      [dst.codeState, a?.codeState],
    ] as const) {
      if (!i || !value) continue
      if (
        i === dst.confidence &&
        grade === confirmed &&
        !out.separate &&
        out.policy !== 'view' &&
        !s.getCell(n, i).isMerged &&
        [sure, maybe, unsure].includes(s.getCell(n, i).text) &&
        !s.getCell(n, i).formula
      )
        write(n, i, grade, style, true)
      else if (occupied(i) || (out.policy === 'view' && i <= start))
        notes.push(value + ' · ' + (occupied(i) ? 'Уже заполнено' : 'Только просмотр'))
      else write(n, i, value, i === dst.confidence ? style : 0)
    }
    if (certainOf(r)) write(n, certain, 'Да', 2)
    write(
      n,
      why,
      [user ? manual(r) : d.reason, !user && d.partial ? 'Возможна неполная выдача' : '', a?.warning]
        .filter(Boolean)
        .join('. '),
    )
    const alt = [...new Set(d.options.map((o) => o.inn))].filter((i) => i !== owner?.inn)
    put(n, more, [
      owner?.inn,
      owner?.label,
      orgStatus(owner),
      owner?.place,
      user ? manual(r) : d.method,
      alt.slice(0, 3).join(', ') + (alt.length > 3 ? ' +' + (alt.length - 3) : ''),
      d.variant,
    ])
    put(n, other, [
      a?.source,
      a?.rule,
      a?.status,
      date(card?.date || d.date),
      r.state,
      manual(r),
      card?.inn,
      card?.label,
      a?.code,
      a?.title,
      notes.join(', '),
      r.action?.comment,
      d.selected?.inn,
      d.selected?.label,
      r.action?.refresh === 'pending' ? undefined : card?.okved,
    ])
    if (candidates)
      for (const o of job.options(r)) {
        candidates = push(candidates, [
          ...base,
          v.name,
          o.inn,
          o.short || o.label,
          o.full,
          o.ogrn,
          o.kpp,
          o.branch === 'BRANCH' ? 'Филиал' : o.type === 'LEGAL' ? 'Юрлицо' : 'ИП',
          orgStatus(o),
          o.place,
          o.address,
          ...(codes ? [o.activity.code] : []),
          ...(sectors ? [o.activity.title] : []),
          'DaData · ' + (o.method === 'suggest' ? 'поиск' : 'по номеру'),
          date(o.date),
          o.why,
          o.inn === card?.inn && o.ogrn === card.ogrn && o.kpp === card.kpp && o.branch === card.branch
            ? 'Выбран'
            : '',
          ...(scores ? [o.score.toFixed(3)] : []),
        ])
      }
    if (events) {
      const details = d.options.map((o) => o.inn + ' — ' + o.why).join('\n')
      events = push(events, [
        ...base,
        r.phase,
        [r.kind, ...r.trace].filter(Boolean).join('\n'),
        d.options.length,
        details,
        manual(r) || d.method,
        d.reason,
      ])
    }
  }
  const totals = allocate('Итоги', ['Показатель', 'Значение'])
  const results = {
    'Выбрано строк': summary.total,
    Завершено: summary.done,
    Пропущено: summary.skipped,
    Ожидают: summary.total - summary.done - summary.skipped - summary.errors,
    Ошибки: summary.errors,
    [sure]: summary.sure,
    'Из них 100% по ИНН': summary.certain,
    [maybe]: summary.maybe,
    [unsure]: summary.unsure,
    'Проверено пар': summary.pairs,
    'Предложено значений': preview.offers,
    'Уже заполнено': preview.occupied,
    'Внесено значений': preview.total,
    ...Object.fromEntries(
      ['Новые ИНН', 'Исправления ИНН', 'Названия', 'Коды', 'Отрасли'].map((k) => [k, preview.writes[k] || 0]),
    ),
    'Ручные решения': summary.manual,
    Конфликты: summary.conflicts,
    'Без ОКВЭД': summary.noCode,
    'Нет правила': summary.noRule,
    Запросы: summary.used,
    'Из кэша': summary.hits,
    Дата: new Date().toLocaleString('ru-RU'),
    Правила: profile.version,
    'Справочник отраслей': summary.industry,
    Классификатор: classifier,
    'Оценки и 100%': 'Относятся к автоматическому выбору до ручных изменений',
  }
  for (const [label, value] of Object.entries(results)) {
    if (!sectors && ['Отрасли', 'Справочник отраслей', 'Нет правила', 'Классификатор'].includes(label))
      continue
    if (!codes && ['Коды', 'Без ОКВЭД'].includes(label)) continue
    push(totals, [label, value])
  }
  preview.sheets = [
    ...(out.separate ? ['Результаты'] : book.book.worksheets.map((s) => s.name)),
    ...tabs.map((t) => t.name),
  ]
  return { preview, grid, tabs, start, width, header }
}
const esc = (s: string) =>
  s
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/_x([\da-f]{4})_/gi, '_x005F_x$1_')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
function styles(xml: string) {
  const add = (name: string, items: string[]) => {
    let idx = -1
    const rx = new RegExp('<' + name + '([^>]*?)count="(\\d+)"([^>]*)>([\\s\\S]*?)</' + name + '>')
    xml = xml.replace(rx, (_s, a, n, b, body) => {
      idx = +n
      return (
        '<' +
        name +
        a +
        'count="' +
        (+n + items.length) +
        '"' +
        b +
        '>' +
        body +
        items.join('') +
        '</' +
        name +
        '>'
      )
    })
    if (idx < 0) throw Error('Нестандартные стили. Выберите отдельный отчёт.')
    return idx
  }
  const colors = ['FFFFFF', '254D91', 'DDF5E9', 'FFEBB4', 'FFE2E2']
  const f = add(
    'fonts',
    colors.map(
      (_, i) =>
        '<font>' +
        (i ? '<b/>' : '') +
        '<sz val="10"/><color rgb="FF' +
        (i === 1 ? 'FFFFFF' : '16304D') +
        '"/><name val="Calibri"/></font>',
    ),
  )
  const p = add(
    'fills',
    colors.map(
      (v) =>
        '<fill><patternFill patternType="solid"><fgColor rgb="FF' +
        v +
        '"/><bgColor indexed="64"/></patternFill></fill>',
    ),
  )
  const start = add(
    'cellXfs',
    colors.map(
      (_, i) =>
        '<xf numFmtId="49" fontId="' +
        (f + i) +
        '" fillId="' +
        (p + i) +
        '" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>',
    ),
  )
  return { xml, start }
}
function cell(n: number, i: number, v: string, style: number) {
  return (
    '<c r="' +
    letters(i) +
    n +
    '" s="' +
    style +
    '" t="inlineStr"><is><t xml:space="preserve">' +
    esc(v) +
    '</t></is></c>'
  )
}
function views(header: number) {
  return (
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' +
    header +
    '" topLeftCell="A' +
    (header + 1) +
    '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
  )
}
function widths(start: number, width: number) {
  return Array.from(
    { length: width - start },
    (_, i) => '<col min="' + (i + start + 1) + '" max="' + (i + start + 1) + '" width="28" customWidth="1"/>',
  ).join('')
}
function sheetXml(rows: string[], header: number, width: number) {
  const ref = 'A1:' + letters(width) + rows.length
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="' +
    ref +
    '"/>' +
    views(header) +
    '<cols>' +
    widths(0, width) +
    '</cols><sheetData>' +
    rows.join('') +
    '</sheetData><autoFilter ref="' +
    ref +
    '"/></worksheet>'
  )
}
const toIndex = (col: string) => [...col].reduce((n, c) => 26 * n + c.charCodeAt(0) - 64, 0)
function merge(xml: string, plan: ReturnType<typeof report>, offset: number) {
  const { grid, header, start, width } = plan
  let last = header
  const found = new Set<number>()
  // Не разворачиваем форматированный хвост в миллион совпадений replace().
  const sheetEnd = xml.indexOf('</sheetData>')
  const valueEnd = Math.max(...['</v>', '</is>', '</f>'].map((tag) => xml.lastIndexOf(tag, sheetEnd)))
  const cut = valueEnd < 0 ? xml.length : xml.indexOf('</row>', valueEnd) + 6
  xml =
    xml.slice(0, cut).replace(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (line) => {
      const n = Number(line.match(/\br="(\d+)"/)?.[1]),
        values = grid.get(n)
      if (!values) return line
      found.add(n)
      last = Math.max(n, last)
      const old = new Map<number, string>()
      const rest = line.slice(line.indexOf('>') + 1, -6).replace(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, (v) => {
        const at = v.match(/\br="([A-Z]+)\d+"/)?.[1]
        if (!at) throw Error('Нестандартный адрес. Используйте отдельный отчёт.')
        old.set(toIndex(at), v)
        return ''
      })
      for (const [i, { value, style, replace }] of values) {
        if ((replace ? /<f\b/ : /<(?:f|v|is)\b/).test(old.get(i) || ''))
          throw Error('Ячейка занята. Используйте отдельный отчёт.')
        old.set(i, cell(n, i, value, offset + style))
      }
      return (
        line.slice(0, line.indexOf('>') + 1).replace(/\s+spans="[^"]+"/, '') +
        [...old]
          .sort((a, b) => a[0] - b[0])
          .map((e) => e[1])
          .join('') +
        rest +
        '</row>'
      )
    }) + xml.slice(cut)
  if (found.size !== grid.size)
    throw Error('Не найдена строка. Проверьте заголовок или выберите отдельный отчёт.')
  xml = xml.replace(
    /<dimension ref="(?:[A-Z]+\d+:)?([A-Z]+)(\d+)"\s*\/>/,
    (_, col, n) =>
      '<dimension ref="A1:' + letters(Math.max(width, toIndex(col))) + Math.max(last, +n) + '"/>',
  )
  if (!xml.includes('<pane ')) {
    if (xml.includes('<sheetViews>')) xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, views(header))
    else xml = xml.replace(/<(sheetFormatPr|cols|sheetData)\b/, views(header) + '<$1')
  }
  const extra = widths(start, width)
  if (xml.includes('</cols>')) xml = xml.replace('</cols>', extra + '</cols>')
  else xml = xml.replace('<sheetData>', '<cols>' + extra + '</cols><sheetData>')
  if (!xml.includes('<autoFilter') && !xml.includes('<tableParts'))
    xml = xml.replace(
      '</sheetData>',
      '</sheetData><autoFilter ref="A' + header + ':' + letters(width) + last + '"/>',
    )
  return xml
}
export async function render(job: Job, book: Book, out: Output, plan: ReturnType<typeof report>) {
  const blank = new ExcelJS.Workbook()
  blank.addWorksheet('Результаты').addRow([''])
  const bytes = out.separate ? await blank.xlsx.writeBuffer() : await readFile(book.path)
  if (!out.separate && hash(bytes as Buffer) !== job.meta.digest)
    throw Error('Исходная книга изменилась. Выберите отдельный отчёт или начните новое задание.')
  const zip = await JSZip.loadAsync(bytes)
  const read = async (name: string) => zip.file(name)!.async('string')
  let workbook = await read('xl/workbook.xml'),
    rels = await read('xl/_rels/workbook.xml.rels'),
    types = await read('[Content_Types].xml')
  const style = styles(await read('xl/styles.xml'))
  zip.file('xl/styles.xml', style.xml)
  const parts = workbook.match(/<sheet\b[^>]+>/g) || []
  const pos = out.separate ? 0 : book.book.worksheets.indexOf(book.sheet(job.meta.config.sheet))
  const rid = parts[pos]?.match(/r:id="([^"]+)"/)?.[1]
  const target = rels
    .match(/<Relationship\b[^>]+>/g)
    ?.find((r) => r.includes('Id="' + rid + '"'))
    ?.match(/Target="([^"]+)"/)?.[1]
  if (!target) throw Error('Не удалось определить путь листа. Выберите отдельный отчёт.')
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target
  if (out.separate) {
    const lines = [...plan.grid].map(
      ([n, row]) =>
        '<row r="' +
        n +
        '" ht="44" customHeight="1">' +
        [...row]
          .sort((a, b) => a[0] - b[0])
          .map(([i, v]) => cell(n, i, v.value, style.start + v.style))
          .join('') +
        '</row>',
    )
    zip.file(path, sheetXml(lines, 1, plan.width))
  } else zip.file(path, merge(await read(path), plan, style.start))
  let sid = Math.max(...parts.map((p) => Number(p.match(/sheetId="(\d+)"/)?.[1] || 0)))
  for (const tab of plan.tabs) {
    do {
      sid++
    } while (zip.file('xl/worksheets/sheet' + sid + '.xml') || rels.includes('"rId' + sid + '"'))
    const file = 'worksheets/sheet' + sid + '.xml'
    const lines = [tab.headers, ...tab.lines].map(
      (line, i) =>
        '<row r="' +
        (i + 1) +
        '" ht="' +
        (i ? 54 : 36) +
        '" customHeight="1">' +
        line.map((v, k) => (v ? cell(i + 1, k + 1, v, style.start + Number(!i)) : '')).join('') +
        '</row>',
    )
    zip.file('xl/' + file, sheetXml(lines, 1, tab.headers.length))
    workbook = workbook.replace(
      '</sheets>',
      '<sheet name="' + esc(tab.name) + '" sheetId="' + sid + '" r:id="rId' + sid + '"/></sheets>',
    )
    rels = rels.replace(
      '</Relationships>',
      '<Relationship Id="rId' +
        sid +
        '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="' +
        file +
        '"/></Relationships>',
    )
    types = types.replace(
      '</Types>',
      '<Override PartName="/xl/' +
        file +
        '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    )
  }
  zip.file('xl/workbook.xml', workbook)
  zip.file('xl/_rels/workbook.xml.rels', rels)
  zip.file('[Content_Types].xml', types)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 4 } })
}
export async function saveCopy(
  path: string,
  book: Book,
  job: Job,
  out: Output,
  plan: ReturnType<typeof report>,
) {
  const dir = await realpath(dirname(path)),
    dest = join(dir, basename(path))
  if (
    !/\.xlsx$/i.test(path) ||
    (await stat(dest).then(
      () => true,
      () => false,
    ))
  )
    throw Error('Файл уже существует или формат неверен. Выберите новое имя XLSX.')
  const tmp = join(dir, '.sverka-' + randomUUID() + '.tmp')
  const buffer = await render(job, book, out, plan)
  const fs = await statfs(dir)
  if (fs.bavail * fs.bsize < buffer.length + 65536) throw Error('На диске недостаточно места.')
  try {
    await writeFile(tmp, buffer, { flag: 'wx', flush: true })
    const check = new Book(tmp)
    await check.open()
    if (plan.preview.sheets.some((s) => !check.book.getWorksheet(s)))
      throw Error('Проверка листов завершилась ошибкой.')
    // Атомарное создание имени без перезаписи, даже если его заняли после диалога.
    await link(tmp, dest)
  } finally {
    await unlink(tmp).catch(() => {})
  }
  return dest
}
