import { lstatSync, readFileSync, realpathSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { hash } from './api'
import type { Store } from './store'
import type { Meta } from './store'
type Artifact = { path: string; identity: string }
function fingerprint(path: string) {
  const s = lstatSync(path, { bigint: true })
  if (
    !s.isFile() ||
    s.nlink !== 1n ||
    realpathSync(path) !== path ||
    !['.xlsx', '.jsonl'].includes(extname(path).toLowerCase())
  )
    return ''
  return [s.dev, s.ino, s.birthtimeNs, s.size, hash(readFileSync(path))].join(':')
}
export class Removal {
  private draft?: { id: string; token: string; files: Artifact[] }
  private transient = new Map<string, Artifact[]>()
  constructor(private store: Store) {}
  forget(id: string) {
    this.transient.delete(id)
    this.draft = undefined
  }
  reset() {
    this.transient.clear()
    this.draft = undefined
  }
  track(m: Meta, path: string) {
    const dest = realpathSync(path)
    if (dest === m.path) throw Error('Нельзя добавить оригинал к списку результатов')
    const file = { path: dest, identity: fingerprint(dest) }
    if (!file.identity) throw Error('Копия сохранена, но её нужно удалить вручную.')
    if (m.config.persist)
      this.store.db.prepare('INSERT OR REPLACE INTO outputs VALUES(?,?,?)').run(m.id, dest, file.identity)
    else this.transient.set(m.id, [...(this.transient.get(m.id) || []), file])
    this.draft = undefined
  }
  plan(id: string) {
    const files =
      this.transient.get(id) ??
      (this.store.db.prepare('select path,identity from outputs where id=?').all(id) as Artifact[])
    const token = randomUUID()
    this.draft = { id, token, files }
    return { token, paths: files.map((f) => f.path) }
  }
  confirm(id: string, token: string) {
    const plan = this.draft
    if (!plan || plan.id !== id || token !== plan.token) throw Error('Обновите список удаляемых файлов.')
    const kept: string[] = []
    let removed = 0
    for (const file of plan.files) {
      try {
        if (fingerprint(file.path) !== file.identity) {
          kept.push(file.path)
          continue
        }
        unlinkSync(file.path)
        removed++
      } catch (e: any) {
        if (e.code !== 'ENOENT')
          throw Error('Не удалось удалить файл. Закройте его и повторите удаление. ' + file.path)
      }
    }
    const clean = this.store.erase(id)
    this.forget(id)
    return { removed, kept, clean }
  }
}
