import { createHash } from 'node:crypto'
import { Agent, request } from 'node:https'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import type { Tariff, Answer, Card, Method, Query } from '../model'

export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export const moscow = (date = Date.now()) => new Date(date + 10800000).toISOString().slice(0, 10)
export const scope = (token: string) => (token ? hash('account:' + token) : '')
export function byId(query: string, kpp = '', count = 20): Query {
  return {
    query,
    count,
    ...([12, 15].includes(query.length)
      ? { type: 'INDIVIDUAL' as const }
      : kpp
        ? { kpp }
        : { branch_type: 'MAIN' as const }),
  }
}
export const endpoint = 'https://suggestions.dadata.ru/suggestions/api/4_1/rs/'
export class Failure extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export class Quota {
  constructor(public db: DatabaseSync) {
    db.exec(
      'PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS budgets(account TEXT PRIMARY KEY,cap INTEGER); CREATE TABLE IF NOT EXISTS daily_stats(account TEXT PRIMARY KEY,day TEXT,stamp TEXT,spent INTEGER,balance INTEGER,local INTEGER); CREATE TABLE IF NOT EXISTS connections(account TEXT PRIMARY KEY,stamp TEXT); CREATE TABLE IF NOT EXISTS usage(account TEXT,day TEXT,n INTEGER,PRIMARY KEY(account,day)); CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,n INTEGER)',
    )
  }
  budget(key: string, fallback = 10000) {
    return Number(this.db.prepare('select cap from budgets where account=?').get(scope(key))?.cap ?? fallback)
  }
  saveBudget(key: string, limit: number) {
    this.db.prepare('insert or replace into budgets values(?,?)').run(scope(key), limit)
  }
  sync(key: string, day: string, stamp: string, spent: number, balance: number, local: number) {
    this.db
      .prepare('insert or replace into daily_stats values(?,?,?,?,?,?)')
      .run(scope(key), day, stamp, spent, balance, local)
  }
  tariff(key: string, day = moscow()): Tariff | undefined {
    const row = this.db
      .prepare('select stamp,spent,balance,local from daily_stats where account=? and day=?')
      .get(scope(key), day)
    if (!row) return
    return {
      stamp: String(row.stamp),
      spent: Number(row.spent),
      balance: Number(row.balance),
      local: Number(row.local),
    }
  }
  last(key: string) {
    return key
      ? String(this.db.prepare('select stamp from connections where account=?').get(scope(key))?.stamp || '')
      : ''
  }
  connected(account: string, stamp: string) {
    this.db
      .prepare(
        'insert into connections values(?,?) on conflict(account) do update set stamp=max(stamp,excluded.stamp)',
      )
      .run(account, stamp)
  }
  today(key: string, day = moscow()) {
    return Number(
      this.db.prepare('SELECT n FROM usage WHERE account=? AND day=?').get(scope(key), day)?.n ?? 0,
    )
  }
  count(id: string) {
    return Number(this.db.prepare('SELECT n FROM runs WHERE id=?').get(id)?.n ?? 0)
  }
  reserve(key: string, limit: number, id: string, budget: number) {
    const day = moscow()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const stats = this.tariff(key, day)
      const used = this.today(key, day)
      if (stats && used >= stats.local + stats.balance)
        throw new Failure(
          'DAY',
          'По данным последней сверки исчерпан остаток DaData. Сверьте тариф в настройках или дождитесь начала новых суток.',
        )
      if (used >= limit)
        throw new Failure('DAY', 'Дневной бюджет исчерпан. Продолжить можно после 00:00 МСК.')
      if (id && this.count(id) >= budget)
        throw new Failure('RUN', 'Достигнут предел запуска. Увеличьте его перед продолжением.')
      this.db
        .prepare('INSERT INTO usage VALUES(?,?,1) ON CONFLICT(account,day) DO UPDATE SET n=n+1')
        .run(scope(key), day)
      if (id) this.db.prepare('INSERT INTO runs VALUES(?,1) ON CONFLICT(id) DO UPDATE SET n=n+1').run(id)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
}
type Reply = { status: number; text: string; retry?: string }
export type Transport = (
  url: string,
  headers: Record<string, string>,
  body: string,
  method?: 'GET' | 'POST',
) => Promise<Reply>
const agent = new Agent({ keepAlive: true, maxSockets: 3, maxFreeSockets: 3, scheduling: 'lifo' })
// Node HTTPS не переходит по Location. Авторизация привязана к фиксированному адресу.
export const httpsTransport: Transport = (url, headers, body, method = 'POST') =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      { method, agent: method === 'GET' ? false : agent, headers, signal: AbortSignal.timeout(20000) },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (s) => {
          text += s
          if (text.length > 32 * 1024 * 1024) req.destroy(new Error('size'))
        })
        res.on('error', reject)
        res.on('end', () => resolve({ status: res.statusCode || 0, text, retry: res.headers['retry-after'] }))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const unique = (...a: unknown[]) => [...new Set(a.map(str).filter(Boolean))]
