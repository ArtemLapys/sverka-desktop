import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Dadata, moscow, Quota } from '../src/core/api'
import { schema } from '../src/commands'
const quota = () => new Quota(new DatabaseSync(':memory:'))
const stats = () =>
  JSON.stringify({ date: moscow(), services: { suggestions: 49999 }, remaining: { suggestions: 1 } })

test('Daily stats use a dedicated GET and cap the remaining requests for this key', async () => {
  const db = quota()
  const api = new Dadata(db, async (url, headers, body, method) => {
    assert.equal(url, 'https://dadata.ru/api/v2/stat/daily')
    assert.equal(method, 'GET')
    assert.equal(headers.Authorization, 'Token token')
    assert.equal(headers['X-Secret'], 'test-secret')
    assert.equal(body, '')
    return { status: 200, text: stats() }
  })
  api.setKey('token')
  db.saveBudget('token', 50000)
  db.reserve('token', 10, '', 0)
  await api.syncTariff('test-secret')
  assert.equal(db.today('token'), 1)
  assert.equal(db.tariff('token')?.spent, 49999)
  assert.equal(db.tariff('token', '2000-01-01'), undefined)
  assert.equal(db.tariff('other'), undefined)
  db.reserve('token', 50000, '', 0)
  assert.throws(() => db.reserve('token', 50000, '', 0), /исчерпан/)
  api.setKey('other')
  assert.equal(api.limit, 10000)
  api.setKey('token')
  assert.equal(api.limit, 50000)
  assert.ok(!JSON.stringify(db.tariff('token')).includes('test-secret'))
})

test('No secret or remote text in errors, no redirects and no invalid statistics', async () => {
  assert.ok(!schema.tariff.safeParse('abc\r\n123').success)
  for (const status of [0, 200, 302, 403, 429, 500]) {
    let count = 0
    const api = new Dadata(quota(), async () => {
      count++
      if (!status) throw Error('test-secret')
      return {
        status,
        text: JSON.stringify({
          date: moscow(),
          services: { suggestions: 30 },
          remaining: { suggestions: -1 },
          message: 'test-secret',
        }),
      }
    })
    api.setKey('token')
    await assert.rejects(api.syncTariff('test-secret'), (err: Error) => !err.message.includes('test-secret'))
    assert.equal(count, 1)
    assert.equal(api.quota.tariff('token'), undefined)
  }
})

test('Switching keys during sync invalidates the response', async () => {
  const api = new Dadata(quota(), async () => {
    api.setKey('new')
    return { status: 200, text: stats() }
  })
  api.setKey('old')
  await assert.rejects(api.syncTariff('test-secret'), /изменились/)
  assert.equal(api.quota.tariff('new'), undefined)
  assert.equal(api.quota.tariff('old'), undefined)
})
