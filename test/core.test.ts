import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { Dadata, Quota, moscow, scope, byId, endpoint, hash, type Call } from '../src/core/api'
import { classify, dictionary, primary, hints, validCode } from '../src/core/industry'
import { Book } from '../src/core/book'
import { plan, prepare } from '../src/core/input'
import { Job } from '../src/core/job'
import { resolve, head } from '../src/core/resolve'
import { signature, Store } from '../src/core/store'
import { render, report, saveCopy } from '../src/core/report'
import { fromName, fromNumber, consistent } from '../src/core/match'
import { initial, defaults, unsure, type Card, type Answer, type Config, type Output } from '../src/model'
import { response } from './mock.cjs'

const root = mkdtempSync(join(tmpdir(), 'Сверка проверки '))
const key = 'mock-' + randomUUID()
const account = scope(key)
const cfg = { ...initial, russian: true, sheet: 'Компании' }
const one = '9900995010'
const make = (values: Record<string, string>, types: Record<string, string> = {}, c: Config = cfg) =>
  prepare({ n: 2, values, types, hidden: false }, c)
const db = () => new DatabaseSync(':memory:')
const answer = (cards: Card[]): Answer => ({
  cards,
  size: cards.length,
  date: '2026-01-01',
  partial: cards.length >= 20,
  retries: 0,
})
const card: Card = {
  label: 'ООО «Маяк Севера Демо»',
  short: 'ООО «Маяк Севера Демо»',
  full: '',
  inn: one,
  ogrn: '1269900995011',
  kpp: '',
  type: 'LEGAL',
  branch: 'MAIN',
  status: 'ACTIVE',
  names: ['ООО «Маяк Севера Демо»'],
  bare: ['Маяк Севера Демо'],
  date: '2026-12-01',
  cities: ['Казань'],
  place: 'Казань',
  address: '',
  okved: '62.01',
  okvedType: '2014',
  okveds: [],
  method: 'findById',
}
function setup(b: Book, change: Partial<Config> = {}, store = new Store(db())) {
  const p = b.preview()
  const config = { ...cfg, sheet: p.sheet, header: p.header, map: p.map, ...change }
  const { rows } = plan(b.sources(config), config)
  const calls: any[] = []
  const client = new Dadata(
    new Quota(db()),
    async (url, _h, body) => {
      const json = JSON.parse(body)
      calls.push(json)
      return { status: 200, text: JSON.stringify(response(url, json)) }
    },
    0,
  )
  client.setKey(key)
  const remote = async (c: Call) => ({ answer: await client.send(c), used: client.quota.count(c.id) })
  const meta = {
    id: randomUUID(),
    date: Date.now(),
    digest: b.digest,
    headers: p.headers,
    config,
    signature: signature(b.digest, p.headers, config),
    path: b.path,
    risk: b.risk,
    account,
    hits: 0,
  }
  const job = new Job(meta, rows, store, remote)
  job.init()
  return { job, store, calls, remote }
}
test('Тест связи, фиксированный URL, параметры, фильтры, нет утечки полей', async () => {
  const api = new Dadata(
    new Quota(db()),
    async (url, headers, body) => {
      assert.equal(url, endpoint + 'findById/party')
      assert.deepEqual(headers, {
        Authorization: 'Token ' + key,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      })
      assert.deepEqual(JSON.parse(body), { query: '7707083893', count: 1, branch_type: 'MAIN' })
      return {
        status: 200,
        text: JSON.stringify({
          suggestions: [{ data: { inn: '7707083893', management: { name: 'secret' } } }],
        }),
      }
    },
    0,
  )
  api.setKey(key)
  await api.test()
  assert.ok(api.checked)
  assert.equal(api.quota.today(key), 1)
  api.setKey('another')
  assert.equal(api.checked, '')
  assert.deepEqual(byId('990099506035'), { query: '990099506035', count: 20, type: 'INDIVIDUAL' })
  assert.deepEqual(byId(one, '999999999'), { query: one, count: 20, kpp: '999999999' })
})
test('Один служебный вызов при сбое, пустом и неверном ответе', async () => {
  for (const r of [
    { status: 500, text: '' },
    { status: 200, text: '{"suggestions":[]}' },
    { status: 200, text: '{"suggestions":[{"data":{"inn":"1"}}]}' },
  ]) {
    let count = 0
    const api = new Dadata(
      new Quota(db()),
      async () => {
        count++
        return r
      },
      0,
    )
    api.setKey(key)
    await assert.rejects(api.test())
    assert.equal(count, 1)
    assert.equal(api.checked, '')
  }
})
for (const [status, times] of [
  [401, 1],
  [403, 1],
  [400, 1],
  [413, 1],
  [429, 3],
  [503, 3],
  [302, 1],
  [200, 1],
  [0, 3],
]) {
  test('Ошибки сети, повторные попытки, расход — ' + status, async () => {
    let count = 0
    const api = new Dadata(
      new Quota(db()),
      async () => {
        count++
        if (!status) throw Error('timeout')
        return { status, text: 'invalid', retry: '0' }
      },
      0,
    )
    api.setKey(key)
    await assert.rejects(api.send({ body: byId(one), method: 'findById', account, id: 'check', budget: 10 }))
    assert.equal(count, times)
    assert.equal(api.quota.today(key), times)
  })
}
test('Общий лимит, граница суток МСК и длинный запрос', async () => {
  assert.equal(moscow(Date.parse('2026-01-01T20:59:59Z')), '2026-01-01')
  assert.equal(moscow(Date.parse('2026-01-01T21:00:00Z')), '2026-01-02')
  const api = new Dadata(new Quota(db()), async () => ({ status: 200, text: '{"suggestions":[]}' }), 0)
  api.setKey(key)
  api.limit = 2
  const results = await Promise.allSettled(
    ['first', 'second', 'third'].map((id) =>
      api.send({ body: byId(one), method: 'findById', account, id, budget: 1 }),
    ),
  )
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 2)
  await assert.rejects(
    api.send({
      body: { query: 'Я'.repeat(301), count: 20 },
      method: 'suggest',
      account,
      id: 'file',
      budget: 10,
    }),
    /300/,
  )
  assert.equal(api.quota.today(key), 2)
})
test('Подготовка номера, заглушки, контакты и конфликты', () => {
  assert.equal(make({ inn: '9900 995 010' }).number, one)
  assert.equal(make({ inn: '700995055' }).number, '')
  assert.equal(make({ inn: '700995055' }, { inn: 'number' }).number, '0700995055')
  assert.ok(make({ name: 'ООО «Маяк» ИНН ' + one, inn: '9900995041' }).conflict)
  assert.equal(make({ name: 'ООО «Маяк» ИНН ' + one + ' КПП 123456789' }).title, 'ООО «Маяк»')
  for (const name of [
    'Не работаю',
    'Компания',
    'ООО',
    'http://example.test',
    'Маяк user@example.com',
    'Маяк +7 (999) 123-45-67',
    'А'.repeat(301),
  ])
    assert.equal(make({ name }).state, 'Пропущено')
  assert.equal(make({ inn: '9900-995010' }).number, '')
})
test('Тёзки, уточнение города, 20 подсказок, неполное подтверждение и регистрация', async () => {
  const r = make({ name: card.label, city: 'г. Казань' })
  const other = { ...card, inn: '9900995041', ogrn: '1269900995044', cities: ['Самара'] }
  assert.equal(fromName(r, [other, card], true, false)?.selected?.inn, one)
  assert.ok(!fromName(r, [card, other], true, true)?.selected)
  assert.ok(!fromName(r, [{ ...card, cities: [] }], true, false)?.selected)
  assert.ok(!fromName(r, [{ ...card, short: 'Другое имя' }], true, false)?.selected)
  assert.equal(consistent(card, { ...card, status: 'LIQUIDATED' }), false)
  assert.equal(fromNumber(make({ inn: one }), [card, { ...card, ogrn: 'другая' }], false).confidence, unsure)
  const requests: string[] = []
  const d = await resolve(r, cfg, async (m, b) => {
    requests.push(b.query)
    if (m === 'suggest') return answer(b.query === card.label ? [card, other] : [card])
    return answer([{ ...card, status: 'LIQUIDATED' }])
  })
  assert.equal(requests[1], card.label + ' г. Казань')
  assert.equal(d?.confidence, unsure)
})
test('Уточнение по статусу требует полной выдачи, подтверждения ИНН и отсутствия конкурентов', async () => {
  const other = { ...card, inn: '9900995041', ogrn: '1269900995044' }
  const testRun = async (group: Card[], narrowed: Card[], checked: Card[]) => {
    const r = make({ name: card.label })
    const calls: string[] = []
    const d = await resolve(r, cfg, async (m, b) => {
      if (m === 'findById') {
        assert.equal(b.query, one)
        calls.push('ИНН')
        return answer(checked)
      }
      if (b.status) {
        assert.deepEqual(b.status, ['ACTIVE'])
        assert.equal(b.type, 'LEGAL')
        assert.equal(b.query, card.label)
        calls.push('уточнение')
        return answer(narrowed)
      }
      return answer(group)
    })
    return { d, calls }
  }
  const many = Array(20).fill(card)
  const good = await testRun(many, [card], [card])
  assert.deepEqual(good.calls, ['уточнение', 'ИНН'])
  assert.equal(good.d?.confidence, 'Предварительно')
  assert.equal(good.d?.selected?.inn, one)
  assert.ok(good.d?.partial)
  assert.equal((await testRun(many, many, [card])).d?.confidence, unsure)
  assert.equal((await testRun(many, [card], [other])).d?.confidence, unsure)
  assert.equal((await testRun([...many, other], [card], [card])).d?.confidence, unsure)
  assert.equal((await testRun(many, [card, other], [card])).d?.confidence, unsure)
})
test('Одноимённый жилищный кооператив не заменяет университет, ведомство без региона остаётся на разбор', async () => {
  const housing = {
    ...card,
    label: 'ЖСК «Демо университет»',
    short: 'ЖСК «Демо университет»',
    names: ['ЖСК «Демо университет»'],
    bare: ['Демо университет'],
  }
  const r = make({ name: 'Демо университет' })
  assert.equal(fromName(r, [housing], false, false)?.selected, undefined)
  assert.equal(fromName(make({ name: housing.label }), [housing], true, false)?.selected?.inn, one)
  const finance = { ...card, short: 'МИНФИН АО', label: 'МИНФИН АО', names: ['МИНФИН АО'], bare: ['Минфин'] }
  const query = make({ name: 'Минфин' })
  assert.equal(fromName(query, [finance], false, false)?.selected, undefined)
})
test('Уточнение написания не добавляет город из карточки к общему названию сети', async () => {
  const regional = {
    ...card,
    label: 'ООО «Маяк Севера Демо Уфа»',
    short: 'ООО «Маяк Севера Демо Уфа»',
    names: ['ООО «Маяк Севера Демо Уфа»'],
    bare: ['Маяк Севера Демо Уфа'],
    cities: ['Уфа'],
  }
  const result = await resolve(make({ name: card.label }), cfg, async (m, b) => {
    assert.equal(m, 'suggest')
    assert.equal(b.query, card.label)
    return answer(Array(20).fill(regional))
  })
  assert.equal(result?.confidence, unsure)
  assert.equal(result?.selected, undefined)
})
test('Сокращение «г.» не меняет город в названии при уточнении', async () => {
  const regional = {
    ...card,
    label: 'ООО «Маяк Севера Демо г. Уфа»',
    short: 'ООО «Маяк Севера Демо г. Уфа»',
    names: ['ООО «Маяк Севера Демо г. Уфа»'],
    bare: ['Маяк Севера Демо г. Уфа'],
    cities: ['Уфа', 'г Уфа'],
  }
  const r = make({ name: 'ООО Маяк Севера Демо Уфа' })
  const d = await resolve(r, cfg, async (m, b) => {
    if (m === 'findById' || b.status) return answer([regional])
    return answer(Array(20).fill(regional))
  })
  assert.equal(d?.confidence, 'Предварительно')
  assert.equal(d?.selected?.inn, one)
})
test('Основной код, филиал, версии, дополнительные виды и отсутствие кода', async () => {
  assert.ok(!primary({ ...card, okvedType: '2001' }).code)
  assert.ok(primary({ ...card, okvedType: '' }).warning)
  assert.equal(
    primary({ ...card, okved: '', okveds: [{ code: '62.01', main: false, type: '2014' }] }).code,
    '',
  )
  assert.equal(
    primary({ ...card, okved: '', okveds: [{ code: '10.20', main: true, type: '2014' }] }).code,
    '10.20',
  )
  assert.equal(primary({ ...card, okveds: [{ code: '10.20', main: true, type: '2014' }] }).code, '')
  assert.equal(
    (
      await head({ ...card, branch: 'BRANCH', okved: '' }, async (_, b) => {
        assert.equal(b.branch_type, 'MAIN')
        return answer([card])
      })
    ).okved,
    '62.01',
  )
  assert.equal(fromNumber(make({ inn: one }), [{ ...card, okved: '' }], false).certain, true)
  assert.equal(validCode('62.99.99'), false)
  assert.equal(classify('85.22.1').title, 'Образование')
  assert.equal(classify('35.14').title, 'Электроэнергия, газ и тепло')
  assert.equal(classify('01.11').title, 'Сельское и лесное хозяйство, рыболовство')
})
test('Иерархия, конфликт, нули, XLSX и CSV', async () => {
  const lines = [
    ['Код ОКВЭД', 'Отрасль'],
    ['46', 'Торговля'],
    ['46.51', 'ИТ-дистрибуция'],
    ['46.51.2', 'Продажа ПО'],
    ['62.01', 'Разработка ПО'],
    ['01,11', 'Зерно'],
    ['10.20', 'Рыба'],
    ['98.56', 'Нет'],
    ['', 'Нет кода'],
  ]
  const b = new ExcelJS.Workbook()
  b.addWorksheet('Правила').addRows(lines)
  await b.xlsx.writeFile(join(root, 'rules.xlsx'))
  writeFileSync(join(root, 'rules.csv'), lines.map((v) => v.join(';')).join('\n'))
  for (const file of ['rules.xlsx', 'rules.csv']) {
    const source = await new Book(join(root, file)).open(),
      p = source.preview()
    const { dict, view } = source.rules(p.sheet, p.header, p.map)
    assert.equal(view.errors.length, 2)
    assert.equal(hints('46.5', dict).length, 2)
    assert.equal(classify('46.51.2', dict).title, 'Продажа ПО')
    delete dict.rules['46.51.2']
    assert.equal(classify('46.51.2', dict).title, 'ИТ-дистрибуция')
    assert.equal(classify('46.52', dict).title, 'Торговля')
    assert.equal(classify('85.22.1', dict).title, '')
    assert.equal(classify('01.11', dict).title, 'Зерно')
    assert.equal(classify('10.20', dict).title, 'Рыба')
    dict.rules['46.51'].push({ title: 'Другое', rows: [23] })
    assert.equal(classify('46.51.2', dict).status, 'Конфликт отраслей')
  }
})
async function users() {
  const b = new ExcelJS.Workbook()
  b.addWorksheet('Контроль').addRow(['Контроль'])
  const s = b.addWorksheet('Все пользователи')
  s.addRow(['Пример'])
  s.addRow([
    'Страна',
    'ОКВЭД',
    'Место работы',
    'Город',
    'Отрасль',
    'Уверенность в компании',
    'Организация по DaData',
    'ИНН по DaData',
    'Статус ОКВЭД',
    'ID',
  ])
  s.addRow(['ru', '62.01', card.label, 'Казань', null, null, null, null, null, 0])
  s.addRow(['GB', '', card.label])
  s.addRow(['', '', card.label])
  s.addRow(['Россия', '10.20', null, null, { formula: '1+1', result: 2 }])
  s.addRow([' RUS ', '01.11', null, null, 0])
  s.getRow(7).hidden = true
  s.getCell('A3').font = { bold: true, color: { argb: 'FF001122' } }
  s.getCell('B8').value = { formula: '1+1' }
  s.getCell('A8').value = 'RU'
  const path = join(root, randomUUID() + '.xlsx')
  await b.xlsx.writeFile(path)
  return new Book(path).open()
}
test('«Все пользователи», перестановка, формулы, ноль, скрытые, иностранные и локальный пересчёт', async () => {
  const b = await users(),
    { job, calls } = setup(b)
  assert.equal(b.best, 'Все пользователи')
  assert.equal(b.preview().header, 2)
  await job.run()
  assert.equal(calls.length, 0)
  assert.equal(job.rows[0].values.id, '0')
  assert.equal(job.rows[0].result.confidence, undefined)
  assert.equal(job.rows[0].activity?.title, 'Информация и связь')
  assert.equal(job.rows[1].state, 'Пропущено')
  assert.equal(job.rows[2].state, 'Пропущено')
  assert.equal(setup(b, { visible: true }).job.rows.length, 5)
  const dict = dictionary('test', 'CSV', [[2, '62.01', 'Разработка ПО', 'string']]).dict
  job.recalculate(dict)
  assert.equal(job.rows[0].activity?.title, 'Разработка ПО')
  assert.equal(calls.length, 0)
  const dest = join(root, 'результат теста.xlsx')
  await saveCopy(dest, b, job, defaults, report(job, b, defaults))
  const output = await new Book(dest).open(),
    s = output.sheet(b.best)
  assert.equal(s.getCell('E3').text, 'Разработка ПО')
  assert.equal(s.getCell('E6').formula, '1+1')
  assert.equal(s.getCell('E7').value, 0)
  assert.equal(s.getCell('B8').formula, '1+1')
  assert.equal(s.getCell('A3').font.bold, true)
  assert.equal(s.getRow(7).hidden, true)
  assert.equal(hash(readFileSync(b.path)), b.digest)
  await assert.rejects(saveCopy(b.path, b, job, defaults, report(job, b, defaults)), /существует/)
  await assert.rejects(saveCopy(dest, b, job, defaults, report(job, b, defaults)), /существует/)
})
test('Пауза по бюджету, восстановление из SQLite, объединение запросов, ручные дубли, безопасный журнал', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const file = join(root, 'jobs.sqlite')
  const { job, remote, calls, store } = setup(
    b,
    { budget: 1, log: 'events' },
    new Store(new DatabaseSync(file)),
  )
  await job.run()
  assert.equal(calls.length, 1)
  assert.equal(job.stage, 'Приостановлено')
  assert.ok(!job.row(2).result.confidence)
  await job.run(true)
  assert.equal(calls.length, 1)
  store.db.close()
  const reopened = new Store(new DatabaseSync(file)),
    saved = reopened.open(job.meta.id)
  saved.meta.config.budget = 1000
  const j = new Job(saved.meta, saved.rows, reopened, remote)
  await j.run()
  assert.equal(j.stage, 'Завершено')
  assert.equal(calls.filter((r) => r.query === calls[0].query).length, 1)
  assert.equal(j.summary().certain, 5)
  assert.deepEqual(j.detail(2).duplicates, [21])
  await j.decide(2, 'accept', 0, true, '', '', 'проверено')
  assert.equal(j.row(21).action?.kind, 'accept')
  await j.decide(21, 'undo', 0, false, '', '', '')
  assert.equal(j.row(21).action, undefined)
  const before = calls.length
  j.recalculate(dictionary('test', 'CSV', [[2, '62.01', 'Разработка ПО', 'string']]).dict)
  assert.equal(j.row(2).activity?.title, 'Разработка ПО')
  assert.equal(calls.length, before)
  const log = reopened.log(j.meta.id)
  assert.ok(log.length && !log.includes(one) && !log.includes(key) && !log.includes('Маяк'))
  assert.ok(!JSON.stringify(reopened.open(j.meta.id)).includes(key))
  assert.equal(reopened.open(j.meta.id).rows[0].action?.kind, 'accept')
  assert.equal(reopened.history().length, 1)
  reopened.clear()
  assert.deepEqual(reopened.history(), [])
})
test('Остановка во время запроса, частичный отчёт и продолжение из кэша', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const { job, remote, calls } = setup(b)
  let first = true
  job.remote = async (call) => {
    if (first) {
      first = false
      job.stop()
    }
    return remote(call)
  }
  await job.run()
  assert.equal(job.stage, 'Приостановлено')
  assert.equal(calls.length, 1)
  const partial = report(job, b, defaults)
  assert.ok(partial.preview.file.includes('частично'))
  await render(job, b, defaults, partial)
  assert.equal(calls.length, 1)
  await job.run()
  assert.equal(job.stage, 'Завершено')
  assert.equal(calls.filter((r) => r.query === calls[0].query).length, 1)
})
test('Ошибка не присваивает оценку, пустой ответ кэшируется, смена учётной записи разделяет кэш', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const { job, calls, remote } = setup(b)
  job.remote = async () => {
    throw Error('Сеть недоступна')
  }
  await job.run()
  assert.equal(job.row(2).result.confidence, undefined)
  assert.equal(job.row(2).state, 'Остановлено')
  job.remote = remote
  const q = { query: 'Нет в испытательном наборе', count: 20 }
  const [a, d] = await Promise.all([job.lookup('suggest', q, true), job.lookup('suggest', q, true)])
  assert.equal(a.size, 0)
  assert.equal(d.size, 0)
  assert.equal(calls.length, 1)
  assert.ok((await job.lookup('suggest', q, true)).cached)
  job.meta.account = scope('other')
  await assert.rejects(job.lookup('suggest', q, true), /Подключите/)
})
test('Фильтрация и сортировка не переставляют строки в выгрузке, отказ блокирует запись', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const { job } = setup(b)
  await job.run()
  const view = job.page({ sort: 'n', query: '', desc: true, filter: '100% по ИНН', offset: 0 })
  assert.equal(view.total, 5)
  assert.equal(view.rows[0].n, 24)
  await job.decide(2, 'skip', -1, false, '', '', '')
  const out = report(job, b, { ...defaults, manual: true })
  assert.ok(!out.grid.get(2)?.has(3))
  assert.equal(out.grid.get(21)?.get(3)?.value, one)
  assert.equal(job.rows[0].n, 2)
})
test('Ручное подтверждение локально, один новый запрос на изменённый ИНН, восстановление и отмена', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const { job, store, calls, remote } = setup(b)
  await job.run()
  const before = calls.length
  const count = job.summary().sure
  await job.decide(2, 'accept', 0, false, '', '', '')
  assert.equal(job.summary().pendingInns, 0)
  await job.decide(4, 'accept', 0, false, '', '', '')
  assert.equal(job.summary().sure, count + 1)
  assert.equal(job.summary().certain, 7)
  assert.equal(job.row(4).activity?.code, '')
  const page = job.page({ sort: 'n', query: '', desc: false, filter: 'Уверен', offset: 0 })
  assert.ok(page.rows.find((r) => r.n === 4)?.certain)
  assert.equal(calls.length, before)
  const saved = store.open(job.meta.id)
  const j = new Job(saved.meta, saved.rows, store, remote)
  assert.equal(j.summary().pendingInns, 1)
  const target = j.row(4)
  const other = j.row(21)
  other.action = target.action
  assert.equal(j.summary().pendingRows, 2)
  const inn = target.action!.selected!.inn
  await j.lookup('findById', byId(inn), true)
  const prior = calls.length
  assert.deepEqual(await j.refreshActivities(), { updated: 2, remaining: 0 })
  assert.equal(calls.length, prior + 1)
  assert.equal(calls.at(-1).query, inn)
  assert.equal(j.row(4).activity?.code, '62.01')
  assert.equal(j.row(4).activity?.title, 'Информация и связь')
  await j.refreshActivities()
  assert.equal(calls.length, prior + 1)
  await j.decide(4, 'undo', 0, false, '', '', '')
  assert.equal(j.row(4).result.confidence, unsure)
  assert.equal(j.summary().pendingInns, 0)
})
test('Без отраслей и кодов не запрашиваем подтверждённый ИНН. При ошибке обновления оставляем его в очереди', async () => {
  const b = await new Book('demo/input.xlsx').open()
  const { job, calls } = setup(b, { getCode: false, getIndustry: false })
  await job.run()
  const before = calls.length
  await job.decide(4, 'accept', 0, false, '', '', '')
  assert.equal(job.summary().pendingInns, 0)
  assert.equal(report(job, b, defaults).grid.get(4)?.get(3)?.value, '9900995027')
  assert.equal(calls.length, before)
  job.meta.config.getCode = true
  await job.decide(4, 'accept', 1, false, '', '', '')
  job.remote = async () => {
    throw Error('offline')
  }
  await assert.rejects(job.refreshActivities(), /offline/)
  assert.equal(job.summary().pendingInns, 1)
  await job.decide(4, 'undo', 0, false, '', '', '')
  assert.equal(job.summary().pendingInns, 0)
})
test('Девять режимов XLSX, ручная замена и отмена, независимость переноса и отчёта', async () => {
  const b = await new Book('demo/input.xlsx').open(),
    { job, calls } = setup(b)
  await job.run()
  await job.decide(4, 'accept', 1, false, '', '', '=1+1')
  assert.equal(job.row(4).result.confidence, unsure)
  const before = calls.length
  for (const policy of ['view', 'sure', 'both'] as const)
    for (const level of ['short', 'standard', 'full'] as const) {
      const opt: Output = { ...defaults, policy, report: level, manual: true, scores: true }
      const prepared = report(job, b, opt)
      const bytes = await render(job, b, opt, prepared)
      const copy = new ExcelJS.Workbook()
      await copy.xlsx.load(bytes as any)
      const s = copy.getWorksheet('Компании')!
      assert.equal(s.getCell('C2').text, policy === 'view' ? '' : one)
      assert.equal(s.getCell('C3').text, policy === 'both' ? one : '')
      assert.equal(s.getCell('E3').text, policy === 'both' ? 'Информация и связь' : '')
      assert.equal(s.getCell('C4').text, policy === 'view' ? '' : '9900995034')
      assert.equal(s.getCell('C8').text, policy === 'both' ? '0700995055' : '')
      assert.equal(s.getCell('C18').text, 'Заполнено вручную')
      assert.equal(s.getCell('E2').text, 'Контроль сохранения')
      assert.equal(s.getCell('C1').text, 'Добавлено ИНН')
      assert.equal(s.getCell('G4').text, 'Уверен. Подтверждено пользователем')
      assert.equal(s.getCell('H4').text, 'Да')
      assert.equal(s.getCell('H5').text, 'Да')
      assert.equal(s.getCell('H8').text, '')
      if (level !== 'short') assert.equal(s.getCell('J7').text, one)
      assert.equal(copy.getWorksheet('Отрасли')!.getCell('A2').text, 'Контроль сохранения')
      const totals = new Map<string, string>()
      copy.getWorksheet('Итоги')!.eachRow((r) => {
        totals.set(r.getCell(1).text, r.getCell(2).text)
      })
      assert.equal(totals.get('Отрасли'), String(prepared.preview.writes['Отрасли'] || 0))
      assert.equal(totals.get('Справочник отраслей'), job.summary().industry)
      assert.equal(!!copy.getWorksheet('Кандидаты'), level !== 'short')
      assert.equal(!!copy.getWorksheet('Ход проверки'), level === 'full')
      assert.equal(s.getRow(4).findCell(1)?.type, ExcelJS.ValueType.String)
      const xml = await (await JSZip.loadAsync(bytes)).file('xl/worksheets/sheet1.xml')!.async('string')
      assert.ok(!xml.includes(key) && !xml.includes('<f>1+1'))
    }
  assert.equal(calls.length, before)
  await job.decide(4, 'undo', 0, false, '', '', '')
  assert.equal(job.row(4).action, undefined)
  const opts = { ...defaults, separate: true }
  const copy = new ExcelJS.Workbook()
  await copy.xlsx.load((await render(job, b, opts, report(job, b, opts))) as any)
  assert.ok(copy.getWorksheet('Результаты'))
})
