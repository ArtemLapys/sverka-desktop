import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, writeFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { Store, type Meta } from '../src/core/store'
import { Removal } from '../src/core/removal'
import { Book } from '../src/core/book'
import { Job } from '../src/core/job'
import { plan } from '../src/core/input'
import { report } from '../src/core/report'
import { initial, defaults } from '../src/model'
import { Dadata, Quota, scope } from '../src/core/api'
import { response } from './mock.cjs'
test('Варианты заполнения, поиск только по ИНН и локальная классификация', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const p = b.preview()
  for (const flags of [
    { getCode: false, getIndustry: false },
    { getCode: true, getIndustry: false },
    { getCode: false, getIndustry: true },
    { onlyInn: true, getCode: false, getIndustry: false },
    { local: true, getCode: false, getIndustry: true },
  ]) {
    const c = { ...initial, russian: true, sheet: p.sheet, map: p.map, ...flags }
    const { rows } = plan(b.sources(c), c)
    const db = new Store(new DatabaseSync(':memory:'))
    const meta: Meta = {
      id: 'job',
      config: c,
      account: scope('fixture'),
      digest: b.digest,
      headers: p.headers,
      path: b.path,
      date: Date.now(),
      signature: 'demo',
      risk: '',
      hits: 0,
    }
    const calls: string[] = []
    const client = new Dadata(
      new Quota(new DatabaseSync(':memory:')),
      async (url, _h, body) => {
        const query = JSON.parse(body)
        calls.push(query.query)
        return { status: 200, text: JSON.stringify(response(url, query)) }
      },
      0,
    )
    client.setKey('fixture')
    const job = new Job(meta, rows, db, async (call) => ({
      answer: await client.send(call),
      used: calls.length,
    }))
    job.init()
    await job.run()
    const r = report(job, b, { ...defaults, policy: 'both' })
    if (!c.getIndustry) assert.ok(!r.preview.writes['Отрасли'] && !rows.some((x) => x.activity?.title))
    if (!c.getCode)
      assert.ok(!r.preview.writes['Коды'] && !r.preview.columns.some((x) => x.includes('Предложен ОКВЭД')))
    if (c.getCode) assert.ok(r.preview.writes['Коды'] > 0)
    if (c.onlyInn)
      assert.ok(calls.length > 0 && calls.every((x) => /^\d+$/.test(x)) && r.preview.writes['Названия'] > 0)
    if (c.local) assert.equal(calls.length, 0)
  }
})
test('Удаление затрагивает только выбранное задание и его неизменённые файлы', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sverka-delete-'))
  const dbPath = join(folder, 'history.sqlite')
  const store = new Store(new DatabaseSync(dbPath))
  const del = new Removal(store)
  for (const id of ['one', 'two']) {
    store.db.prepare('insert into jobs values(?,?,?,?)').run(id, 1, '{}', '{}')
    for (const table of ['results', 'cache'])
      store.db.prepare('insert into ' + table + ' values(?,?,?)').run(id, 1, 'unique-data-' + id)
    store.db.prepare('insert into diagnostics values(?,?)').run(id, 'unique-data-' + id)
    for (const ext of ['.xlsx', '.jsonl']) {
      const path = join(folder, id + ext)
      writeFileSync(path, 'unique-data-' + id)
      del.track({ id, config: initial, path: 'input' } as Meta, path)
    }
  }
  const preview = del.plan('one')
  assert.throws(() => del.confirm('two', preview.token))
  writeFileSync(join(folder, 'one.xlsx'), 'changed')
  const result = del.confirm('one', preview.token)
  assert.equal(result.kept.length, 1)
  assert.equal(result.removed, 1)
  assert.ok(result.clean)
  assert.ok(
    existsSync(join(folder, 'one.xlsx')) &&
      existsSync(join(folder, 'two.jsonl')) &&
      !existsSync(join(folder, 'one.jsonl')),
  )
  for (const table of ['jobs', 'results', 'cache', 'diagnostics', 'outputs']) {
    assert.equal(store.db.prepare('select id from ' + table + ' where id=?').get('one'), undefined)
    assert.ok(store.db.prepare('select id from ' + table + ' where id=?').get('two'))
  }
  store.db.close()
  assert.ok(!readFileSync(dbPath).includes('unique-data-one'))
})
