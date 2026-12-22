import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Book } from '../src/core/book'
import { plan } from '../src/core/input'
import { resolve } from '../src/core/resolve'
import { Dadata, Quota, scope } from '../src/core/api'
import { initial } from '../src/model'
import registry from '../demo/registry.json'
import expected from '../demo/expected.json'
import { response } from './mock.cjs'
test('Учебная книга, подмена HTTP, три прохода', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const config = { ...initial, ...b.preview(), russian: true }
  const { rows } = plan(b.sources(config), config)
  const api = new Dadata(
    new Quota(new DatabaseSync(':memory:')),
    async (url, _headers, body) => {
      assert.ok(!body.includes('T-01'))
      return { status: 200, text: JSON.stringify(response(url, JSON.parse(body))) }
    },
    0,
  )
  api.setKey('fixture')
  const aliases = Object.fromEntries(registry.aliases.map((r) => [r.alias, [r.title]]))
  const errors = []
  for (const phase of [1, 2, 3])
    for (const r of rows) {
      if (r.phase !== phase || r.state !== 'Ожидает') continue
      const result = await resolve(
        r,
        config,
        (method, body) => api.send({ method, body, account: scope('fixture'), id: 'mock', budget: 500 }),
        new Map(),
        aliases,
      )
      if (result) {
        r.result = result
        r.state = 'Готово'
      }
    }
  for (const r of rows) {
    const e = expected.find((e) => e.row === r.n)!
    // Заглушка в версии 2.0 пропускается без оценки и сети.
    if (
      (r.result.confidence ?? null) !== (r.n === 19 ? null : e.confidence) ||
      !!r.result.certain !== e.hundred ||
      (e.newInn && r.result.selected?.inn !== e.newInn) ||
      (e.newName && r.result.selected?.label !== e.newName)
    )
      errors.push([r.n, r.result.confidence, r.result.reason, e.confidence])
  }
  assert.deepEqual(errors, [])
})
