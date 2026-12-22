import type { Source, Row, Config, Plan, Dictionary } from '../model'
import { unsure } from '../model'
import { identifier, normalize, placeholders } from './legacy.js'
import { activity, cleanCode, badNumeric, validCode } from './industry'

const country = /^(?:RU|RUS|Россия|Российская Федерация|Russia)$/i
const contacts =
  /(?:\+7|8)[ (\-]*\d{3}[ )-]*\d{3}[- ]?\d{2}[- ]?\d{2}(?!\d)|(?:^|\s)(?:телефон|тел\.|почта|e-?mail|комментарий|примечание|контакты|адрес|www\.)|[\w.-]+@[\w.-]+|(?:^|\s)(?:https?:\/\/|[\w.-]+\.(?:ru|com|net|рф)\b)/i
export function locality(s: string) {
  return normalize(s)
    .replace(/^(?:Г|ГОРОД|ОБЛ|ПОСЕЛОК|ПОС|СЕЛО|С|ДЕРЕВНЯ|Д) | (?:ОБЛ|ОБЛАСТЬ)$/g, '')
    .trim()
}
export const unsafe = (s: string) =>
  s.length > 300 ||
  /@|https?:|www\.|(?:^|\s)[^\s]+\.(?:ru|com|net|рф)(?:\/|$)|(?:\+?7|8)[\s(-]*\d{3}[\s)-]*\d{3}[- ]?\d{2}[- ]?\d{2}|тел(?:ефон)?[.: ]|почта|контакт|примечани|комментарий|[\r\n;]|[a-z]:\\|\\\\/i.test(
    s,
  )
