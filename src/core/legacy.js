export function validInn(s) {
  if (!/^(?:\d{10}|\d{12})$/.test(s) || /^(\d)\1+$/.test(s)) return false
  const digit = (weights) => (weights.reduce((sum, w, i) => sum + w * Number(s[i]), 0) % 11) % 10
  if (s.length === 10) return digit([2, 4, 10, 3, 5, 9, 4, 6, 8]) === +s[9]
  return (
    digit([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === +s[10] && digit([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === +s[11]
  )
}

export function identifier(raw, numeric) {
  const s = raw.replace(/\s+/g, '')
  if (validInn(s)) return { id: s, kind: 'ИНН' }
  if (numeric && /^(?:\d{9}|\d{11})$/.test(s) && validInn('0' + s)) {
    return { id: '0' + s, kind: 'Восстановлен ведущий ноль' }
  }
  if (/^(?:[15]\d{12}|3\d{14})$/.test(s)) {
    const mod = s.length === 13 ? 11 : 13
    if ((Number(s.slice(0, -1)) % mod) % 10 === +s.at(-1)) {
      return { id: s, kind: 'Вместо ИНН указан ОГРН' }
    }
  }
  return { id: '', kind: s ? 'Некорректная длина или контрольные цифры ИНН' : '' }
}

export function normalize(text) {
  return text
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/№\s*/g, ' ')
    .replace(/&QUOT;?/g, ' ')
    .replace(/[^\p{L}\d+&]+/gu, ' ')
    .trim()
}

export const placeholders = new Set([
  'НЕТ',
  'НЕТ ОРГАНИЗАЦИИ',
  'НЕТ КОМПАНИЯ',
  'БЕЗ КОМПАНИИ',
  'НЕ УКАЗАНА',
  'КОМПАНИЯ',
  'ФИЗ',
  'ФИЗ ЛИЦО',
  'ФИЗЛИЦО',
  'ФИЗИЧЕСКОЕ ЛИЦО',
  'ЧАСТНОЕ ЛИЦО',
  'ФЛ',
  'ХЗ',
  'ФРИЛАНС',
  'ФРИЛАНСЕР',
  'САМОЗАНЯТЫЙ',
  'САМОЗАНЯТЫЙ ГРАЖДАНИН',
  'СТУДЕНТ',
  'HOME',
  'БАНК',
  'ГОС',
  'ООО',
  'ИП',
  'АО',
  'ПАО',
  'ОАО',
  'ФКУ',
  'МКОУ',
  'ГАУЗ',
  'ГКУ',
  'ГБУЗ',
  'IT',
  'ИТ',
  'БОЛЬНИЦА',
  'ОРГАНИЗАЦИЯ',
  'ШКОЛА',
  'АКАДЕМИЯ',
  'ДЕТСКИЙ САД',
  'ДОМ',
  'ФИРМА',
  'РАБОТА',
  'УНИВЕРСИТЕТ',
])

const form = /^(ООО|АО|ОАО|ПАО|ЗАО|ИП|ГКФХ|ФГУП|ГУП|МУП|АНО|НКО|НПАО|АООТ|ППК)(?: |$)/
export const compact = (s) => normalize(s).replaceAll(' ', '')
export const base = (s) =>
  normalize(s)
    .replace(form, '')
    .replace(/ (?:ООО|АО|ОАО|ПАО|ЗАО)$/, '')

function dice(a, b) {
  if (a === b) return 1
  if (Math.min(a.length, b.length) < 5) return 0
  const pairs = new Map()
  for (let i = 1; i < a.length; i++) {
    const key = a.slice(i - 1, i + 1)
    pairs.set(key, (pairs.get(key) || 0) + 1)
  }
  let same = 0
  for (let i = 1; i < b.length; i++) {
    const key = b.slice(i - 1, i + 1)
    if (pairs.get(key)) {
      pairs.set(key, pairs.get(key) - 1)
      same++
    }
  }
  return (2 * same) / (a.length + b.length - 2)
}

export function likeness(query, name) {
  const x = normalize(query),
    y = normalize(name)
  if (!x || !y) return 0
  if (x === y) return 1
  const a = base(x),
    b = base(y)
  if (!a || !b) return 0
  if ((a.match(/\d+/g) ?? []).join() !== (b.match(/\d+/g) ?? []).join()) return 0
  if (compact(a) === compact(b)) return 0.97
  const expanded = a.replace(/(^| )ИТ(?= |$)/g, '$1ИНФОРМАЦИОННЫЕ ТЕХНОЛОГИИ')
  if (expanded === b || (expanded !== a && y.endsWith(' ' + expanded))) return 0.97
  if (expanded !== a && !/(^| )ИТ( |$)|ИНФОРМАЦИОННЫЕ ТЕХНОЛОГИИ/.test(y)) return 0
  if (a.replace(/(^| )ИМЕНИ /g, '$1ИМ ') === b.replace(/(^| )ИМЕНИ /g, '$1ИМ ')) return 0.96
  const terms = [...new Set(a.split(' '))]
  const words = [...new Set(b.split(' '))]
  const shared = new Set(terms.filter((t) => words.includes(t)))
  const overlap = (2 * shared.size) / (terms.length + words.length)
  const included =
    terms.length >= 3 && a.length >= 12 && shared.size === terms.length && words.length <= 1.8 * terms.length
  return Math.max(dice(compact(a), compact(b)), overlap, included ? 0.87 : 0)
}

export function compatible(query, candidate) {
  const key = normalize(query)
  const auxiliary =
    /ПРОФСОЮЗ|ПРОФОРГАНИЗАЦ|ПРОФКОМ|(^| )(ППО|ОППО|ППОС)( |$)|АССОЦИАЦИЯ ВЫПУСКНИКОВ|ФОНД (УПРАВЛЕНИЯ|РАЗВИТИЯ|ПОДДЕРЖКИ)/
  if (!auxiliary.test(key) && candidate.names.some((name) => auxiliary.test(normalize(name)))) return false
  const housing =
    /^(?:ЖСК|ЖК|ЖКХ|ГСК|ТСЖ|ТСН|ЖИЛИЩН\S* (?:СТРОИТЕЛЬН\S* )?КООПЕРАТИВ|ТОВАРИЩЕСТВО СОБСТВЕННИКОВ (?:ЖИЛЬЯ|НЕДВИЖИМОСТИ))(?: |$)/
  if (!housing.test(key) && candidate.names.some((name) => housing.test(normalize(name)))) return false
  const legal = key.match(form)?.[1]
  const other =
    normalize(candidate.label).match(form)?.[1] ??
    normalize(candidate.label).match(/ (ООО|ОАО|ПАО|АО|ЗАО)$/)?.[1]
  const person = legal === 'ИП' || legal === 'ГКФХ' || /^ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ /.test(key)
  return !(legal && other && legal !== other) && person === (candidate.type === 'INDIVIDUAL')
}

export function namesOf(c) {
  const names = [...new Set([...c.names, ...c.bare])]
  const aliases = c.names
    .flatMap((n) => n.split(/;\s*|,\s+/))
    .filter((n) => n.length >= 5 && !names.includes(n))
  return { names, aliases }
}

export function generic(title) {
  if (
    /^(?:ПЕНСИОНЕР(?:КА)?|НА ПЕНСИИ|БЕЗРАБОТН(?:ЫЙ|АЯ)|МЕДИЦИНСКИЙ ИНФОРМАЦИОННО АНАЛИТИЧЕСКИЙ ЦЕНТР)$/.test(
      normalize(title),
    )
  )
    return true
  const main = base(title).replace(
    /^(?:ГБУЗ?|ГКУ|КГКОУ|МБОУ|МКОУ|ГБОУ|МБУ|МКУ|ФГБУ|МАОУ|ГБПОУ|ФГБОУ ВО) /,
    '',
  )
  return (
    compact(main).length < (form.test(normalize(title)) ? 4 : 5) ||
    /^(?:(?:СРЕДНЯЯ )?ШКОЛА|СОШ|ДЕТСКИЙ САД|ЛИЦЕЙ|ГИМНАЗИЯ|ПОЛИКЛИНИКА|ЦРБ|ССМП|МФЦ|МИНФИН|МИНЗДРАВ|МИНОБР|МИНЭКОНОМРАЗВИТИЯ|МИНТРАНС|МИНКУЛЬТ|МИНЦИФРЫ)(?: \d+)?$/.test(
      main,
    )
  )
}

function add(index, key, value) {
  if (key.length < 3) return
  if (!index.has(key)) index.set(key, new Set())
  index.get(key).add(value)
}
export function buildIndex(rows) {
  const index = new Map()
  const spelling = new Map()
  const seen = new Set()
  for (const row of rows) {
    for (const c of row.hits ?? []) {
      const id = c.inn + ':' + c.label
      if (seen.has(id)) continue
      seen.add(id)
      const { names, aliases } = namesOf(c)
      for (const name of [...names, ...aliases]) {
        add(index, compact(name), c)
        const key = compact(base(name))
        if (key.length < 9 || key.length > 50 || c.type !== 'LEGAL') continue
        const entry = { key, name }
        add(spelling, 'start:' + key.slice(0, 4), entry)
        add(spelling, 'end:' + key.slice(-4), entry)
      }
    }
  }
  return { index, spelling }
}

// Ищем одну короткую опечатку между общими началом и концом слова.
// Номера школ, филиалов и больниц должны совпадать.
export function spellingVariants(title, spelling) {
  const key = compact(base(title))
  if (key.length < 9 || key.length > 50) return []
  const found = new Map()
  const max = key.length >= 12 ? 2 : 1
  const candidates = [
    ...(spelling.get('start:' + key.slice(0, 4)) ?? []),
    ...(spelling.get('end:' + key.slice(-4)) ?? []),
  ]
  for (const { key: other, name } of candidates) {
    if (key === other || Math.abs(key.length - other.length) > max) continue
    if (key.replace(/\D/g, '') !== other.replace(/\D/g, '')) continue
    let start = 0,
      end = 0
    while (key[start] === other[start]) start++
    while (key.at(-end - 1) === other.at(-end - 1)) end++
    if (Math.max(key.length, other.length) - start - end <= max) found.set(other, name)
  }
  return found.size <= 2 ? [...found.values()] : []
}

export function additionalQueries(row) {
  const title = normalize(row.title)
  const simplified = base(title)
  const quoted = row.title.match(/["«„“]([^"»”]{5,})["»”]/)?.[1]
  const words = simplified.split(' ')
  const core = words
    .filter((w) => w.length >= 5 || /\d/.test(w))
    .filter(
      (w) => !/^(?:ГОСУДАРСТВЕНН|БЮДЖЕТН|МУНИЦИПАЛЬН|ФЕДЕРАЛЬН|УЧРЕЖДЕНИ|ОБРАЗОВАТЕЛЬН|ФИЛИАЛ|ИМЕНИ)/.test(w),
    )
  const alternatives = [
    simplified.includes(' ИТ') ? simplified.replace(/ ИТ(?= |$)/g, ' ИНФОРМАЦИОННЫЕ ТЕХНОЛОГИИ') : '',
    quoted,
    simplified,
    core.join(' '),
    words.length > 2 ? words.slice(-2).join(' ') : '',
    words.length > 1 ? words.slice(0, -1).join(' ') : '',
    words.length === 1 && simplified.length >= 8 ? simplified.slice(0, -2) : '',
  ]
  return [...new Set(alternatives.filter(Boolean).map(normalize))]
    .filter((q) => q !== title && q.length >= 5 && /\p{L}/u.test(q))
    .slice(0, 2)
}

export function cyrillicVariant(title) {
  const s = normalize(title)
  if (!/^[A-Z\d ]{5,60}$/.test(s) || !/[A-Z]{3}/.test(s) || /\.(RU|COM|NET)$/i.test(title)) return ''
  const pairs = {
    SHCH: 'Щ',
    SYSTEMS: 'СИСТЕМС',
    SERVICE: 'СЕРВИС',
    GROUP: 'ГРУПП',
    TECH: 'ТЕХ',
    CLOUD: 'КЛАУД',
    LINE: 'ЛАЙН',
    SOFT: 'СОФТ',
    CYBER: 'КИБЕР',
    SCH: 'Ш',
    KH: 'Х',
    ZH: 'Ж',
    CH: 'Ч',
    SH: 'Ш',
    TS: 'Ц',
    YA: 'Я',
    YU: 'Ю',
    YO: 'Ё',
    PH: 'Ф',
    KS: 'КС',
  }
  const letters = [
    'А',
    'Б',
    'К',
    'Д',
    'Е',
    'Ф',
    'Г',
    'Х',
    'И',
    'ДЖ',
    'К',
    'Л',
    'М',
    'Н',
    'О',
    'П',
    'К',
    'Р',
    'С',
    'Т',
    'У',
    'В',
    'В',
    'КС',
    'Ы',
    'З',
  ]
  return s.replace(
    new RegExp(Object.keys(pairs).join('|') + '|[A-Z]', 'g'),
    (part) => pairs[part] ?? letters[part.charCodeAt(0) - 65],
  )
}
