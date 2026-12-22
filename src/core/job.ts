import { basename } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import {
  chosen,
  acceptedByUser,
  confirmed,
  confidenceOf,
  certainOf,
  orgStatus,
  manual,
  maybe,
  sure,
  unsure,
  version,
  type Card,
  type Dictionary,
  type Summary,
  type Stats,
  type Display,
  type Row,
  type Answer,
  type Query,
  type Method,
  type Action,
} from '../model'
import { hash, Failure, byId, type Call } from './api'
import { activity, validCode } from './industry'
import { buildIndex, identifier, validInn } from './legacy.js'
import abbreviations from './aliases.json'
import { resolve } from './resolve'
import { rank, identity } from './match'
import { unsafe } from './input'
import type { Meta, Store } from './store'

export function stats(rows: Row[]) {
  const s: Stats = {
    total: rows.length,
    done: 0,
    skipped: 0,
    errors: 0,
    sure: 0,
    maybe: 0,
    unsure: 0,
    certain: 0,
    manual: 0,
    conflicts: 0,
    noCode: 0,
    noRule: 0,
    pairs: 0,
  }
  for (const r of rows) {
    if (r.state === 'Пропущено') s.skipped++
    if (r.state === 'Ошибка' && !acceptedByUser(r)) s.errors++
    if (manual(r)) s.manual++
    if (r.state !== 'Готово' && !acceptedByUser(r)) continue
    s.done++
    const confidence = confidenceOf(r)
    if (confidence === sure || confidence === confirmed) s.sure++
    if (confidence === maybe) s.maybe++
    if (confidence === unsure) s.unsure++
    if (certainOf(r)) s.certain++
    if ((r.result.conflict && !acceptedByUser(r)) || r.activity?.choices) s.conflicts++
    if (!r.activity?.code) s.noCode++
    if (r.activity?.status === 'Код не найден в справочнике') s.noRule++
    if (r.number && r.title && r.result.confidence) s.pairs++
  }
  return s
}
function display(r: Row): Display {
  const c = chosen(r),
    a = r.activity,
    d = r.result
  return {
    n: r.n,
    id: r.values.id || '',
    name: r.values.name || '',
    inn: r.values.inn || r.values.ogrn || '',
    city: r.values.city || '',
    proposal: c?.label || '',
    newInn: c?.inn || '',
    code: a?.code || '',
    industry: a?.title || '',
    confidence: confidenceOf(r) || '',
    certain: certainOf(r),
    reason: [acceptedByUser(r) ? manual(r) : d.reason, a?.warning].filter(Boolean).join(' · '),
    source: [a?.source, d.cached ? 'Кэш' : ''].filter(Boolean).join(' · '),
    status: orgStatus(c || d.owner),
    state: acceptedByUser(r) ? 'Готово' : r.state,
    manual: manual(r),
    options: d.options.length,
    conflict: !acceptedByUser(r) && !!d.conflict,
    problem: !!r.problem,
    rule: a?.status || '',
    changed: !!r.changed,
  }
}
export const matches = (r: Display, f: string) => {
  switch (f) {
    case 'Все строки':
      return true
    case 'На разбор':
      return (
        !r.manual &&
        (r.confidence === maybe ||
          r.confidence === unsure ||
          r.rule === 'Конфликт отраслей' ||
          r.rule === 'Код не найден в справочнике' ||
          r.state === 'Ошибка')
      )
    case sure:
      return r.confidence === sure || r.confidence === confirmed
    case '100% по ИНН':
      return r.certain
    case 'Конфликт':
      return r.conflict
    case 'Несколько кандидатов':
      return r.options > 1
    case 'Проблема с номером':
      return r.problem
    case 'Не найдено':
      return r.reason.includes('Не найдено')
    case 'Не проверено':
      return !r.confidence
    case 'Без ОКВЭД':
      return !r.code
    case 'Нет правила':
      return r.rule === 'Код не найден в справочнике'
    case 'Конфликт отраслей':
      return r.rule === f
    case 'Решено вручную':
      return !!r.manual
    case 'Изменённые отрасли':
      return r.changed
    default:
      return r.confidence === f || r.state === f
  }
}
type Remote = (call: Call) => Promise<{ answer: Answer; used: number }>
type Page = { query: string; filter: string; sort: keyof Display; desc: boolean; offset: number }
export class Job {
  running = false
  paused = false
  offline = false
  stage = 'Подготовлено'
  message = ''
  used = 0
  revision = 0
  private start = 0
  private startDone = 0
  private last = 0
  private cache = new Map<string, Answer>()
  private pending = new Map<string, Promise<Answer>>()
  private view: { key: string; rows: Display[] } = { key: '', rows: [] }
  private extra = new Map<number, Card[]>()
  private searchId = 0
  private bad = new Map<string, Failure>()
  constructor(
    public meta: Meta,
    public rows: Row[],
    public store: Store,
    public remote: Remote,
    public notify: (s: Summary) => void = () => {},
    public aliases: Record<string, string[]> = abbreviations,
  ) {}
  pendingActivities() {
    const groups = new Map<string, Row[]>()
    const c = this.meta.config
    if (c.local || (!c.getCode && !c.getIndustry)) return groups
    for (const row of this.rows) {
      const a = row.action
      if (a?.kind !== 'accept' || !a.selected || a.refresh !== 'pending') continue
      const inn = a.selected.inn
      if (!groups.has(inn)) groups.set(inn, [])
      groups.get(inn)!.push(row)
    }
    return groups
  }
  async refreshActivities() {
    if (this.running) throw Error('Сначала поставьте проверку на паузу.')
    const groups = this.pendingActivities()
    let updated = 0
    try {
      for (const [inn, rows] of groups) {
        const answer = await this.lookup('findById', byId(inn), true, true)
        if (answer.partial) continue
        this.store.transaction(() => {
          for (const row of rows) {
            const action = row.action!,
              card = action.selected!
            const matches = answer.cards.filter(
              (c) => c.inn === inn && c.branch !== 'BRANCH' && (!card.ogrn || c.ogrn === card.ogrn),
            )
            if (matches.length !== 1) continue
            const fresh = matches[0]
            const previous = row.activity
            row.action = {
              ...action,
              refresh: 'done',
              selected: {
                ...card,
                okved: fresh.okved,
                okvedType: fresh.okvedType,
                okveds: fresh.okveds,
                date: fresh.date,
              },
            }
            row.activity = activity(row, this.meta.dict, undefined, this.meta.config)
            row.changed = row.activity.code !== previous?.code || row.activity.title !== previous?.title
            this.store.put(this.meta, row)
            updated++
          }
        })
      }
    } finally {
      this.publish(true)
    }
    return { updated, remaining: this.pendingActivities().size }
  }
  summary(): Summary {
    const groups = this.pendingActivities()
    const s = stats(this.rows),
      m = this.meta,
      elapsed = Date.now() - this.start
    return {
      ...s,
      pendingInns: groups.size,
      pendingRows: [...groups.values()].reduce((sum, list) => sum + list.length, 0),
      id: m.id,
      file: basename(m.path),
      sheet: m.config.sheet,
      date: m.date,
      stage: this.stage,
      message: this.message,
      running: this.running,
      trial: m.config.trial,
      persist: m.config.persist,
      used: this.used,
      hits: m.hits,
      getCode: m.config.getCode !== false && !m.config.local,
      getIndustry: m.config.getIndustry !== false,
      industry: m.dict?.name || 'ОКВЭД-2',
      budget: m.config.budget,
      log: m.config.log,
      risk: m.risk,
      eta:
        this.running && s.done > this.startDone
          ? Math.round(
              ((elapsed / 1000) * (s.total - s.done - s.skipped - s.errors)) / (s.done - this.startDone),
            )
          : 0,
    }
  }
  publish(force = false) {
    if (!force && Date.now() - this.last < 400) return
    this.last = Date.now()
    this.revision++
    const s = this.summary()
    this.store.save(this.meta, s)
    this.notify(s)
  }
  init() {
    this.store.transaction(() => {
      this.store.save(this.meta, this.summary())
      for (const r of this.rows) this.store.put(this.meta, r)
    })
  }
  async lookup(method: Method, body: Query, manual = false, fresh = false): Promise<Answer> {
    const m = this.meta
    if (!manual && this.paused) throw new Failure('PAUSE', 'Приостановлено')
    const k = hash(
      JSON.stringify([
        version,
        m.account,
        method,
        { ...body, query: body.query.trim().replace(/\s+/g, ' ').toUpperCase() },
      ]),
    )
    if (!fresh && this.bad.has(k)) throw this.bad.get(k)
    const old = this.cache.get(k) || (m.config.persist ? this.store.get(m.id, k) : undefined)
    if (!fresh && old) {
      m.hits++
      return { ...old, cached: true }
    }
    if (this.offline && !manual) throw new Failure('MISS', 'Нет ответа в кэше')
    const current = this.pending.get(k)
    if (current) {
      m.hits++
      return { ...(await current), cached: true }
    }
    const task = this.remote({ method, body, id: m.id, budget: m.config.budget, account: m.account, manual })
      .then(({ answer, used }) => {
        this.used = Math.max(this.used, used)
        if (m.config.persist) this.store.answer(m.id, k, answer)
        else this.cache.set(k, answer)
        return answer
      })
      .catch((e) => {
        if (['400', '413'].includes(e.code)) this.bad.set(k, e)
        throw e
      })
      .finally(() => this.pending.delete(k))
    this.pending.set(k, task)
    return task
  }
  stop(message = 'Проверка приостановлена') {
    this.paused = true
    this.message = message
    this.stage = 'Завершаем текущие запросы'
    this.publish(true)
  }
  async run(offline = false) {
    if (this.running) throw Error('Проверка уже запущена.')
    this.running = true
    this.paused = false
    this.offline = offline
    this.message = ''
    this.start = Date.now()
    this.startDone = stats(this.rows).done
    try {
      for (const phase of [1, 2, 3]) {
        if (this.paused) break
        const work = this.rows.filter(
          (r) => ['Ожидает', 'Остановлено'].includes(r.state) && r.phase === phase,
        )
        if (!work.length) continue
        this.stage = offline
          ? 'Заполняем из кэша'
          : ['', 'Точные названия и пары', 'Косвенные совпадения', 'Названия по номеру'][phase]
        this.publish(true)
        const sizes = new Map<string, number>()
        for (const r of work) sizes.set(r.group, (sizes.get(r.group) || 0) + 1)
        work.sort((a, b) => sizes.get(b.group)! - sizes.get(a.group)! || a.group.localeCompare(b.group))
        const spelling =
          phase === 2
            ? buildIndex(this.rows.map((r) => ({ hits: r.hits || r.result.options }))).spelling
            : new Map()
        let next = 0
        const worker = async () => {
          while (!this.paused && next < work.length) {
            const r = work[next++],
              start = Date.now()
            let error = '',
              retries = 0
            r.state = 'Выполняется'
            try {
              const d = await resolve(
                r,
                this.meta.config,
                async (m, b) => {
                  const a = await this.lookup(m, b)
                  retries += a.cached ? 0 : a.retries
                  return a
                },
                spelling,
                this.aliases,
              )
              if (d) {
                r.result = d
                r.state = 'Готово'
                delete r.hits
                r.activity = activity(r, this.meta.dict, undefined, this.meta.config)
              } else r.state = 'Ожидает'
            } catch (e: any) {
              r.state = 'Ожидает'
              error = e.code || 'ERROR'
              if (['400', '413'].includes(error)) {
                r.state = 'Ошибка'
                r.result.reason = e.message
              } else if (!['MISS', 'PAUSE'].includes(error)) {
                this.paused = true
                this.message = e.message
              }
            }
            this.store.put(this.meta, r)
            this.store.event(this.meta, r, Date.now() - start, error, retries)
            this.publish()
            if (next % 50 === 0) await tick()
          }
        }
        await Promise.all([worker(), worker(), worker()])
      }
    } catch (e: any) {
      this.message = 'Не удалось продолжить. ' + e.message
      this.paused = true
    } finally {
      this.running = false
      this.offline = false
      const waiting = this.rows.filter((r) => r.state === 'Ожидает' || r.state === 'Остановлено')
      for (const r of waiting) r.state = 'Остановлено'
      this.stage = waiting.length ? 'Приостановлено' : 'Завершено'
      if (offline) this.message = 'Применены сохранённые ответы. Осталось строк — ' + waiting.length
      this.publish(true)
    }
  }
  page({ query, filter, sort, desc, offset }: Page) {
    const key = JSON.stringify([this.revision, query, filter, sort, desc])
    if (this.view.key !== key) {
      const q = query.toLowerCase().trim()
      const rows = this.rows
        .map(display)
        .filter((r) => matches(r, filter) && (!q || Object.values(r).join(' ').toLowerCase().includes(q)))
      const collator = new Intl.Collator('ru', { numeric: true })
      if (sort !== 'n' || desc)
        rows.sort((a, b) => (desc ? -1 : 1) * collator.compare(String(a[sort]), String(b[sort])))
      this.view = { key, rows }
    }
    return { total: this.view.rows.length, rows: this.view.rows.slice(offset, offset + 100) }
  }
  row(n: number) {
    const row = this.rows.find((r) => r.n === n)
    if (!row) throw Error('Строка не найдена')
    return row
  }
  duplicates(r: Row) {
    return this.rows.filter(
      (t) =>
        r.n !== t.n &&
        t.group === r.group &&
        t.title === r.title &&
        t.city === r.city &&
        t.ogrn === r.ogrn &&
        t.problem === r.problem &&
        t.state === 'Готово' &&
        !t.action,
    )
  }
  options(row: Row, expanded = false) {
    const options = rank(
      row,
      [
        ...row.result.options,
        ...(row.result.selected ? [row.result.selected] : []),
        ...(row.action?.selected ? [row.action.selected] : []),
        ...(expanded ? this.extra.get(row.n) || [] : []),
      ],
      row.result.variant,
    )
    return options.map((o) => ({ ...o, activity: activity(row, this.meta.dict, o, this.meta.config) }))
  }
  detail(n: number) {
    const row = this.row(n)
    return { row, duplicates: this.duplicates(row).map((t) => t.n), options: this.options(row, true) }
  }
  cancelSearch() {
    this.searchId++
  }
  async search(n: number, q: string) {
    const row = this.row(n),
      id = ++this.searchId
    if (!['Готово', 'Ошибка'].includes(row.state) || this.running)
      throw Error('Поиск для этой строки недоступен.')
    if (unsafe(q) || q.length < 3) throw Error('Укажите название без контактов или полный номер.')
    const number = identifier(q, false).id
    if (/^[\d\s]+$/.test(q) && !number) throw Error('Проверьте длину и контрольные цифры номера.')
    const a = number
      ? await this.lookup('findById', byId(number), true)
      : await this.lookup('suggest', { query: q, count: 20 }, true)
    if (id !== this.searchId) return
    this.extra.set(n, a.cards)
    this.publish(true)
    return {
      options: this.detail(n).options.filter((o) => a.cards.some((c) => identity(o) === identity(c))),
      partial: a.partial,
    }
  }
  async decide(
    n: number,
    kind: 'accept' | 'skip' | 'undo' | 'edit',
    index: number,
    group: boolean,
    code: string,
    industry: string,
    comment: string,
  ) {
    const r = this.row(n)
    if (this.running || !['Готово', 'Ошибка'].includes(r.state))
      throw Error('Строка пока недоступна для изменения.')
    let action: Action | undefined
    if (kind === 'accept') {
      const selected = this.detail(n).options[index]
      if (!selected) throw Error('Выберите кандидата.')
      if (!validInn(selected.inn)) throw Error('У выбранной компании некорректный ИНН. Уточните поиск.')
      // Store a plain card. A local decision never triggers a network lookup.
      const { activity: _activity, ...card } = selected
      action = { kind, selected: card, comment }
    }
    if (kind === 'edit') {
      if (code && !validCode(code)) throw Error('Выберите допустимый код ОКВЭД-2.')
      action = { ...r.action, code, industry: industry.trim(), comment }
    }
    if (kind === 'skip') action = { kind, comment }
    const targets = group && kind === 'accept' ? [r, ...this.duplicates(r)] : [r]
    this.store.transaction(() => {
      for (const t of targets) {
        if (action?.kind === 'accept' && action.selected) {
          const c = this.meta.config,
            inn = action.selected.inn
          const same =
            t.action?.kind === 'accept' &&
            t.action.selected?.inn === inn &&
            t.action.selected.ogrn === action.selected.ogrn
          const original = t.result.selected?.inn || (t.kind === 'ИНН' ? t.number : '')
          const changed = original !== inn && !c.local && (c.getCode || c.getIndustry)
          t.action = same ? { ...t.action, comment } : { ...action, refresh: changed ? 'pending' : undefined }
        } else t.action = action
        t.activity = activity(t, this.meta.dict, undefined, this.meta.config)
        this.store.put(this.meta, t)
      }
    })
    this.publish(true)
    return this.detail(n)
  }
  recalculate(dict?: Dictionary) {
    if (this.running) throw Error('Сначала поставьте проверку на паузу.')
    let count = 0
    if (this.meta.config.getIndustry === false)
      throw Error('Для этой проверки определение отраслей отключено.')
    this.meta.dict = dict
    this.store.transaction(() => {
      for (const r of this.rows) {
        if (r.state === 'Пропущено') continue
        const current = activity(r, dict, undefined, this.meta.config)
        r.changed = current.title !== r.activity?.title || current.rule !== r.activity?.rule
        r.activity = current
        if (r.changed) count++
        this.store.put(this.meta, r)
      }
      this.store.save(this.meta, this.summary())
    })
    this.publish(true)
    return count
  }
}
