import { maybe, type Card, type Decision, type Option, type Row } from '../model'
import { base, compact, generic, normalize, likeness } from './legacy.js'
import { locality, unsafe, usable } from './input'
import { consistent, identity, profile, rank, uniqueCards, variants } from './match'
import type { Lookup } from './resolve'

const official = (c: Card) => [c.short, c.full].filter(Boolean).map(normalize)
const digits = (s: string) => s.match(/\d+/g)?.join('|') || ''
const formal = /^(?:ООО|АО|ОАО|ПАО|ЗАО|ФГУП|ГУП|МУП|ФГБУ|ГБУЗ|ГБУ|МКУ|ФКУ|ГКУ|ФГАУ|НКО|АНО) (.+)$/
const sameOrg = (a: Card, b: Card) => a.inn === b.inn && a.ogrn === b.ogrn
const canonical = (s: string) =>
  normalize(s)
    .replace(/^ОБЩЕСТВО С ОГРАНИЧЕННОЙ ОТВЕТСТВЕННОСТЬЮ /, 'ООО ')
    .replace(/^ПУБЛИЧНОЕ АКЦИОНЕРНОЕ ОБЩЕСТВО /, 'ПАО ')
    .replace(/^АКЦИОНЕРНОЕ ОБЩЕСТВО /, 'АО ')
    .replace(/^ФЕДЕРАЛЬНОЕ ГОСУДАРСТВЕННОЕ УНИТАРНОЕ ПРЕДПРИЯТИЕ /, 'ФГУП ')

// Уточняем только близкое написание того же имени. Нельзя добавлять
// различающие числа или превращать короткое общее имя в полный запрос.
function spellings(r: Row, lead: Option) {
  const query = canonical(r.title)
  if (generic(r.title) || /^(?:Д С|ДЕТСАД|ДЕТСКИЙ САД|ШКОЛА|ЦРБ|СОШ) /.test(query)) return []
  const simple = compact(base(query))
  const seen = new Set([r.title.toUpperCase()])
  const results: string[] = []
  for (const name of [lead.short, lead.full, ...lead.bare]) {
    if (
      !name ||
      !usable(name) ||
      unsafe(name) ||
      seen.has(name.toUpperCase()) ||
      digits(r.title) !== digits(name)
    )
      continue
    const normal = canonical(name)
    const target = compact(base(normal))
    const spelling = likeness(query, normal)
    if (
      target !== simple &&
      (simple.length < profile.short ||
        spelling < profile.min ||
        Math.min(target.length, simple.length) < 0.8 * Math.max(target.length, simple.length))
    )
      continue
    if (formal.test(query) && query.split(' ')[0] !== normal.split(' ')[0]) continue
    seen.add(name.toUpperCase())
    results.push(name)
  }
  return results.slice(0, 2)
}

// Короткого имени без формы недостаточно. Для полного краткого имени
// дополнительно нужны точная форма, действующая запись и проверка по номеру.
function named(r: Row, o: Option) {
  // Не достраиваем название сети до конкретной региональной организации.
  const title = normalize(r.title)
  if (
    !o.exact &&
    o.cities.some((city) => {
      const word = ' ' + locality(city) + ' '
      return (
        word.length >= 5 &&
        !(' ' + title + ' ').includes(word) &&
        (' ' + normalize(o.label) + ' ').includes(word)
      )
    })
  )
    return false
  if (!generic(r.title))
    return o.score >= (compact(base(r.title)).length < profile.short ? profile.alias : profile.min)
  const rest = normalize(r.title).match(formal)?.[1]
  return (
    !!rest &&
    o.exact &&
    compact(rest).length >= 3 &&
    /[А-ЯA-Z]/.test(rest) &&
    !/^(?:СОШ|ЦРБ|МФЦ|ССМП|ШКОЛА|ПОЛИКЛИНИКА|ГИМНАЗИЯ|ЛИЦЕЙ|ДЕТСКИЙ САД)(?: \d+)?$/.test(rest)
  )
}
function rival(a: Option, b: Option) {
  if (b.blocked || b.city < 0 || sameOrg(a, b)) return false
  if (a.score >= profile.equal && b.status === 'LIQUIDATED' && b.score >= profile.equal) return false
  return (
    b.score >= profile.alias || a.score - b.score < (a.score >= profile.equal ? profile.nearGap : profile.gap)
  )
}

