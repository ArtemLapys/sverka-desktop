import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { Removal } from './core/removal'
import { Book } from './core/book'
import { plan } from './core/input'
import { Job } from './core/job'
import { Store, signature, type Meta } from './core/store'
import { Failure, type Call } from './core/api'
import type { Answer } from './model'
import { hints } from './core/industry'
import { report, saveCopy } from './core/report'
import type { Config, Dictionary, Summary, Output } from './model'

const bus = parentPort!
const store = new Store(new DatabaseSync(workerData.database))
store.purge(workerData.days)
const removal = new Removal(store)
let current: Job | undefined,
  source: Book | undefined,
  draft: Book | undefined,
  ruleBook: Book | undefined,
  loaded: Dictionary | undefined,
  selected: Dictionary | undefined
let exporting: { options: Output; plan: ReturnType<typeof report>; revision: number; id: string } | undefined
let detached = false
let locked = false
const waiting = new Map<
  number,
  { yes: (r: { answer: Answer; used: number }) => void; no: (e: Error) => void }
>()
let seq = 0
function remote(call: Call) {
  return new Promise<{ answer: Answer; used: number }>((yes, no) => {
    waiting.set(++seq, { yes, no })
    bus.postMessage({ call, seq })
  })
}
const notify = (progress: Summary) => bus.postMessage({ progress })
const active = () => {
  if (!current) throw Error('Сначала откройте задание.')
  return current
}
function launch(j: Job, offline = false) {
  if (j.running) throw Error('Проверка уже запущена.')
  void j.run(offline).catch((e) => {
    j.running = false
    j.message = e.message
    notify(j.summary())
  })
  return j.summary()
}
async function check(j: Job) {
  const m = j.meta
  const b = await new Book(m.path).open()
  const p = b.preview(m.config.sheet, m.config.header)
  if (signature(b.digest, p.headers, m.config) !== m.signature) {
    const columns = m.headers.filter((h, i) => p.headers[i] !== h)
    throw Error(
      'Книга или версия правил изменилась. ' +
        (columns.length
          ? 'Изменены заголовки — ' + columns.join(', ')
          : 'Отличаются данные листа или файл.') +
        ' Начните новое задание.',
    )
  }
  return b
}
async function command(cmd: string, d: any, account: string, used: number) {
  if (current && cmd !== 'restore') current.used = Math.max(current.used, used)
  if (detached && ['resume', 'cache', 'search', 'decide'].includes(cmd))
    throw Error('Изменилась исходная книга. Создайте новое задание.')
  if (
    current?.running &&
    [
      'start',
      'clear',
      'remove',
      'removal',
      'restore',
      'resume',
      'cache',
      'exportPlan',
      'save',
      'discard',
      'decide',
      'search',
    ].includes(cmd)
  )
    throw Error('Сначала поставьте проверку на паузу.')
  switch (cmd) {
    case 'open':
      draft = await new Book(d).open()
      return draft.preview()
    case 'chooseRules':
      ruleBook = await new Book(d).open()
      return ruleBook.preview()
    case 'preview':
      return (d.dictionary ? ruleBook : draft)!.preview(d.sheet, d.header)
    case 'csv':
      if (!ruleBook?.csv) throw Error('Выберите CSV.')
      ruleBook = await new Book(ruleBook.path).open(d.delimiter, d.encoding)
      return ruleBook.preview()
    case 'dictionary': {
      const { dict, view } = ruleBook!.rules(d.sheet, d.header, d.map)
      loaded = dict
      return view
    }
    case 'classify': {
      if (d.custom && !loaded) throw Error('Сначала выберите справочник.')
      selected = d.custom ? loaded : undefined
      return d.apply ? active().recalculate(selected) : 0
    }
    case 'hints':
      return hints(d, current?.meta.dict)
    case 'plan':
    case 'start': {
      if (!draft) throw Error('Выберите файл.')
      const config: Config = { ...d, map: { ...d.map } }
      if (config.onlyInn) {
        delete config.map.name
        delete config.map.ogrn
        delete config.map.kpp
        delete config.map.city
      }
      if (config.local) {
        config.getCode = false
        config.getIndustry = true
      }
      if (!config.getCode && !config.getIndustry) delete config.map.code
      const { rows, view } = plan(draft.sources(config), config, selected)
      if (cmd === 'plan') return view
      if (!view.canStart) throw Error('Нет доступных строк. Проверьте столбцы и условия.')
      if (view.network && !account) throw Error('Подключите DaData, чтобы проверить организации.')
      const headers = draft.preview(d.sheet, d.header).headers
      const meta: Meta = {
        path: draft.path,
        digest: draft.digest,
        id: randomUUID(),
        date: Date.now(),
        headers,
        config,
        dict: config.getIndustry ? selected : undefined,
        account,
        hits: 0,
        risk: draft.risk,
        signature: signature(draft.digest, headers, config),
      }
      const job = new Job(meta, rows, store, remote, notify)
      job.init()
      if (current) removal.forget(current.meta.id)
      source = draft
      current = job
      detached = false
      return launch(job)
    }
    case 'pause':
    case 'stop':
      if (current?.running)
        current.stop(cmd === 'pause' ? undefined : 'Остановлено. Готовые строки доступны для экспорта.')
      return
    case 'resume':
    case 'cache': {
      const j = active()
      if (cmd === 'resume') {
        if (!account) throw Error('Подключите DaData, чтобы проверить организации.')
        source = await check(j)
        if (j.meta.account !== account) {
          for (const r of j.rows)
            if (r.state === 'Остановлено' || r.state === 'Ожидает') {
              delete r.hits
              delete r.partial
            }
        }
        j.meta.account = account
        j.meta.config.budget = d
      }
      return launch(j, cmd === 'cache')
    }
    case 'history':
      return store.history()
    case 'restore': {
      const { meta, rows } = store.open(d)
      const j = new Job(meta, rows, store, remote, notify)
      try {
        source = await check(j)
        detached = false
        j.meta.risk = source.risk
      } catch (e: any) {
        detached = true
        // Для автономного отчёта достаточно снимка заголовков и сохранённых полей.
        source = new Book(meta.path)
        const sheet = source.book.addWorksheet(meta.config.sheet)
        sheet.getRow(meta.config.header).values = meta.headers
        source.widths.set(meta.config.sheet, meta.headers.length)
        j.message =
          (e.code === 'ENOENT' ? 'Исходный файл недоступен.' : e.message) +
          ' Доступен отдельный отчёт. Для новой проверки откройте файл заново.'
        j.meta.risk = 'Исходная книга недоступна или изменена.'
      }
      j.used = used
      j.stage = rows.some((r) => ['Ожидает', 'Остановлено'].includes(r.state))
        ? 'Приостановлено'
        : 'Завершено'
      current = j
      selected = loaded = meta.dict
      j.publish(true)
      return j.summary()
    }
    case 'removal':
    case 'remove': {
      if (waiting.size) throw Error('Дождитесь окончания запросов.')
      const id = cmd === 'remove' ? d.id : d
      if (cmd === 'removal') return removal.plan(id)
      const result = removal.confirm(id, d.token)
      if (current?.meta.id === id) {
        current = undefined
        source = draft = ruleBook = undefined
        selected = loaded = undefined
        exporting = undefined
        detached = false
      }
      return result
    }
    case 'clear':
      removal.reset()
      store.clear()
      current = undefined
      source = draft = ruleBook = undefined
      selected = loaded = undefined
      exporting = undefined
      return
    case 'discard':
      draft = undefined
      return
    case 'page':
      return active().page(d)
    case 'detail':
      return active().detail(d)
    case 'cancelSearch':
      current?.cancelSearch()
      return
    case 'refreshActivities': {
      const job = active()
      if (!account) throw Error('Подключите DaData для обновления кодов.')
      if (job.meta.id !== d.id || job.pendingActivities().size !== d.count)
        throw Error('Список ИНН изменился. Повторите сверку.')
      job.meta.account = account
      return job.refreshActivities()
    }
    case 'search':
    case 'decide': {
      const j = active()
      if (cmd === 'search') {
        if (!account) throw Error('Подключите DaData для проверки реквизитов.')
        j.meta.account = account
      }
      return cmd === 'search'
        ? j.search(d.n, d.q)
        : j.decide(d.n, d.kind, d.index, d.group, d.code, d.industry, d.comment)
    }
    case 'exportPlan': {
      const j = active()
      if ((detached || source?.risk.includes('защищён')) && !d.separate)
        throw Error('Доступен только отдельный отчёт.')
      const result = report(j, source!, d)
      exporting = { options: d, plan: result, revision: j.revision, id: j.meta.id }
      return result.preview
    }
    case 'save': {
      const j = active()
      if (
        !exporting ||
        exporting.id !== j.meta.id ||
        exporting.revision !== j.revision ||
        d.token !== exporting.plan.preview.token
      )
        throw Error('Обновите предпросмотр отчёта.')
      const path = await saveCopy(d.path, source!, j, exporting.options, exporting.plan)
      removal.track(j.meta, path)
      return path
    }
    case 'saveLog': {
      const j = active(),
        { file, sheet, message, industry, risk, ...safe } = j.summary()
      const log = JSON.stringify(safe) + '\n' + store.log(safe.id)
      await writeFile(d, log, { flag: 'wx' })
      removal.track(j.meta, d)
      return d
    }
    default:
      throw Error('Недоступная команда.')
  }
}
bus.on('message', async (msg) => {
  if (msg.seq) {
    const p = waiting.get(msg.seq)
    waiting.delete(msg.seq)
    if (current) current.used = Math.max(current.used, msg.used)
    if (msg.error) p?.no(new Failure(msg.code, msg.error))
    else p?.yes(msg)
    return
  }
  const { id, cmd, data, account, used } = msg
  const exclusive = ![
    'pause',
    'stop',
    'page',
    'detail',
    'history',
    'cancelSearch',
    'hints',
    'plan',
    'preview',
    'dictionary',
    'exportPlan',
  ].includes(cmd)
  if (locked && exclusive) {
    bus.postMessage({ id, error: 'Подождите завершения текущего действия.' })
    return
  }
  if (exclusive) locked = true
  try {
    const result = await command(cmd, data, account, used)
    bus.postMessage({ id, result })
  } catch (e: any) {
    const errors: Record<string, string> = {
      ENOENT: 'Исходный файл или папка недоступны. Проверьте путь.',
      EPERM: 'Нет доступа к файлу. Закройте Excel или выберите другую папку.',
      EBUSY: 'Файл занят. Закройте Excel и повторите.',
      EACCES: 'Нет прав на чтение или запись.',
      ENOSPC: 'Недостаточно места на диске.',
      EEXIST: 'Выберите новое имя файла.',
    }
    bus.postMessage({
      id,
      error:
        errors[e.code] ||
        (/[\u0400-\u04ff]/.test(e.message)
          ? e.message
          : 'Не удалось обработать файл. Проверьте формат и повторите.'),
    })
  } finally {
    if (exclusive) locked = false
  }
})
