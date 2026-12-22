import { type Card, type Decision, type Row, type Option, maybe, sure, unsure } from '../model'
import {
  normalize,
  validInn,
  compatible,
  likeness,
  namesOf,
  compact,
  base,
  generic,
  cyrillicVariant,
  spellingVariants,
  additionalQueries,
} from './legacy.js'
import { locality, unsafe, usable } from './input'
export const profile = {
  version: '2.0.1',
  equal: 0.97,
  alias: 0.96,
  floor: 0.54,
  window: 0.18,
  nearGap: 0.06,
  gap: 0.1,
  min: 0.85,
  short: 9,
  pair: 0.83,
}
export const identity = (c: Card) =>
  (c.ogrn || c.inn) + '|' + (c.branch === 'BRANCH' ? 'ф' + (c.kpp || c.place) : '')
export const uniqueCards = (hits: Card[]) => Array.from(new Map(hits.map((c) => [identity(c), c])).values())
const digits = (s: string) => s.match(/\d+/g)?.join('|') || ''
const official = (c: Card) => [c.short, c.full].filter(Boolean).map(normalize)
export const consistent = (a: Card, b: Card) =>
  a.inn === b.inn &&
  (!a.ogrn || a.ogrn === b.ogrn) &&
  !!a.type &&
  a.type === b.type &&
  a.status === b.status &&
  !!a.status &&
  (!a.kpp || a.kpp === b.kpp) &&
  a.branch === b.branch &&
  official(a).some((n) => official(b).includes(n))

