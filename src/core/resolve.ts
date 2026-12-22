import {
  type Answer,
  type Method,
  type Query,
  type Card,
  type Row,
  type Decision,
  type Config,
  unsure,
  sure,
} from '../model'
import { byId, Failure } from './api'
import { consistent, fromName, fromNumber, rank, uncertain, uniqueCards, variants, identity } from './match'
import { locality, usable } from './input'
import { validInn } from './legacy.js'
import { refineName } from './refine'
export type Lookup = (method: Method, body: Query) => Promise<Answer>
export async function head(c: Card, get: Lookup): Promise<Card> {
  if (c.branch !== 'BRANCH' || c.type === 'INDIVIDUAL') return c
  const a = await get('findById', byId(c.inn))
  const records = a.cards.filter(
    (o) => o.inn === c.inn && o.branch === 'MAIN' && (!c.ogrn || c.ogrn === o.ogrn),
  )
  if (records.length !== 1 || a.partial)
    throw new Failure('HEAD', 'Не удалось подтвердить головную организацию')
  const x = records[0]
  return { ...c, okved: x.okved, okvedType: x.okvedType, okveds: x.okveds }
}
export async function verify(c: Card, get: Lookup, kpp = '') {
  if (!validInn(c.inn) || (c.branch === 'BRANCH' && !c.kpp)) return
  const answer = await get('findById', byId(c.inn, kpp || (c.branch === 'BRANCH' ? c.kpp : '')))
  const matches = uniqueCards(answer.cards).filter((x) => consistent(c, x))
  if (answer.partial || matches.length !== 1) return
  return head(matches[0], get)
}
// Один этап одной строки. При остановке его можно переиграть из кэша успешных шагов.
export async function resolve(
  r: Row,
  config: Config,
  lookup: Lookup,
  spelling = new Map(),
  aliases: Record<string, string[]> = {},
): Promise<Decision | null> {
  let date = '',
    cached = false,
    partial = !!r.partial
  const get: Lookup = async (m, b) => {
    const a = await lookup(m, b)
    date = a.date
    cached ||= !!a.cached
    const line =
      (m === 'suggest' ? (b.status ? 'Действующие юрлица' : 'По названию') : 'По номеру') +
      ' «' +
      b.query +
      '» · ' +
      a.size +
      ' вариантов' +
      (a.partial ? ' · неполная выдача' : '') +
      (a.cached ? ' · кэш' : '') +
      ' · ' +
      a.date
    if (!r.trace.includes(line)) r.trace.push(line)
    return a
  }
  const finish = (d: Decision) => ({
    ...d,
    date: date || d.selected?.date || d.options[0]?.date,
    cached,
    partial: partial || d.partial,
  })
  const suggest = (query: string) => get('suggest', { query, count: 20 })
  if (r.number) {
    const a = await get('findById', byId(r.number, r.kpp))
    const result = fromNumber(r, a.cards, a.partial)
    if (result.confidence === unsure && usable(r.title) && !r.conflict) {
      const alt = await suggest(r.title)
      result.options = rank(r, [...a.cards, ...alt.cards])
      result.conflict = true
      if (alt.cards.length && !result.owner)
        result.reason = 'Указанный номер не подтверждён. Есть варианты по названию'
      partial = alt.partial
    }
    if (result.selected && r.kpp)
      try {
        result.selected = await head(result.selected, get)
      } catch (e) {
        if (!(e instanceof Failure) || e.code !== 'HEAD') throw e
        result.codeError = e.message
        result.selected = { ...result.selected, okved: '', okveds: [] }
      }
    return finish(result)
  }
  let hits = r.hits || [],
    decision: Decision | null = null
  if (!r.hits) {
    const first = await suggest(r.title)
    hits = first.cards
    partial = first.partial
    if ((new Set(hits.map((o) => o.inn)).size > 1 || partial) && r.city) {
      const refined = await suggest(r.title + ' ' + r.values.city)
      partial =
        refined.partial ||
        (partial &&
          !refined.cards.some(
            (o) =>
              o.cities.some((t) => locality(t) === r.city) && hits.some((x) => identity(x) === identity(o)),
          ))
      hits = uniqueCards([...hits, ...refined.cards])
    }
    r.hits = hits
    r.partial = partial
  }
  if (r.phase === 1) {
    decision = fromName(r, hits, true, partial)
    if (!decision?.selected && config.indirect && !r.problem && !partial) {
      r.phase = 2
      return null
    }
    decision ??= uncertain('Нет единственного точного совпадения', rank(r, hits))
  } else {
    let variant = '',
      method = 'По сходству'
    const expanded = new Set<string>()
    const first = rank(r, hits)
    for (const [q, how] of variants(r, spelling, aliases)) {
      const special = ['По головной организации', 'Транслитерация', 'По расшифровке'].includes(how)
      if (!special && (first[0]?.score || 0) >= 0.96) continue
      const a = await suggest(q)
      partial ||= a.partial
      hits = uniqueCards([...hits, ...a.cards])
      r.trace.push(how + ' · ' + q)
      if ((special || how === 'Без пояснения') && a.cards.length) {
        variant = q
        method = how
        if (how === 'По расшифровке')
          for (const o of rank(r, a.cards, q)) if (!o.blocked && o.score >= 0.96) expanded.add(o.inn)
      }
      if (
        (variant && how !== 'По расшифровке') ||
        (!special && rank(r, a.cards).some((x) => x.score >= 0.96))
      )
        break
    }
    decision =
      expanded.size > 1
        ? uncertain('Расшифровки соответствуют разным ИНН', rank(r, hits), true)
        : fromName(r, hits, false, partial, variant, method)!
  }
  if (config.indirect && !decision.selected && !decision.conflict) {
    decision.partial = partial || decision.partial
    const refined = await refineName(r, decision, get, aliases)
    if (refined) decision = refined
  }
  if (decision.selected) {
    let selected: Card | undefined
    try {
      selected = await verify(decision.selected, get, r.kpp)
    } catch (e) {
      if (!(e instanceof Failure) || e.code !== 'HEAD') throw e
      if (decision.method === 'Точное имя филиала')
        return finish(uncertain('Не удалось подтвердить головную организацию', decision.options, true))
      decision.codeError = e.message
      selected = { ...decision.selected, okved: '', okveds: [] }
    }
    if (
      !selected ||
      (decision.confidence === sure &&
        (!rank(r, [selected])[0]?.exact || (r.city && !selected.cities.some((x) => locality(x) === r.city))))
    )
      return finish(
        uncertain('Обратная проверка не подтвердила реквизиты, город или статус', decision.options, true),
      )
    decision.selected = selected
    decision.reason += '. ИНН проверен в DaData'
  }
  return finish(decision)
}
