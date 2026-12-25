import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell, session } from 'electron'
import { Worker } from 'node:worker_threads'
import { join, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync, writeFileSync, unlinkSync, statSync } from 'node:fs'
import { validInn } from './core/legacy.js'
import { Dadata, Quota, scope, byId } from './core/api'
import { schema, type Cmd } from './commands'
import type { Summary } from './model'

app.setName('Сверка')
const page = join(__dirname, 'ui', 'index.html')
const folder = app.getPath('userData'),
  vault = join(folder, 'key.bin'),
  settings = join(folder, 'preferences.json'),
  database = join(folder, 'jobs.sqlite')
let window: BrowserWindow,
  worker: Worker,
  client: Dadata,
  days = 30,
  notice = '',
  num = 0,
  last: Summary | undefined
let saving: { token: string; file: string } | undefined
let quit = false
const pending = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>()
async function available() {
  try {
    return (
      (await safeStorage.isAsyncEncryptionAvailable()) &&
      (process.platform !== 'linux' ||
        !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))
    )
  } catch {
    return false
  }
}
async function key(text: string, remember: boolean) {
  const value = text.trim() || client.key
  if (!value || !/^[\x21-\x7E]+$/.test(value)) throw Error('Введите API-ключ без пробелов.')
  client.setKey(value)
  notice = ''
  if (existsSync(vault)) unlinkSync(vault)
  if (remember) {
    try {
      if (!(await available())) throw Error()
      writeFileSync(vault, await safeStorage.encryptStringAsync(value), { mode: 0o600 })
    } catch {
      notice = 'Защищённое хранилище недоступно. Ключ останется только до выхода.'
    }
  }
}
async function status() {
  return {
    ready: !!client.key,
    checked: client.checked,
    lastSuccess: client.quota.last(client.key),
    stored: existsSync(vault),
    // На macOS даже проверка хранилища может открыть системный диалог.
    // Проверяем Связку ключей только при сохранении или чтении ключа.
    available: process.platform === 'darwin' || (await available()),
    used: client.quota.today(client.key),
    limit: client.limit,
    tariff: client.quota.tariff(client.key),
    folder,
    days,
    notice,
    appVersion: app.getVersion(),
  }
}
function rpc(cmd: string, data?: unknown) {
  const id = ++num
  return new Promise<any>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    worker.postMessage({
      cmd,
      id,
      data,
      account: scope(client.key),
      used: client.quota.count(cmd === 'restore' ? String(data) : last?.id || ''),
    })
  })
}
function spawn() {
  worker = new Worker(join(__dirname, 'worker.cjs'), { workerData: { database, days } })
  worker.on('message', async (m) => {
    if (m.progress) {
      last = m.progress
      if (!window.isDestroyed()) window.webContents.send('progress', last)
      if (quit && !last?.running) app.quit()
    } else if (m.call) {
      const { seq, call } = m
      try {
        const answer = await client.send(call)
        worker.postMessage({ seq, answer, used: client.quota.count(call.id) })
      } catch (e: any) {
        if (!call.manual && !['400', '413'].includes(e.code)) client.paused.add(call.id)
        worker.postMessage({ seq, code: e.code, error: e.message, used: client.quota.count(call.id) })
      }
    } else {
      const task = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) task?.reject(Error(m.error))
      else task?.resolve(m.result)
    }
  })
  worker.on('error', () => {
    for (const p of pending.values())
      p.reject(Error('Обработчик остановлен. Перезапустите приложение и откройте задание из истории.'))
    pending.clear()
    if (last) {
      last.running = false
      last.message = 'Обработчик остановлен. Перезапустите приложение.'
      window.webContents.send('progress', last)
    }
  })
}
async function handle(cmd: Cmd, data: any) {
  switch (cmd) {
    case 'status':
      return status()
    case 'findInn': {
      if (!validInn(data)) throw Error('Проверьте длину и контрольные цифры ИНН.')
      if (last?.running) throw Error('Сначала поставьте текущую проверку на паузу.')
      const a = await client.send(
        { method: 'findById', body: byId(data), id: '', budget: 1, account: scope(client.key) },
        true,
      )
      return {
        partial: a.partial,
        items: a.cards
          .filter(
            (c) =>
              c.inn === data &&
              c.branch !== 'BRANCH' &&
              c.type === (data.length === 12 ? 'INDIVIDUAL' : 'LEGAL'),
          )
          .map(({ label, ogrn, place, status }) => ({ label, ogrn, place, status })),
      }
    }
    case 'remove': {
      const result = await rpc(cmd, data)
      client.paused.delete(data.id)
      if (last?.id === data.id) {
        last = undefined
        saving = undefined
      }
      client.quota.db.prepare('DELETE FROM runs WHERE id=?').run(data.id)
      return result
    }
    case 'guide': {
      const file = app.isPackaged
        ? join(process.resourcesPath, 'Sverka-Guide.pdf')
        : join(__dirname, '..', 'docs', 'Sverka-Guide.pdf')
      if (await shell.openPath(file))
        throw Error(
          'Не удалось открыть PDF. Проверьте программу для чтения PDF или откройте краткую справку.',
        )
      return
    }
    case 'tariff':
      if (last?.running) throw Error('Поставьте проверку на паузу перед сверкой тарифа.')
      await client.syncTariff(data)
      return status()
    case 'profile':
      return shell.openExternal('https://dadata.ru/profile/#info')
    case 'credentials':
      if (last?.running) throw Error('Поставьте проверку на паузу перед сменой ключа.')
      await key(data.key, data.remember)
      await client.test()
      return status()
    case 'forget':
      if (last?.running) throw Error('Сначала поставьте проверку на паузу.')
      if (existsSync(vault)) unlinkSync(vault)
      client.setKey('')
      notice = ''
      return status()
    case 'settings':
      client.quota.saveBudget(client.key, data.limit)
      client.limit = data.limit
      days = data.days
      writeFileSync(settings, JSON.stringify({ days, limit: client.quota.budget('') }))
      return status()
    case 'open':
    case 'drop':
    case 'chooseRules': {
      const rules = cmd === 'chooseRules'
      const path =
        cmd === 'drop'
          ? data
          : (
              await dialog.showOpenDialog(window, {
                title: rules ? 'Выберите справочник' : 'Открыть книгу Excel',
                filters: [
                  {
                    name: rules ? 'Справочник' : 'Книга Excel',
                    extensions: rules ? ['xlsx', 'csv'] : ['xlsx'],
                  },
                ],
                properties: ['openFile'],
              })
            ).filePaths[0]
      if (!path) return
      if (
        !(rules ? ['.csv', '.xlsx'] : ['.xlsx']).includes(extname(path).toLowerCase()) ||
        !statSync(path).isFile()
      )
        throw Error('Выберите файл подходящего формата.')
      return rpc(rules ? cmd : 'open', path)
    }
    case 'stats':
      return [database, database + '-wal', database + '-shm'].reduce(
        (n, f) => n + (existsSync(f) ? statSync(f).size : 0),
        0,
      )
    case 'clear':
      await rpc(cmd)
      last = undefined
      saving = undefined
      return
    case 'exportPlan': {
      const preview = await rpc(cmd, data)
      saving = { file: preview.file, token: preview.token }
      return preview
    }
    case 'save':
    case 'saveLog': {
      const xlsx = cmd === 'save'
      if (xlsx && (!saving || data !== saving.token)) throw Error('Обновите предпросмотр.')
      const choice = await dialog.showSaveDialog(window, {
        title: 'Сохранить копию',
        defaultPath: xlsx ? saving!.file : 'Сверка — журнал.jsonl',
        filters: [{ name: xlsx ? 'Книга Excel' : 'Журнал', extensions: [xlsx ? 'xlsx' : 'jsonl'] }],
      })
      if (!choice.filePath) return
      if (existsSync(choice.filePath))
        throw Error('Файл уже существует. Выберите новое имя. Оригинал не изменён.')
      return rpc(cmd, xlsx ? { token: data, path: choice.filePath } : choice.filePath)
    }
    case 'pause':
    case 'stop':
      if (last) client.paused.add(last.id)
      break
    case 'resume':
      if (last) client.paused.delete(last.id)
      break
  }
  return rpc(cmd, data)
}
function create() {
  window = new BrowserWindow({
    width: 1390,
    height: 910,
    minWidth: 1000,
    minHeight: 690,
    show: false,
    backgroundColor: '#F5F7FB',
    icon: join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  window.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !(i.control || i.meta) || !['+', '=', '-', '0'].includes(i.key)) return
    e.preventDefault()
    const w = window.webContents
    w.setZoomFactor(
      i.key === '0' ? 1 : Math.max(0.7, Math.min(1.6, w.getZoomFactor() + (i.key === '-' ? -0.1 : 0.1))),
    )
  })
  window.once('ready-to-show', () => window.show())
  window.on('close', (e) => {
    if (last?.running) {
      e.preventDefault()
      if (!quit) {
        quit = true
        client.paused.add(last.id)
        void rpc('pause')
      }
    }
  })
  void window.loadFile(page)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    window?.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(
      process.platform === 'darwin'
        ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }])
        : null,
    )
    session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
    session.defaultSession.webRequest.onBeforeRequest((d, cb) =>
      cb({ cancel: !d.url.startsWith('file:') && !d.url.startsWith('data:') }),
    )
    client = new Dadata(new Quota(new DatabaseSync(join(folder, 'quota.sqlite'))))
    try {
      const p = schema.settings.parse(JSON.parse(readFileSync(settings, 'utf8')))
      days = p.days
      client.limit = client.quota.budget('', p.limit)
    } catch {}
    if (process.env.DADATA_API_KEY) client.setKey(process.env.DADATA_API_KEY)
    else if (existsSync(vault)) {
      try {
        if (!(await available())) throw Error()
        client.setKey((await safeStorage.decryptStringAsync(readFileSync(vault))).result)
      } catch {
        notice = 'Не удалось прочитать защищённый ключ. Введите его заново.'
      }
    }
    // До 1.1 дата соединения сохранялась только в ответах задания.
    if (client.key && !client.quota.last(client.key) && existsSync(database)) {
      const old = new DatabaseSync(database, { readOnly: true })
      try {
        const date = old
          .prepare(
            "SELECT max(json_extract(c.data,'$.date')) AS stamp FROM cache c JOIN jobs j ON c.id=j.id WHERE json_extract(j.meta,'$.account')=?",
          )
          .get(scope(client.key))?.stamp
        if (typeof date === 'string' && Number.isFinite(Date.parse(date)))
          client.quota.connected(scope(client.key), date)
      } catch {
      } finally {
        old.close()
      }
    }
    delete process.env.DADATA_API_KEY
    ipcMain.handle('desktop', async (event, cmd: Cmd, data) => {
      try {
        if (
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== pathToFileURL(page).href ||
          !Object.hasOwn(schema, cmd)
        )
          throw Error('Команда запрещена.')
        const p = schema[cmd].safeParse(data)
        if (!p.success) throw Error('Проверьте значения полей и диапазоны чисел.')
        return { value: await handle(cmd, p.data) }
      } catch (e: any) {
        return {
          error: /[а-яЁё]/i.test(e.message)
            ? e.message
            : 'Не удалось выполнить действие. Проверьте доступ и повторите попытку.',
        }
      }
    })
    create()
    spawn()
  })
}