export function evaluate(r: Row, c: Card, variant = ''): Option {
  const title = r.title,
    key = normalize(title),
    names = namesOf(c)
  const exact = !!key && official(c).includes(key)
  const city = !r.city || !c.cities.length ? 0 : c.cities.some((x) => locality(x) === r.city) ? 1 : -1
  const match = !!title && compatible(title, c)
  const typeOk = c.inn.length === 12 ? c.type === 'INDIVIDUAL' : c.type === 'LEGAL'
  const goodNumbers = !key || names.names.some((n) => digits(n) === digits(title))
  const blocked =
    !validInn(c.inn) ||
    !typeOk ||
    !c.label ||
    !official(c).length ||
    !!(r.kpp && r.kpp !== c.kpp) ||
    (!!title && (!match || !goodNumbers))
  let score = Math.max(
    0,
    ...names.names.map((n) => likeness(key, n)),
    names.aliases.some((n: string) => compact(key) === compact(n)) ? profile.alias : 0,
  )
  if (
    variant &&
    !blocked &&
    digits(title) === digits(variant) &&
    names.names.some((n) => compact(base(n)) === compact(base(variant)))
  )
    score = Math.max(score, 0.97)
  if (blocked) score = 0
  const why = [
    !typeOk || !official(c).length
      ? 'Нет официального имени или неверный тип'
      : !goodNumbers
        ? 'Различаются номера объектов'
        : title && !match
          ? 'Другая форма, тип или связанная организация'
          : !title
            ? 'По номеру'
            : exact
              ? 'Точное официальное имя'
              : score >= 0.85
                ? 'Похожие названия'
                : 'Название отличается',
    r.number ? (r.number === c.inn || r.number === c.ogrn ? 'Номер совпал' : 'Другой номер') : '',
    r.kpp ? (r.kpp === c.kpp ? 'КПП совпал' : 'Другой КПП') : '',
    !r.city ? '' : city === 1 ? 'Город совпал' : city < 0 ? 'Другой город' : 'Город неизвестен',
    c.branch === 'BRANCH' ? 'Филиал' : '',
    c.status !== 'ACTIVE' ? 'Не действует или меняет статус' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return { ...c, exact, score, city, why, blocked }
}
export function rank(r: Row, hits: Card[], variant = '') {
  return uniqueCards(hits)
    .map((c) => evaluate(r, c, variant))
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.exact) - Number(a.exact) ||
        b.city - a.city ||
        Number(a.branch === 'BRANCH') - Number(b.branch === 'BRANCH'),
    )
}
export const uncertain = (
  reason: string,
  options: Option[] = [],
  conflict = false,
  method = 'Проверить совпадение',
): Decision => ({ confidence: unsure, reason, options, method, conflict })
function choose(
  selected: Option,
  options: Option[],
  strong: boolean,
  method: string,
  reason: string,
): Decision {
  return { selected, confidence: strong ? sure : maybe, options, method, reason }
}
export function fromNumber(r: Row, hits: Card[], partial: boolean): Decision {
  const options = rank(r, hits)
  const owners = options.filter(
    (c) =>
      validInn(c.inn) &&
      (r.number.length > 12 ? c.ogrn === r.number : c.inn === r.number) &&
      (r.kpp ? c.kpp === r.kpp : c.branch !== 'BRANCH') &&
      ([12, 15].includes(r.number.length) ? c.type === 'INDIVIDUAL' : c.type === 'LEGAL'),
  )
  const owner = owners[0]
  const fail = (reason: string) => ({ ...uncertain(reason, options, true, 'По номеру'), owner, partial })
  if (!owner)
    return hits.length
      ? fail('Ответ не подтвердил номер, тип или КПП')
      : uncertain('Не найдено по указанному номеру', options, false, 'По номеру')
  if (partial || owners.length > 1)
    return fail(
      partial ? 'Неполная выдача. Уточните реквизиты' : 'Несколько регистраций. Выберите организацию',
    )
  if (
    r.conflict ||
    (r.problem && r.kind !== 'Восстановлен ведущий ноль') ||
    (r.ogrn && owner.ogrn !== r.ogrn)
  )
    return fail('Противоречивые реквизиты. Сверьте владельца номера')
  const phrase = normalize(r.title).replace(/^(?:ГБУЗ?|ГКУ|ФГБУ|МБУ) [А-Я]{2,3} /, '')
  const contained =
    phrase.length >= 16 &&
    phrase.includes(' ') &&
    owner.names.some((n) => (' ' + normalize(n) + ' ').includes(' ' + phrase + ' '))
  if (
    owner.blocked ||
    owner.city < 0 ||
    (r.title && (!usable(r.title) || (owner.score < profile.pair && !contained)))
  )
    return fail(
      owner.city < 0
        ? 'Город владельца номера отличается'
        : 'Имя или тип не совпадает с карточкой владельца номера',
    )
  const certain = r.kind === 'ИНН' && r.number === owner.inn && (!r.title || owner.exact)
  const reason = certain
    ? 'Подтверждён исходный ИНН' + (r.title ? ' и официальное имя' : '')
    : r.problem ||
      (r.kind !== 'ИНН' ? 'ИНН получен по ОГРН. Проверьте запись' : 'ИНН совпал, название совпало частично')
  return { ...choose(owner, options, certain, r.kind, reason), owner, certain }
}
export function fromName(
  r: Row,
  hits: Card[],
  exactOnly: boolean,
  partial: boolean,
  variant = '',
  method = 'По сходству',
): Decision | null {
  const all = rank(r, hits, variant)
  const ranked = all.filter((o) => !o.blocked && o.city >= 0)
  const list = ranked.filter((o, i) => ranked.findIndex((p) => (o.ogrn || o.inn) === (p.ogrn || p.inn)) === i)
  const top = list[0]
  const failed = (reason: string, conflict = false) =>
    uncertain(reason, all, conflict, top?.exact ? 'Точное название' : 'Проверить совпадение')
  if (r.problem) return failed(r.problem + '. Проверьте кандидатов вручную', true)
  if (partial) return { ...failed('Показана только часть выдачи. Уточните поиск'), partial: true }
  if (!hits.length) return failed('Не найдено')
  if (!top) return failed('Не совпадают форма, город, тип или номер объекта', true)
  const general = generic(r.title)
  const rivals = list.slice(1)
  if (exactOnly) {
    if (
      top.exact &&
      top.status === 'ACTIVE' &&
      top.branch !== 'BRANCH' &&
      !general &&
      (!r.city || top.city === 1) &&
      !rivals.some((o) => o.exact || o.score >= profile.equal)
    )
      return choose(
        top,
        all,
        true,
        'Точное название',
        'Единственное действующее точное совпадение' + (r.city ? ' в указанном городе' : ''),
      )
    return null
  }
  const close = list.filter((o) => o.score >= Math.max(profile.floor, top.score - profile.window))
  const active = close.filter((o) => o.status === 'ACTIVE' && o.score >= 0.94)
  if (
    method === 'По расшифровке' &&
    (compact(r.title).length < 4 ||
      top.score < 0.96 ||
      top.status !== 'ACTIVE' ||
      (!top.names.some((n) => normalize(n).split(' ').includes(normalize(r.title))) &&
        !top.bare.some((n) => normalize(n).split(' ').includes(normalize(r.title)))))
  )
    return failed('Возможная расшифровка. Сверьте её вручную')
  if (
    !general &&
    active.length === 1 &&
    active[0].score >= 0.97 &&
    close.some((o) => o.score >= 0.97 && o.status === 'LIQUIDATED') &&
    close.every((o) => o === active[0] || o.score < 0.94 || o.status === 'LIQUIDATED')
  )
    return choose(active[0], all, false, 'По статусу', 'Среди одноимённых организаций действует одна')
  const next = rivals.find((o) => o.inn !== top.inn)
  if (
    rivals.some((o) => o.inn === top.inn && o.score >= 0.85) ||
    (next &&
      (next.score >= profile.alias ||
        top.score - next.score < (top.score >= profile.equal ? profile.nearGap : profile.gap)))
  )
    return failed(
      close.length > 1
        ? 'Несколько близких кандидатов (' + close.length + '). Сверьте адрес или ОГРН'
        : 'Недостаточно оснований для выбора. Уточните название',
    )
  if (
    top.score < profile.min ||
    (top.score < profile.alias && compact(base(r.title)).length < profile.short) ||
    (general && !variant) ||
    (top.branch === 'BRANCH' && !r.kpp)
  )
    return failed('Недостаточно оснований для выбора. Уточните название')
  if (!top.exact && top.status !== 'ACTIVE') return failed('Нет действующего точного совпадения')
  if (
    variant &&
    method === 'По головной организации' &&
    (!official(top).includes(normalize(variant)) || top.branch !== 'MAIN')
  )
    return failed('Головная организация не подтверждена')
  if (method === 'Транслитерация' && top.score < 0.97) return failed('Транслитерация не подтвердилась')
  return {
    ...choose(
      top,
      all,
      false,
      method,
      variant
        ? 'Проверен вариант «' + variant + '». Сверьте название'
        : r.city && !top.city
          ? 'Город не указан в DaData'
          : top.status !== 'ACTIVE'
            ? 'Проверьте статус организации'
            : 'Совпадение после упрощения названия. Проверьте отличия',
    ),
    variant,
  }
}
export function variants(r: Row, spelling: Map<string, Set<unknown>>, aliases: Record<string, string[]>) {
  const key = normalize(r.title),
    simple = base(key),
    queries = new Map<string, string>()
  const add = (q: string, method: string) => {
    if (
      q &&
      normalize(q) !== key &&
      usable(q) &&
      !unsafe(q) &&
      digits(r.title) === digits(q) &&
      !queries.has(q)
    )
      queries.set(q, method)
  }
  if (/ФИЛИАЛ/.test(key)) {
    const legal = key
      .match(/(?:^| )((?:ООО|АО|ОАО|ПАО|ЗАО|ФГУП|ГУП|МУП|ФГБУ|ФГ[БА]ОУ ВО) .+)/)?.[1]
      ?.split(/ ФИЛИАЛ| В Г /)[0]
    if (legal && legal.length >= 7 && !legal.includes('ФИЛИАЛ')) add(legal, 'По головной организации')
  }
  for (const v of aliases[compact(simple)] || []) add(v, 'По расшифровке')
  add(cyrillicVariant(r.title), 'Транслитерация')
  add(simple.replace(/(^| )ИТ(?= |$)/g, '$1ИНФОРМАЦИОННЫЕ ТЕХНОЛОГИИ'), 'Упрощённое название')
  add(r.title.replace(/\s*\([^()]*\)\s*$/, ''), 'Без пояснения')
  for (const v of spellingVariants(r.title, spelling)) add(v, 'Возможная опечатка')
  for (const v of additionalQueries(r)) add(v, 'Уточнение')
  return [...queries].slice(0, 5)
}