// Единственный допустимый исход — предварительная гипотеза. До переноса
// resolve проверяет её вторым методом DaData и сверяет все реквизиты.
export async function refineName(
  r: Row,
  d: Decision,
  get: Lookup,
  aliases: Record<string, string[]>,
): Promise<Decision | undefined> {
  if (
    r.problem ||
    r.number ||
    r.kpp ||
    r.city ||
    r.conflict ||
    r.state === 'Пропущено' ||
    d.conflict ||
    d.selected ||
    !usable(r.title) ||
    unsafe(r.title)
  )
    return
  const key = normalize(r.title)
  const simple = compact(base(key))
  if (simple.length < 3 || /^(ИП |ГКФХ |ИНДИВИДУАЛЬНЫЙ ПРЕДПРИНИМАТЕЛЬ )/.test(key)) return
  const known = rank(r, d.options)
  const possible = known.filter(
    (o) => !o.blocked && o.status === 'ACTIVE' && o.type === 'LEGAL' && named(r, o),
  )
  const top = possible[0]
  const lead = top && !known.some((b) => rival(top, b)) ? top : undefined
  const special = variants(r, new Map(), aliases).filter(([, method]) =>
    ['По головной организации', 'Транслитерация', 'По расшифровке'].includes(method),
  )
  // Не пытаемся выделить одного из нескольких равносильных одноимённых юрлиц.
  if (!lead && !special.length) return
  if (possible.some((x) => x.score >= profile.alias && !sameOrg(x, top))) return
  const source = await get('suggest', { query: r.title, count: 20 })
  if (source.size !== source.cards.length || (source.partial && source.size < 20)) return
  let all = uniqueCards([...known, ...source.cards])
  let partial = !!d.partial
  const active = async (query: string, main: boolean) => {
    const a = await get('suggest', {
      query,
      count: 20,
      type: 'LEGAL',
      status: ['ACTIVE'],
      ...(main ? { branch_type: 'MAIN' as const } : {}),
    })
    partial ||= a.partial
    all = uniqueCards([...all, ...a.cards])
    return a
  }
  const offer = (o: Option, method: string, reason: string, variant = ''): Decision | undefined => {
    if (!o.ogrn || o.status !== 'ACTIVE' || o.type !== 'LEGAL' || o.blocked || !o.label) return
    const options = rank(r, all, variant)
    if (options.some((b) => rival(o, b))) return
    if (known.some((b) => identity(o) === identity(b) && !consistent(b, o))) return
    return { selected: o, confidence: maybe, method, reason, variant, options, partial }
  }
  if (lead) {
    const branch = lead.branch === 'BRANCH'
    const complete = source.cards.find((c) => identity(c) === identity(lead) && consistent(lead, c))
    // Неоднозначный дополнительный запрос нельзя использовать для выбора.
    // Достаточное свидетельство должно быть в отдельном полном ответе.
    let proof = source
    let label = r.title
    if (source.partial || !complete) {
      proof = await active(r.title, !branch)
      if (proof.size !== proof.cards.length) return
      if (!branch)
        for (const expanded of spellings(r, lead)) {
          if (!proof.partial && proof.cards.some((c) => consistent(lead, c))) break
          label = expanded
          proof = await active(label, true)
          if (proof.size !== proof.cards.length) return
        }
    }
    const candidate = rank(r, proof.cards).find((o) => identity(o) === identity(lead) && consistent(lead, o))
    if (
      !proof.partial &&
      candidate &&
      named(r, candidate) &&
      (!branch || (candidate.exact && candidate.kpp && !generic(r.title)))
    ) {
      const match = offer(
        candidate,
        label !== r.title
          ? 'Вариант написания'
          : branch
            ? 'Точное имя филиала'
            : generic(r.title)
              ? 'Название с правовой формой'
              : 'Уточнение названия',
        label !== r.title
          ? 'Проверено написание «' + label + '» среди действующих юрлиц. Сверьте отличия'
          : branch
            ? 'Точное официальное название филиала, проверены КПП и головная организация'
            : generic(r.title)
              ? 'Точное сокращённое название с формой. Проверьте сокращение'
              : proof === source
                ? 'Совпадение в полном ответе на исходное название. Проверьте отличия'
                : 'Совпадение в уточнённой выдаче действующих юрлиц. Сверьте адрес и статус',
        label === r.title ? '' : label,
      )
      if (match) return match
    }
  }
  for (const [q, how] of special) {
    const alias = how === 'По расшифровке',
      parent = how === 'По головной организации'
    if (alias && (simple.length < 4 || (aliases[simple]?.length || 0) !== 1)) continue
    if (parent && generic(q)) continue
    const ans = await active(q, true)
    if (ans.partial || !ans.size) continue
    const typed = { ...r, title: q }
    const matches = rank(typed, ans.cards).filter(
      (o) =>
        !o.blocked &&
        o.status === 'ACTIVE' &&
        o.type === 'LEGAL' &&
        o.branch === 'MAIN' &&
        o.score >= profile.equal,
    )
    if (matches.length !== 1) continue
    const match = matches[0]
    if (parent && !official(match).includes(normalize(q))) continue
    const original = rank(r, [match])[0]
    if (original.blocked) continue
    if (
      alias &&
      !(
        original.score >= profile.min ||
        official(match).some((n) => (' ' + n + ' ').includes(' ' + base(key) + ' '))
      )
    )
      continue
    if (
      known.some(
        (o) =>
          o.status === 'ACTIVE' && !o.blocked && !sameOrg(match, o) && (o.exact || o.score >= profile.min),
      )
    )
      continue
    const candidate = rank(r, [match], q)[0]
    if (candidate.score < profile.equal || rank(typed, all).some((o) => rival(match, o))) continue
    const result = offer(
      candidate,
      how,
      parent
        ? 'Выделено точное название головной организации. Сверьте принадлежность филиала'
        : 'Проверен вариант «' + q + '» среди действующих юрлиц. Уточните связь с исходным названием',
      q,
    )
    if (result) return result
  }
  d.options = rank(r, all)
  d.partial = partial
  if (d.options.length && d.reason === 'Не найдено')
    d.reason = 'Недостаточно оснований для выбора. Уточните название'
}
