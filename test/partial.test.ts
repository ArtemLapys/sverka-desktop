import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Dadata, Quota, scope } from '../src/core/api'

test('Подсказка без ИНН не теряет остальные карточки, выдача помечается неполной', async () => {
  const api = new Dadata(
    new Quota(new DatabaseSync(':memory:')),
    async () => ({
      status: 200,
      text: JSON.stringify({
        suggestions: [
          { value: 'ООО «Маяк Севера Демо»', data: { inn: '9900995010' } },
          { value: 'Нет ИНН', data: { inn: null } },
        ],
      }),
    }),
    0,
  )
  api.setKey('fixture')
  const a = await api.send({
    body: { query: 'Маяк', count: 20 },
    method: 'suggest',
    account: scope('fixture'),
    id: 'job',
    budget: 1,
  })
  assert.equal(a.size, 2)
  assert.equal(a.cards.length, 1)
  assert.equal(a.partial, true)
})