export function usable(s: string) {
  const key = normalize(s)
  return (
    key.length > 1 &&
    /\p{L}/u.test(key) &&
    !placeholders.has(key) &&
    !/^(?:НЕ РАБОТАЮ|НЕ РАБОТАЕТ|НЕ УКАЗАНО|НЕ УКАЗАН|БЕЗ РАБОТЫ|БЕЗРАБОТНЫЙ|НЕТ ДАННЫХ|НЕТ КОМПАНИИ|НЕТ МЕСТА РАБОТЫ|NULL|NONE|N A|БЕЗРАБОТНАЯ|ТЕСТ|ЗАО|ОАО|ПАО|ФГУП|ГУП|МУП|АНО)$/.test(
      key,
    )
  )
}
function split(s: string) {
  const numbers: string[] = [],
    kpps: string[] = []
  let name = s.replace(/(?:КПП\s*[:№-]?\s*|\/\s*)(\d{4}[\dА-ЯA-Z]{2}\d{3})(?!\d)/gi, (_, k) => {
    kpps.push(k)
    return ' '
  })
  // Сначала распознаём отдельные реквизиты, затем пробелы внутри одного номера.
  name = name.replace(
    /(?:ИНН|ОГРН(?:ИП)?)?\s*[:№]?\s*(?<!\d)(\d{15}|\d{13}|\d{12}|\d{10})(?!\d)/gi,
    (_, n) => {
      numbers.push(n)
      return ' '
    },
  )
  name = name.replace(/(?:ИНН|ОГРН(?:ИП)?)\s*[:№]?\s*((?:\d[ \t]*){9,15})(?!\d)/gi, (_, n) => {
    numbers.push(n.replace(/\s/g, ''))
    return ' '
  })
  if (/^[\d\s]+$/.test(name) && name.trim()) {
    numbers.push(name.replace(/\s/g, ''))
    name = ''
  }
  if (numbers.length || kpps.length) name = name.replace(/\(\s*\)|[ /,;:-]+$/g, '').trim()
  return { name, numbers, kpps }
}
export const empty = (reason = '', method = '') => ({ reason, method, options: [] })
export function prepare(src: Source, c: Config, dict?: Dictionary): Row {
  const v = src.values,
    t = src.types
  const a = split(v.name || ''),
    b = split(v.inn || '')
  const raw = v.inn?.trim() || ''
  const ids = [...new Set([...b.numbers, ...a.numbers, ...(v.ogrn ? [v.ogrn.replace(/\s/g, '')] : [])])]
  const kpps = [...new Set([v.kpp, ...a.kpps, ...b.kpps].filter(Boolean).map((k) => k!.replace(/\s/g, '')))]
  const inns = ids.filter((i) => i.length <= 12),
    reg = ids.filter((i) => i.length > 12)
  const original = inns[0] || reg[0] || raw
  const numeric = raw ? t.inn === 'number' : t.name === 'number'
  const { id: number, kind } = identifier(original, numeric)
  const conflict = inns.length > 1 || reg.length > 1 || kpps.length > 1
  const kpp = kpps[0] || '',
    ogrn = reg[0] || ''
  const invalid = !!(
    b.name ||
    (v.ogrn && (!ogrn || !identifier(v.ogrn, false).id)) ||
    (ogrn && !identifier(ogrn, false).id) ||
    (kpp && (!/^\d{4}[\dА-ЯA-Z]{2}\d{3}$/i.test(kpp) || [12, 15].includes(number.length)))
  )
  const problem = conflict
    ? 'Противоречивые номера в исходной строке'
    : invalid
      ? 'Проверьте ИНН, ОГРН и КПП'
      : !number && original
        ? /^\d{9}(?:\d{2})?$/.test(original) && !numeric
          ? 'Текстовый номер. Проверьте ведущий ноль вручную'
          : kind
        : kind === 'Восстановлен ведущий ноль'
          ? 'Возможно, Excel удалил ноль'
          : ''
  const title = c.onlyInn ? '' : a.name,
    city = locality(v.city || '')
  const code = cleanCode(v.code),
    fileCode = validCode(code) && !badNumeric(code, t.code) ? code : ''
  const row: Row = {
    ...src,
    title,
    city,
    number,
    kind,
    kpp,
    ogrn,
    problem,
    conflict,
    fileCode,
    group: number ? [number, kpp].join('|') : [normalize(title), city, kpp].join('|'),
    state: 'Ожидает',
    phase: !title && number ? 3 : 1,
    trace: [],
    result: empty(),
  }
  if (problem) row.trace.push(problem)
  if (v.code && !fileCode) row.trace.push('Проверьте ОКВЭД и текстовый формат ячейки')
  const skip = (reason: string) => {
    row.state = 'Пропущено'
    row.result = empty(reason)
  }
  const reject = (reason: string) => {
    row.state = 'Готово'
    row.result = { ...empty(reason, 'Проверка формата'), confidence: unsure, conflict }
  }
  if (c.onlyInn && (!raw || number !== raw.replace(/\s/g, '') || kind !== 'ИНН' || !!problem))
    skip('Нужен корректный ИНН в столбце номера')
  else if (c.visible && src.hidden) skip('Скрытая строка')
  else if (c.map.country && !country.test(v.country || ''))
    skip(v.country ? 'Другая страна' : 'Не указана страна')
  else if (
    fileCode &&
    !c.onlyInn &&
    (c.local || (c.getIndustry !== false && (!c.also || !(title || number || raw))))
  ) {
    row.state = 'Готово'
    row.result = empty('Отрасль по исходному коду без обращения к DaData', 'Из файла')
  } else if (c.local) skip('Нет корректного исходного ОКВЭД')
  else if (
    [t.name, t.inn, t.ogrn, t.kpp, t.city].some((x) => ['missing', 'date', 'unsafe'].includes(x || ''))
  )
    skip('Нет результата формулы или неверный тип ячейки. Исправьте файл')
  else if (
    contacts.test(v.name || '') ||
    unsafe(title) ||
    unsafe(v.city || '') ||
    (title.length > 160 && title.split(/\s+/).length > 18) ||
    /(?:ИНН|КПП|ОГРН)\s*[:№]?\s*\d/i.test(title)
  )
    skip('Проверьте длину, контакты и примечания. Исправьте значение в книге')
  else if (conflict && !raw) reject(problem)
  else if (!number && !usable(title)) {
    if (problem) reject(problem)
    else skip(title ? 'Недостаточно данных. Заглушка или общее название' : 'Нет названия и номера')
  } else if (number && title && !c.pairs) skip('Проверка пар выключена')
  else if (!title && number && !c.byNumber) skip('Поиск по номеру выключен')
  else if (!number && !c.exact && !c.indirect) skip('Поиск по названию выключен')
  else if (!number && !c.exact) row.phase = 2
  else if (!c.map.country && !c.russian) skip('Подтвердите российское происхождение файла')
  if (row.state !== 'Пропущено') row.activity = activity(row, dict, undefined, c)
  return row
}
export function plan(sources: Source[], config: Config, dict?: Dictionary) {
  let rows: Row[] = []
  const counts: Record<string, number> = {
    'Только название': 0,
    'Только номер': 0,
    'Оба поля': 0,
    'Есть ОКВЭД': 0,
    Пропущены: 0,
    'Проверить формат': 0,
  }
  const keys = new Set<string>(),
    groups = new Set<string>(),
    sent = new Set<string>(),
    examples = new Set<string>()
  const skippedReasons = new Set<string>()
  const warnings: Plan['warnings'] = []
  let network = 0
  for (const src of sources) {
    if (config.trial && rows.length >= 30) break
    if (config.visible && src.hidden) continue
    const r = prepare(src, config, dict)
    rows.push(r)
    if (r.fileCode) counts['Есть ОКВЭД']++
    const issue =
      r.problem ||
      (r.values.code && !r.fileCode && 'Проверить ОКВЭД') ||
      (/Исправьте/.test(r.result.reason) ? r.result.reason : '')
    if (issue) {
      counts['Проверить формат']++
      warnings.push({
        n: r.n,
        message: issue,
        value: [r.values.name, r.values.inn, r.values.code, r.values.city].filter(Boolean).join(' · '),
      })
    }
    if (r.state === 'Пропущено') {
      skippedReasons.add(r.result.reason)
      counts['Пропущены']++
      continue
    }
    const hasNumber = !!(r.number || r.values.inn || r.values.ogrn)
    if (r.title && hasNumber) counts['Оба поля']++
    else if (r.title) counts['Только название']++
    else if (hasNumber) counts['Только номер']++
    if (r.state === 'Ожидает') {
      network++
      groups.add(r.group)
      keys.add(r.number ? [r.number, r.kpp].join('|') : r.title.trim().replace(/\s+/g, ' ').toUpperCase())
      if (r.title) sent.add('название')
      if (r.city && r.title) sent.add('город')
      if (r.kpp) sent.add('КПП')
      if (r.ogrn) sent.add('ОГРН')
      sent.add('ИНН')
      if (examples.size < 15) examples.add(r.number || r.title)
    }
  }
  const view: Plan = {
    total: rows.length,
    hidden: sources.filter((s) => s.hidden).length,
    counts,
    network,
    unique: keys.size,
    groups: groups.size,
    warnings,
    examples: [...examples],
    sent: [...sent],
    skippedReasons: [...skippedReasons],
    canStart: !!rows.length && rows.some((r) => r.state !== 'Пропущено'),
  }
  return { rows, view }
}