function card(p: any, method: Method, date: string): Card {
  const d = p.data,
    n = d.name || {},
    a = d.address?.data || {}
  return {
    inn: str(d.inn),
    ogrn: str(d.ogrn),
    kpp: str(d.kpp),
    label: str(n.short_with_opf) || str(n.full_with_opf) || str(p.value),
    short: str(n.short_with_opf),
    full: str(n.full_with_opf),
    names: unique(n.short_with_opf, n.full_with_opf, p.value),
    bare: unique(n.short, n.full),
    type: str(d.type),
    branch: str(d.branch_type),
    status: str(d.state?.status),
    cities: unique(a.city, a.settlement, a.city_with_type, a.settlement_with_type),
    place: unique(
      a.region_with_type,
      a.city_with_type || a.city,
      a.settlement_with_type || a.settlement,
    ).join(', '),
    address: str(d.address?.value),
    okved: str(d.okved),
    okvedType: str(d.okved_type),
    okveds: Array.isArray(d.okveds)
      ? d.okveds.map((o: any) => ({ main: o?.main === true, type: str(o?.type), code: str(o?.code) }))
      : [],
    method,
    date,
  }
}
function parse(text: string, method: Method, count: number, retries: number): Answer {
  const date = new Date().toISOString()
  try {
    const list = JSON.parse(text).suggestions
    if (!Array.isArray(list)) throw Error()
    // У отдельных подсказок нет ИНН. Остальные карточки сохраняем для
    // просмотра. Такая выдача не даёт оснований для автоматического выбора.
    const records = list.filter((p) => str(p?.data?.inn))
    if (
      list.some((p) => !p?.data || (!str(p.data.inn) && !str(p.value) && !str(p.data.name?.full_with_opf)))
    ) {
      throw Error()
    }
    return {
      cards: records.map((p) => card(p, method, date)),
      date,
      size: list.length,
      partial: list.length >= count || records.length !== list.length,
      retries,
    }
  } catch {
    throw new Failure('JSON', 'Неожиданный ответ DaData. Проверка не подтверждена. Попробуйте позже.')
  }
}
export type Call = {
  method: Method
  body: Query
  id: string
  budget: number
  account: string
  manual?: boolean
}
export class Dadata {
  key = ''
  limit = 10000
  checked = ''
  paused = new Set<string>()
  private active = 0
  private next = 0
  private sockets: number[] = []
  private waiting: (() => void)[] = []
  constructor(
    public quota: Quota,
    private transport: Transport = httpsTransport,
    private pace = 65,
  ) {
    this.trackConnections()
  }
  setKey(s: string) {
    if (this.key !== s.trim()) this.limit = this.quota.budget(s.trim(), this.key ? 10000 : this.limit)
    this.key = s.trim()
    this.checked = ''
  }
  private syncing = false
  async syncTariff(secret: string) {
    const key = this.key
    if (!key) throw new Failure('KEY', 'Сначала подключите DaData.')
    if (this.syncing) throw new Failure('BUSY', 'Сверка уже выполняется.')
    if (!/^[\x21-\x7e]{1,512}$/.test(secret))
      throw new Failure('SECRET', 'Введите секретный ключ без пробелов.')
    const day = moscow(),
      local = this.quota.today(key, day)
    this.syncing = true
    let r: Reply
    try {
      r = await this.transport(
        'https://dadata.ru/api/v2/stat/daily',
        {
          Authorization: 'Token ' + key,
          'X-Secret': secret,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        '',
        'GET',
      )
    } catch {
      throw new Failure('NETWORK', 'Нет связи со статистикой DaData. Повторите позже.')
    } finally {
      this.syncing = false
    }
    if (this.key !== key || moscow() !== day)
      throw new Failure('STALE', 'Ключ или дата изменились. Повторите сверку.')
    if ([401, 403].includes(r.status))
      throw new Failure('KEY', 'Проверьте оба ключа и подтверждение почты в DaData.')
    if (r.status !== 200) throw new Failure('STAT', 'Не удалось получить статистику DaData. Повторите позже.')
    let data
    try {
      data = JSON.parse(r.text)
    } catch {}
    const spent = data?.services?.suggestions,
      balance = data?.remaining?.suggestions
    if (
      data?.date !== day ||
      ![spent, balance, spent + balance].every((v) => Number.isSafeInteger(v) && v >= 0)
    )
      throw new Failure('STAT', 'DaData не вернула корректную статистику подсказок за сегодня.')
    this.quota.sync(key, day, new Date().toISOString(), spent, balance, local)
  }
  private async slot(call: Call) {
    if (this.active >= 3) await new Promise<void>((ok) => this.waiting.push(ok))
    else this.active++
    try {
      for (;;) {
        if (!call.manual && this.paused.has(call.id)) throw new Failure('PAUSE', 'Приостановлено')
        if (!this.key || scope(this.key) !== call.account)
          throw new Failure('KEY', 'Подключите DaData, чтобы проверить организации.')
        const now = Date.now()
        this.sockets = this.sockets.filter((n) => now - n < 60000)
        // Резервируем место для всех активных запросов на случай разрыва keep-alive.
        const wait = Math.max(
          this.next - now,
          this.sockets.length + this.active > 60 ? this.sockets[0] + 60000 - now : 0,
        )
        if (wait > 0) {
          await delay(Math.min(wait, 200))
          continue
        }
        this.quota.reserve(this.key, this.limit, call.id, call.budget)
        this.next = Date.now() + this.pace
        const url = endpoint + call.method + '/party'
        return await this.transport(
          url,
          {
            Authorization: 'Token ' + this.key,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          JSON.stringify(call.body),
        )
      }
    } finally {
      const wake = this.waiting.shift()
      if (wake) wake()
      else this.active--
    }
  }
  async test() {
    this.checked = ''
    const key = this.key
    const a = await this.send(
      { method: 'findById', body: byId('7707083893', '', 1), id: '', budget: 1, account: scope(key) },
      true,
    )
    if (key !== this.key || a.cards.length !== 1 || a.cards[0].inn !== '7707083893')
      throw new Failure('CHECK', 'Проверка связи не подтверждена. Проверьте ключ и повторите.')
    this.checked = a.date
    this.quota.connected(scope(key), a.date)
  }
  async send(call: Call, test = false): Promise<Answer> {
    const { method, body } = call
    if (!['suggest', 'findById'].includes(method) || !body.query.trim() || body.query.length > 300)
      throw new Failure('400', 'Проверьте длину запроса. Допустимо от 1 до 300 знаков.')
    for (let i = 0; ; i++) {
      let r: Reply
      try {
        r = await this.slot(call)
      } catch (e) {
        if (e instanceof Failure) throw e
        r = { status: 0, text: '' }
      }
      const s = r.status
      if (s >= 200 && s < 300) {
        const answer = parse(r.text, method, body.count, i)
        if (!test) this.quota.connected(call.account, answer.date)
        return answer
      }
      if ([401, 403].includes(s)) {
        this.checked = ''
        throw new Failure(
          String(s),
          s === 401
            ? 'HTTP 401. Проверьте API-ключ.'
            : 'HTTP 403. Проверьте ключ, подтверждение почты, доступ к подсказкам и суточную квоту.',
        )
      }
      if ([400, 413].includes(s))
        throw new Failure(
          String(s),
          'DaData отклонила запрос (HTTP ' + s + '). Исправьте значение и уточните поиск.',
        )
      if (s === 429 || s >= 500 || !s) {
        const header = r.retry?.trim()
        const retry = header
          ? /^\d+$/.test(header)
            ? Number(header) * 1000
            : Date.parse(header) - Date.now()
          : 0
        this.next = Math.max(
          this.next,
          Date.now() +
            Math.max(Number.isFinite(retry) ? retry : 0, this.pace * (s === 429 ? 50 : 12) * 2 ** i),
        )
        if (!test && i < 2) continue
      }
      this.checked = ''
      throw new Failure(
        String(s || 'NETWORK'),
        (s ? 'DaData HTTP ' + s + '. ' : 'Нет связи. ') +
          'Проверьте подключение к DaData и нажмите «Продолжить».',
      )
    }
  }
  private trackConnections() {
    // Отслеживание реальных новых соединений общего пула.
    if (this.transport === httpsTransport) {
      const create = agent.createConnection.bind(agent)
      agent.createConnection = ((...args: Parameters<typeof create>) => {
        this.sockets.push(Date.now())
        return create(...args)
      }) as typeof create
    }
  }
}
