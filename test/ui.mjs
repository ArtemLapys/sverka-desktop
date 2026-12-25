import { _electron } from 'playwright-core'
import { mkdtempSync, mkdirSync, existsSync, readFileSync, copyFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
const folder = mkdtempSync(join(tmpdir(), 'Сверка тест '))
const actual = process.argv[2]
if (!actual) copyFileSync('demo/input.xlsx', join(folder, 'input.xlsx'))
const env = { ...process.env, SVERKA_TEST: folder }
delete env.DADATA_API_KEY
delete env.ELECTRON_RUN_AS_NODE
mkdirSync('artifacts', { recursive: true })
const launch = () =>
  _electron.launch({
    ...(actual ? { executablePath: resolve(actual) } : {}),
    args: [...(actual ? [] : ['test/fixture.cjs']), '--user-data-dir=' + folder],
    env,
    timeout: 30000,
  })
const app = await launch()
app.on('console', (m) => {
  if (['warning', 'error'].includes(m.type())) console.log('electron', m.text().slice(0, 200))
})
const w = await app.firstWindow()
w.setDefaultTimeout(7500)
w.on('pageerror', (e) => console.log(e.message))
w.on('console', (m) => {
  if (['error', 'warning'].includes(m.type())) console.log('ui', m.text().slice(0, 250))
})
const button = (name) => w.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const shot = async (n) => {
  await w.waitForTimeout(380)
  await w.screenshot({ path: 'artifacts/' + n + '.png' })
}
async function reasonFor(control, pattern, visible = true) {
  await control.waitFor()
  assert.equal(await control.isDisabled(), true)
  const id = await control.getAttribute('aria-describedby')
  assert.ok(id)
  const description = w.locator('[id="' + id + '"]')
  if (visible) await description.waitFor()
  assert.match(await description.innerText(), pattern)
}
try {
  await button('Выбрать файл Excel').waitFor()
  await w.getByText(/^Версия \d+\./).waitFor({ state: 'attached' })
  await w.evaluate(() => document.fonts.ready)
  await shot(actual ? 'packaged' : 'home')
  await click('Сменить тему')
  await shot('dark')
  await click('Сменить тему')
  assert.equal(await w.evaluate(() => typeof window.require), 'undefined')
  assert.equal(await w.evaluate(async () => (await window.desktop.call('status')).value.limit), 10000)
  assert.deepEqual(await w.evaluate(async () => (await window.desktop.call('history')).value), [])
  const unavailable = w.locator('nav .blockedAction')
  await unavailable.hover()
  await reasonFor(button('Результаты'), /Запустите новую проверку/)
  await w.mouse.move(2, 2)
  await unavailable.focus()
  await reasonFor(button('Результаты'), /История/)
  await w.keyboard.press('Escape')
  await unavailable.locator('[role=tooltip]').waitFor({ state: 'hidden' })
  await click('Новая проверка')
  const choices = w.locator('.taskList button')
  await choices.first().waitFor()
  assert.equal(await choices.count(), 3)
  await shot('actions')
  await choices.nth(1).click()
  await w.locator('dialog input').waitFor()
  await click('Закрыть')
  if (!actual) {
    await click('Справочники')
    await shot('directories')
    await click('Открыть PDF')
    await click('Краткая справка')
    await w.getByText('Выберите задачу', { exact: true }).first().waitFor()
    assert.equal(await app.evaluate(() => global.guide), true)
    await click('Новая проверка')
    await choices.first().click()
    await w.getByText('Предпросмотр', { exact: false }).first().waitFor()
    const task = w
      .locator('label')
      .filter({ hasText: /^\s*Задача\s*/ })
      .locator('select')
    const next = button('Далее')
    await task.selectOption('local')
    await reasonFor(next, /столбец «ОКВЭД»/)
    await shot('blocked')
    await task.selectOption('inn')
    const inn = w
      .locator('label')
      .filter({ hasText: /^\s*ИНН\s*/ })
      .locator('select')
    const oldInn = await inn.inputValue()
    await inn.selectOption('')
    await reasonFor(next, /столбец «ИНН»/)
    await task.selectOption('all')
    const company = w
      .locator('label')
      .filter({ hasText: /^\s*Название организации\s*/ })
      .locator('select')
    const oldCompany = await company.inputValue()
    await company.selectOption('')
    await reasonFor(next, /названием организации/)
    await company.selectOption(oldCompany)
    await inn.selectOption(oldInn)
    await w.locator('.wizardFoot .blockReason').waitFor({ state: 'detached' })
    assert.equal(await next.isEnabled(), true)
    await shot('columns')
    await click('Далее')
    const code = w.getByText('Определить ОКВЭД', { exact: true })
    await code.click()
    await reasonFor(next, /Включите «Определить ОКВЭД»/)
    await code.click()
    await w.locator('.wizardFoot .blockReason').waitFor({ state: 'detached' })
    await shot('rules')
    await click('Далее')
    await reasonFor(w.locator('.wizardFoot button.primary'), /Страна/)
    await w.getByText('Считать файл российским', { exact: true }).first().click()
    await button('Начать проверку в DaData').waitFor()
    assert.equal(await app.evaluate(() => global.calls.length), 0)
    const start = button('Начать проверку в DaData')
    await reasonFor(start, /подключите DaData/)
    const budget = w.locator('input[type=number]')
    await budget.fill('')
    await reasonFor(start, /100 000 000/)
    await budget.fill('9000')
    await reasonFor(start, /подключите DaData/)
    await click('Подключить DaData')
    await reasonFor(button('Проверить подключение'), /Введите API-ключ/)
    await w.locator('input[type=password]').fill('fixture')
    if (process.platform === 'win32') await w.getByText('Запомнить на этом устройстве').click()
    await click('Проверить подключение')
    await click('Готово')
    if (process.platform === 'win32') assert.ok(!readFileSync(join(folder, 'key.bin')).includes('fixture'))
    assert.deepEqual(await app.evaluate(() => global.calls), [
      { query: '7707083893', count: 1, branch_type: 'MAIN' },
    ])
    await shot('plan')
    await click('Начать проверку в DaData')
    await w.getByText('Завершено', { exact: true }).first().waitFor({ timeout: 30000 })
    await shot('results')
    await w.getByText('ООО «Сигнал Демо»', { exact: true }).first().click()
    await w.getByText(/Сравнение кандидатов/).waitFor()
    await reasonFor(button('Подтвердить'), /Выберите компанию/)
    await shot('review')
    await w.locator('.candidate').first().click()
    assert.equal(await button('Подтвердить').isEnabled(), true)
    assert.equal(await w.locator('.sticky .blockReason').count(), 0)
    const requestsBeforeReview = await app.evaluate(() => global.calls.length)
    await click('Подтвердить')
    await w.locator('dialog').waitFor({ state: 'hidden' })
    await w.getByText('Уверен. Подтверждено пользователем', { exact: true }).first().waitFor()
    await w.locator('.confirmedGrade').scrollIntoViewIfNeeded()
    await shot('confirmed')
    await click('Обзор')
    await button('Запросить в DaData').waitFor()
    await shot('update')
    await click('Без обновления')
    await click('Результаты')
    await click('Экспорт в Excel')
    await button('Запросить в DaData').waitFor()
    assert.equal(await app.evaluate(() => global.calls.length), requestsBeforeReview)
    await click('Запросить в DaData')
    await button('Сохранить копию').waitFor()
    assert.equal(await app.evaluate(() => global.calls.length), requestsBeforeReview + 1)
    await button('Сохранить копию').waitFor()
    await shot('export')
    const before = await app.evaluate(() => global.calls.length)
    await click('Сохранить копию')
    await w.getByText('Копия сохранена и проверена', { exact: false }).first().waitFor({ timeout: 10000 })
    assert.equal(await app.evaluate(() => global.calls.length), before)
    const b = new ExcelJS.Workbook()
    await b.xlsx.readFile(join(folder, 'Результат проверки.xlsx'))
    assert.equal(b.getWorksheet('Компании').getCell('C2').text, '9900995010')
    assert.equal(b.getWorksheet('Компании').getCell('C1').text, 'Добавлено ИНН')
    assert.equal(b.getWorksheet('Компании').getCell('C4').text, '9900995027')
    assert.equal(b.getWorksheet('Компании').getCell('G4').text, 'Уверен. Подтверждено пользователем')
    assert.equal(b.getWorksheet('Компании').getCell('H4').text, 'Да')
    assert.equal(b.getWorksheet('Компании').getCell('E4').text, 'Информация и связь')
    assert.equal(b.getWorksheet('Компании').getCell('H5').text, 'Да')
    await click('Настройки')
    const days = w.locator('input[max="365"]')
    await days.fill('366')
    await reasonFor(button('Сохранить настройки'), /365/)
    await days.fill('30')
    await click('Сверить тариф')
    await w.locator('dialog input').fill('one-use')
    await click('Получить статистику')
    await click('Подставить лимит тарифа')
    await click('Сохранить настройки')
    await w.getByText('Настройки сохранены').waitFor()
    const status = await w.evaluate(async () => (await window.desktop.call('status')).value)
    assert.equal(status.tariff.balance, 20000)
    assert.equal(status.limit, 50000)
    assert.ok(!JSON.stringify(status).includes('one-use'))
    await click('Сверить тариф')
    assert.equal(await w.locator('dialog input').inputValue(), '')
    await click('Закрыть')
    console.log(
      'UI OK',
      before,
      'mock calls,',
      b.worksheets.map((s) => s.name),
    )
  } else {
    const b = new ExcelJS.Workbook()
    b.addWorksheet('Коды').addRows([
      ['ОКВЭД', 'ID'],
      ['62.01', 0],
      ['01.11', 1],
    ])
    const input = join(folder, 'Тест кодов.xlsx')
    const output = join(folder, 'Результат.xlsx')
    await b.xlsx.writeFile(input)
    await app.evaluate(
      ({ dialog }, { input, output }) => {
        dialog.showOpenDialog = async () => ({ filePaths: [input] })
        dialog.showSaveDialog = async () => ({ filePath: output })
      },
      { input, output },
    )
    await click('Новая проверка')
    await choices.last().click()
    await click('Далее')
    await click('Далее')
    await click('Определить отрасли')
    await w.getByText('Завершено', { exact: true }).waitFor()
    await click('Экспорт в Excel')
    await click('Сохранить копию')
    await w.getByText('Копия сохранена и проверена', { exact: false }).first().waitFor()
    const result = new ExcelJS.Workbook()
    await result.xlsx.readFile(output)
    assert.ok(result.worksheets[0].getRow(2).values.includes('Информация и связь'))
    console.log('Packaged OK, offline XLSX import, classification, export')
  }
} catch (e) {
  await shot('error')
  console.log((await w.locator('body').innerText()).slice(-800))
  throw e
} finally {
  await app.close()
}
if (!actual) {
  const second = await launch()
  try {
    const page = await second.firstWindow()
    page.setDefaultTimeout(7500)
    await page.getByText('input.xlsx', { exact: true }).first().click()
    await page.getByRole('heading', { name: 'Результаты проверки' }).waitFor()
    await page.getByText('Завершено', { exact: true }).waitFor()
    const r = await page.evaluate(async () => (await window.desktop.call('detail', 4)).value)
    assert.equal(r.row.action.kind, 'accept')
    assert.equal(await second.evaluate(() => global.calls.length), 0)
    if (process.platform === 'win32') {
      assert.equal(await page.evaluate(async () => (await window.desktop.call('status')).value.ready), true)
      const connection = await page.evaluate(async () => (await window.desktop.call('status')).value)
      assert.equal(connection.limit, 50000)
      assert.ok(connection.lastSuccess && !connection.checked)
      await page.getByRole('button', { name: 'Обзор', exact: true }).click()
      await page.locator('.quickTools button').first().click()
      await page.locator('dialog input').fill('9900995010')
      await page.getByRole('button', { name: 'Найти название' }).click()
      await page.locator('dialog strong').first().waitFor()
      assert.equal(await second.evaluate(() => global.calls.length), 1)
      await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
      await page.evaluate(() => window.desktop.call('forget'))
      assert.equal(existsSync(join(folder, 'key.bin')), false)
    }
    console.log('Restore OK, no new requests')
  } finally {
    await second.close()
  }
  copyFileSync('demo/example.xlsx', join(folder, 'input.xlsx'))
  const third = await launch()
  try {
    const page = await third.firstWindow()
    page.setDefaultTimeout(7500)
    await page.getByText('input.xlsx', { exact: true }).first().click()
    await page
      .getByText(/Книга или версия правил изменилась/)
      .first()
      .waitFor()
    const s = await page.evaluate(async () => window.desktop.call('resume', 120))
    assert.ok(s.error)
    const r = await page.evaluate(async () =>
      window.desktop.call('exportPlan', {
        policy: 'view',
        report: 'short',
        manual: false,
        scores: false,
        separate: true,
      }),
    )
    assert.deepEqual(r.value.sheets, ['Результаты', 'Итоги'])
    await third.evaluate(
      ({ dialog }, out) => {
        dialog.showSaveDialog = async () => ({ filePath: out })
      },
      join(folder, 'Из снимка.xlsx'),
    )
    assert.ok((await page.evaluate((token) => window.desktop.call('save', token), r.value.token)).value)
    assert.equal(await third.evaluate(() => global.calls.length), 0)
    console.log('Changed workbook detected, separate report OK')
    await page.getByRole('button', { name: 'История', exact: true }).click()
    await page.locator('.removeOne').click()
    await page.getByRole('button', { name: 'Удалить безвозвратно' }).click()
    await page.getByText('Проверок пока нет').waitFor()
    assert.ok(existsSync(join(folder, 'input.xlsx')))
    assert.ok(
      !existsSync(join(folder, 'Из снимка.xlsx')) && !existsSync(join(folder, 'Результат проверки.xlsx')),
    )
    console.log('Deletion and preservation of original OK')
  } finally {
    await third.close()
  }
}
