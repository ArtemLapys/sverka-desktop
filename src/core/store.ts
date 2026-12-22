import { DatabaseSync } from 'node:sqlite'
import { type Answer, type Row, type Config, type Summary, type Dictionary, version } from '../model'
import { hash } from './api'
export type Meta = {
  id: string
  path: string
  digest: string
  config: Config
  date: number
  signature: string
  headers: string[]
  dict?: Dictionary
  account: string
  hits: number
  risk: string
}
export const signature = (digest: string, headers: string[], c: Config) =>
  hash(
    JSON.stringify([
      version,
      digest,
      headers,
      c.sheet,
      c.header,
      c.map,
      c.trial,
      c.visible,
      c.russian,
      c.also,
      c.local,
      c.pairs,
      c.indirect,
      c.exact,
      c.byNumber,
      ...(c.getCode === false || c.getIndustry === false || c.onlyInn
        ? [c.getCode !== false, c.getIndustry !== false, !!c.onlyInn]
        : []),
    ]),
  )
export class Store {
  constructor(public db: DatabaseSync) {
    db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON;' +
        'CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,stamp INTEGER,meta TEXT,summary TEXT);' +
        'CREATE TABLE IF NOT EXISTS results(id TEXT REFERENCES jobs(id) ON DELETE CASCADE,n INTEGER,data TEXT,PRIMARY KEY(id,n));' +
        'CREATE TABLE IF NOT EXISTS cache(id TEXT REFERENCES jobs(id) ON DELETE CASCADE,k TEXT,data TEXT,PRIMARY KEY(id,k));' +
        'CREATE TABLE IF NOT EXISTS outputs(id TEXT REFERENCES jobs(id) ON DELETE CASCADE,path TEXT,identity TEXT,PRIMARY KEY(id,path));' +
        'CREATE TABLE IF NOT EXISTS diagnostics(id TEXT REFERENCES jobs(id) ON DELETE CASCADE,event TEXT)',
    )
  }
  transaction(fn: () => void) {
    this.db.exec('BEGIN')
    try {
      fn()
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  purge(days: number) {
    this.db.prepare('DELETE FROM jobs WHERE stamp<?').run(Date.now() - days * 86400000)
  }
  clear() {
    this.db.exec('DELETE FROM jobs; VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
  }
  erase(id: string) {
    this.db.prepare('DELETE FROM jobs WHERE id=?').run(id)
    this.db.exec('VACUUM')
    const result = this.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get()
    return !result?.busy
  }
  history(): Summary[] {
    return this.db
      .prepare('SELECT summary FROM jobs ORDER BY stamp DESC')
      .all()
      .map((row) => {
        const s = JSON.parse(String(row.summary))
        if (s.running) {
          s.stage = 'Приостановлено'
          s.running = false
          s.message = 'Сеанс прерван. Можно продолжить проверку.'
        }
        return s
      })
  }
  open(id: string) {
    const row = this.db.prepare('SELECT meta FROM jobs WHERE id=?').get(id)
    if (!row) throw Error('Задание недоступно.')
    const meta: Meta = JSON.parse(String(row.meta))
    const rows: Row[] = []
    for (const entry of this.db.prepare('SELECT data FROM results WHERE id=? ORDER BY n').iterate(id)) {
      const r: Row = JSON.parse(String(entry.data))
      if (r.state === 'Выполняется') r.state = 'Ожидает'
      rows.push(r)
    }
    return { meta, rows }
  }
  save(meta: Meta, summary: Summary) {
    if (meta.config.persist)
      this.db
        .prepare(
          'INSERT INTO jobs VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp,meta=excluded.meta,summary=excluded.summary',
        )
        .run(meta.id, Date.now(), JSON.stringify(meta), JSON.stringify(summary))
  }
  put(meta: Meta, r: Row) {
    if (meta.config.persist)
      this.db.prepare('INSERT OR REPLACE INTO results VALUES(?,?,?)').run(meta.id, r.n, JSON.stringify(r))
  }
  get(id: string, k: string): Answer | undefined {
    const c = this.db.prepare('SELECT data FROM cache WHERE id=? AND k=?').get(id, k)
    return c ? JSON.parse(String(c.data)) : undefined
  }
  answer(id: string, k: string, a: Answer) {
    this.db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?)').run(id, k, JSON.stringify(a))
  }
  event(m: Meta, r: Row, ms: number, error: string, retries: number) {
    if (m.config.persist && m.config.log === 'events')
      this.db.prepare('INSERT INTO diagnostics VALUES(?,?)').run(
        m.id,
        JSON.stringify({
          time: new Date().toISOString(),
          row: r.n,
          stage: r.phase,
          rule: r.result.conflict
            ? 'CONFLICT'
            : r.result.certain
              ? 'EXACT_ID'
              : r.result.confidence || 'PENDING',
          candidates: r.result.options.length,
          ms,
          result: r.state,
          error,
          retries,
        }),
      )
  }
  log(id: string) {
    return this.db
      .prepare('SELECT event FROM diagnostics WHERE id=?')
      .all(id)
      .map((v) => String(v.event))
      .join('\n')
  }
}
