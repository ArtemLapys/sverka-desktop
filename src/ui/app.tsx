import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  FilePlus2,
  BookOpen,
  History as HistoryIcon,
  Settings2,
  Sun,
  Moon,
  PlugZap,
  ChevronRight,
  ArrowRight,
  ArrowUpFromLine,
  CheckCircle2,
  ListChecks,
  FileStack,
  Building2,
  ChartPie,
  KeyRound,
  ExternalLink,
  Trash2,
  CircleHelp,
  LoaderCircle,
  X,
  CircleAlert,
  PanelLeft,
  FileSpreadsheet,
  LockKeyhole,
} from 'lucide-react'
import { ctx, useApp, Head, Note, Tip, CheckBox, Modal, History, fmt, date, rate, type Page } from './shared'
import {
  initial,
  classifier,
  statuses,
  type Config,
  type Connection,
  type Summary,
  type Preview,
} from '../model'
import type { Cmd } from '../commands'
import logo from '../../assets/logo.svg'
import art from './sheet.svg'
import { Wizard, Directories } from './wizard'
import { Results, Export } from './results'
import '@fontsource-variable/onest'
import './app.css'
const nav = [
  ['Обзор', LayoutDashboard],
  ['Новая проверка', FilePlus2],
  ['Результаты', ListChecks],
  ['История', HistoryIcon],
  ['Справочники', BookOpen],
  ['Настройки', Settings2],
  ['Справка', CircleHelp],
] as const

function InnLookup({ close }: { close: () => void }) {
  const { call, open, conn, connect, refresh, job } = useApp()
  const [value, set] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  const [answer, show] = useState<{
    partial: boolean
    items: { label: string; ogrn: string; place: string; status: string }[]
  }>()
  return (
    <Modal title="Название по ИНН" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || job?.running) return
          if (!conn.ready) {
            close()
            connect()
            return
          }
          const inn = value.replace(/\s/g, '')
          fail('')
          show(undefined)
          if (!/^(?:\d{10}|\d{12})$/.test(inn)) {
            fail('Введите 10 или 12 цифр ИНН.')
            return
          }
          wait(true)
          try {
            show(await call('findInn', inn))
          } catch (e: any) {
            fail(e.message)
          } finally {
            wait(false)
            refresh()
          }
        }}
      >
        <label>
          ИНН организации или ИП
          <input
            autoFocus
            autoComplete="off"
            disabled={busy}
            inputMode="numeric"
            placeholder="10 или 12 цифр"
            value={value}
            onChange={(e) => {
              set(e.target.value)
              show(undefined)
              fail('')
            }}
          />
        </label>
        <small>
          Кнопка «Найти название» отправит только ИНН в DaData. Разовый поиск не сохраняется в истории.
        </small>
        {job?.running && <Note warn>Поставьте текущую проверку на паузу.</Note>}
        {error && <Note warn>{error}</Note>}
        {answer && (answer.partial || answer.items.length > 1) && (
          <Note warn>Выдача неполная или есть несколько регистраций. Сверьте ОГРН и статус.</Note>
        )}
        {answer && !answer.items.length && <Note>По этому ИНН подходящих записей нет.</Note>}
        {answer && (
          <div className="lines">
            {answer.items.map((c, i) => (
              <div key={i}>
                <strong>{c.label}</strong>
                <p>
                  {[c.ogrn && 'ОГРН ' + c.ogrn, c.place, statuses[c.status] || c.status]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            ))}
          </div>
        )}
        <div className="between">
          <button
            type="button"
            disabled={busy || job?.running}
            onClick={() => {
              close()
              open(undefined, 'inn')
            }}
          >
            <FileSpreadsheet />
            Список ИНН из Excel
          </button>
          <button className="primary" disabled={busy || job?.running}>
            {busy ? 'Ищем…' : conn.ready ? 'Найти название' : 'Подключить DaData'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
function Home() {
  const [lookup, show] = useState(false)
  const { job, open, go, conn, connect, history } = useApp()
  const numbers = [
    {
      icon: FileStack,
      name: 'Проверок',
      value: history.length + Number(!!job && !job.persist),
      color: 'blue',
    },
    {
      icon: Building2,
      name: 'Обработано строк',
      value: history.reduce((a, j) => a + j.done, 0) + (job && !job.persist ? job.done : 0),
      color: 'violet',
    },
    {
      icon: CheckCircle2,
      name: 'Уверенных совпадений',
      value: history.reduce((a, j) => a + j.sure, 0) + (job && !job.persist ? job.sure : 0),
      color: 'green',
    },
  ]
  const pct = Math.min(100, (conn.used / conn.limit) * 100)
  return (
    <>
      <Head
        title="Проверка компаний"
        sub="Поиск ИНН, проверка реквизитов и определение отраслей через DaData"
      />
      {job && (job.running || job.stage !== 'Завершено') && (
        <button className="activeJob" onClick={() => go('Результаты')}>
          <ListChecks />
          {job.stage} · {job.file}
          <span className="grow" />
          {rate(job)}% <ArrowRight />
        </button>
      )}
      <div className="homegrid">
        <section className="hero panel" onDoubleClick={() => open()}>
          <img src={art} alt="" />
          <div>
            <h2>Новая проверка</h2>
            <p>
              Перетащите Excel-файл сюда
              <br />
              или выберите его на компьютере
            </p>
            <button className="primary" onClick={() => open()}>
              <ArrowUpFromLine />
              Выбрать файл
            </button>
            <small>
              <LockKeyhole />
              Файл остаётся на компьютере · XLSX
            </small>
          </div>
        </section>
        <section className="panel quota">
          <div className="between">
            <h2>Запросы DaData</h2>
            <Tip>
              Расход этого ключа на текущем компьютере. Другие приложения могут использовать ту же квоту.
              Сброс в 00:00 МСК.
            </Tip>
          </div>
          <div className="flex daily">
            <div
              className="ring"
              style={{ background: 'conic-gradient(var(--blue) ' + pct + '%, var(--track) 0)' }}
            >
              <div>
                <ChartPie />
              </div>
            </div>
            <div>
              <small>За сегодня</small>
              <strong>
                {fmt(conn.used)} <span>из {fmt(conn.limit)}</span>
              </strong>
            </div>
          </div>
          <p>
            Осталось примерно <b>{fmt(Math.max(0, conn.limit - conn.used))}</b>
          </p>
          <div className="borderTop">
            <button className="link" onClick={conn.ready ? () => go('Настройки') : connect}>
              {conn.ready ? <Settings2 /> : <PlugZap />}
              {conn.ready ? 'Настроить лимиты' : 'Подключить DaData'}
              <ChevronRight />
            </button>
          </div>
        </section>
      </div>
      <div className="grid2 quickTools">
        <button className="choice" onClick={() => show(true)}>
          <Building2 />
          <span>
            Название по ИНН<small>Один номер или список из Excel</small>
          </span>
          <ChevronRight />
        </button>
        <button className="choice" onClick={() => open(undefined, 'local')}>
          <ChartPie />
          <span>
            Отрасли по ОКВЭД<small>Из готовых кодов в Excel, без DaData</small>
          </span>
          <ChevronRight />
        </button>
      </div>
      {lookup && <InnLookup close={() => show(false)} />}
      <div className="between blockTitle">
        <h2>Статистика</h2>
        <span>
          За всё время{' '}
          <Tip>
            Учтены задания в локальной истории и текущая проверка. В статистику не входят удалённые задания.
          </Tip>
        </span>
      </div>
      <div className="stats">
        {numbers.map(({ name, value, color, icon: Icon }) => (
          <div key={name} className="panel metric">
            <span className={'tile ' + color}>
              <Icon />
            </span>
            <div>
              <small>{name}</small>
              <strong>{fmt(value)}</strong>
            </div>
          </div>
        ))}
      </div>
      <History brief />
    </>
  )
}
function Connect({ close }: { close: () => void }) {
  const { conn, call, refresh } = useApp()
  const [key, set] = useState(''),
    [remember, keep] = useState(conn.stored),
    [ok, confirm] = useState(''),
    [error, fail] = useState(''),
    [loading, wait] = useState(false)
  return (
    <Modal title="Подключение к DaData" close={close}>
      <small>
        {conn.lastSuccess
          ? 'Последнее успешное подключение · ' + date(conn.lastSuccess)
          : 'Успешных подключений пока нет'}
      </small>
      <p>
        Введите API-ключ из{' '}
        <button className="link inline" onClick={() => call('profile')}>
          личного кабинета DaData <ExternalLink />
        </button>
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          confirm('')
          fail('')
          try {
            const r = await call<Connection>('credentials', { key, remember })
            set('')
            confirm('DaData подключена · ' + date(r.checked))
          } catch (e: any) {
            fail(e.message)
          } finally {
            wait(false)
            refresh()
          }
        }}
        className="stack"
      >
        <label>
          API-ключ DaData
          <input
            type="password"
            autoComplete="off"
            placeholder={conn.ready ? '••••••••••••••••••' : 'Вставьте ключ'}
            value={key}
            onChange={(e) => {
              set(e.target.value)
              confirm('')
              fail('')
            }}
          />
        </label>
        <CheckBox
          label="Запомнить на этом устройстве"
          value={remember}
          disabled={!conn.available}
          onChange={keep}
          tip="Ключ будет зашифрован средствами операционной системы."
        />
        {!conn.available && <Note warn>Нет защищённого хранилища. Ключ доступен до выхода.</Note>}
        {conn.notice && <Note warn>{conn.notice}</Note>}
        <Note>Проверка отправит один служебный запрос без данных файла. Он учитывается в лимите.</Note>
        {(ok || (conn.checked && !key)) && (
          <div className="success">
            <CheckCircle2 />
            {ok || 'DaData подключена · ' + date(conn.checked)}
          </div>
        )}
        {error && <Note warn>{error}</Note>}
        <div className="actions">
          {(conn.ready || conn.stored) && (
            <button
              type="button"
              className="link red"
              disabled={loading}
              onClick={async () => {
                await call('forget')
                set('')
                confirm('')
                fail('')
                keep(false)
                refresh()
              }}
            >
              <Trash2 />
              Удалить ключ
            </button>
          )}
          <span className="grow" />
          {ok ? (
            <button type="button" className="primary" onClick={close}>
              Готово
            </button>
          ) : (
            <button className="primary" disabled={loading || (!key && !conn.ready)}>
              {loading && <LoaderCircle className="spin" />}Проверить подключение
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
function Settings() {
  const { conn, call, refresh, connect, toast, history } = useApp()
  const [limit, set] = useState(conn.limit),
    [days, retain] = useState(conn.days),
    [size, ask] = useState(-1)
  return (
    <>
      <Head title="Настройки" sub="Подключение, лимиты и хранение на этом компьютере" />
      <section className="panel stack">
        <div className="between">
          <h2>DaData</h2>
          <button onClick={connect}>
            <KeyRound />
            {conn.ready ? 'Управление ключом' : 'Подключить DaData'}
          </button>
        </div>
        <p>
          {conn.lastSuccess
            ? 'Последнее подключение ' + date(conn.lastSuccess)
            : 'Успешных подключений пока нет'}{' '}
          ·{' '}
          {conn.stored ? 'Ключ в хранилище ОС' : conn.ready ? 'Ключ доступен до выхода' : 'Ключ не добавлен'}
        </p>
        <div className="grid2">
          <label>
            Запросов в сутки{' '}
            <Tip>
              Для своего тарифа задайте общий предел. Счётчик включает повторы и проверку подключения. Сброс в
              полночь по Москве.
            </Tip>
            <input type="number" min="1" value={limit || ''} onChange={(e) => set(+e.target.value)} />
          </label>
          <label>
            Срок хранения, дней{' '}
            <Tip>От 1 до 365 дней с последнего сохранения. Очистка при следующем запуске.</Tip>
            <input
              type="number"
              min="1"
              max="365"
              value={days || ''}
              onChange={(e) => retain(+e.target.value)}
            />
          </label>
        </div>
        <div>
          <button
            className="primary"
            onClick={async () => {
              await call('settings', { limit, days })
              refresh()
              toast('Настройки сохранены')
            }}
          >
            Сохранить настройки
          </button>
        </div>
      </section>
      <section className="panel stack">
        <h2>Локальные данные</h2>
        <p className="wrap">{conn.folder}</p>
        <p>
          Удаление затронет историю, ответы DaData, ручные решения и диагностику. Ключ, счётчик расхода,
          исходные файлы и отчёты сохранятся.
        </p>
        <div>
          <button className="danger" onClick={async () => ask(await call('stats'))}>
            <Trash2 />
            Удалить историю и кэш
          </button>
        </div>
      </section>
      {size >= 0 && (
        <Modal title="Удалить все задания?" close={() => ask(-1)}>
          <Note warn>
            Будут удалены задания ({history.length}), кэш и текущие результаты объёмом около{' '}
            {Math.ceil(size / 1024)} КБ. Восстановить их будет нельзя.
          </Note>
          <div className="actions">
            <button onClick={() => ask(-1)}>Отмена</button>
            <button
              className="danger"
              onClick={async () => {
                await call('clear')
                ask(-1)
                refresh()
                toast('История и кэш удалены')
              }}
            >
              Удалить данные
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
function Help() {
  return (
    <>
      <Head title="Справка" sub="Как проверить книгу и разобрать спорные совпадения" />
      <section className="panel help">
        {[
          [
            'Подготовьте XLSX',
            'Откройте книгу, укажите лист и строку заголовков. Для поиска подойдёт название, ИНН или ОГРН. Уточните город для одноимённых организаций. Колонки с номерами и кодами лучше хранить в текстовом формате.',
          ],
          [
            'Выберите правила',
            'При наличии кода отрасль определяется на компьютере. Для проверки реквизитов в таких строках включите отдельную опцию. Можно начать с пробы на 30 строках.',
          ],
          [
            'Подключите DaData',
            'Используйте API-ключ из личного кабинета. Служебная проверка расходует один запрос. Рабочие данные отправляются только после старта или при явном поиске в карточке.',
          ],
          [
            'Разберите результат',
            '«Уверен» означает подтверждённые реквизиты. «Предварительно» требует проверки отличий. При «Не уверен» выберите организацию вручную. Отметка «100% по ИНН» относится только к исходному номеру и автоматической карточке.',
          ],
          [
            'Сохраните копию',
            'Проверьте число изменений. Одобренные вручную предложения переносятся по отдельной галочке. При паузе доступен частичный отчёт. Для повторной выгрузки откройте задание из истории.',
          ],
        ].map(([t, p], i) => (
          <div className="flex" key={t}>
            <span className="num">{i + 1}</span>
            <div>
              <h3>{t}</h3>
              <p>{p}</p>
            </div>
          </div>
        ))}
        <small>Сверка · {classifier} · Масштаб Ctrl / Cmd и +, −, 0</small>
      </section>
    </>
  )
}
function App() {
  const [page, navigate] = useState<Page>('Обзор'),
    [dark, theme] = useState(localStorage.theme === 'dark'),
    [collapsed, collapse] = useState(false)
  const [conn, update] = useState<Connection>({
    limit: 10000,
    used: 0,
    days: 30,
    ready: false,
    stored: false,
    checked: '',
    folder: '',
    available: false,
    notice: '',
    appVersion: '',
  })
  const [job, assign] = useState<Summary>(),
    [history, historySet] = useState<Summary[]>([]),
    [config, configure] = useState<Config>(initial),
    [preview, setPreview] = useState<Preview>()
  const [custom, setCustom] = useState(''),
    [dialog, connect] = useState(false),
    [drag, dragging] = useState(false),
    [busy, wait] = useState(''),
    [message, banner] = useState('')
  const [confirm, ask] = useState<{ name: string; run: () => void }>()
  const count = useRef(0),
    main = useRef<HTMLElement>(null)
  const toast = (s: string) => banner(s)
  async function call<T = any>(cmd: Cmd, data?: unknown, busy = ''): Promise<T> {
    if (busy) wait(busy)
    try {
      const r = await (cmd === 'drop' ? window.desktop.drop(data as File) : window.desktop.call(cmd, data))
      if (r.error) throw Error(r.error)
      if (cmd === 'remove') {
        historySet((list) => list.filter((s) => s.id !== (data as any).id))
      }
      if (cmd === 'clear' || (cmd === 'remove' && job?.id === (data as any).id)) {
        configure(initial)
        assign(undefined)
        setPreview(undefined)
        setCustom('')
      }
      return r.value
    } finally {
      if (busy) wait('')
    }
  }
  const refresh = () => {
    void call('status').then(update)
    void call('history').then(historySet)
  }
  useEffect(() => {
    const errors = (e: PromiseRejectionEvent) => {
      e.preventDefault()
      toast('!' + (e.reason?.message || 'Действие не выполнено'))
      void call('status').then(update)
    }
    window.addEventListener('unhandledrejection', errors)
    refresh()
    const off = window.desktop.progress((s) => {
      assign(s)
      void call('status').then(update)
      if (!s.running) void call('history').then(historySet)
    })
    return () => {
      off()
      window.removeEventListener('unhandledrejection', errors)
    }
  }, [])
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => banner(''), 6500)
      return () => clearTimeout(t)
    }
  }, [message])
  useEffect(() => {
    localStorage.theme = dark ? 'dark' : 'light'
    document.body.classList.toggle('dark', dark)
  }, [dark])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [page])
  function go(p: Page) {
    navigate(p)
  }
  function safe(name: string, run: () => void) {
    if (job?.running) {
      toast('!Поставьте текущую проверку на паузу.')
      return
    }
    if (job && !job.persist) ask({ name, run })
    else run()
  }
  function open(f?: File, mode?: 'local' | 'inn') {
    safe('Открыть другой файл', async () => {
      const p = await call<Preview>(f ? 'drop' : 'open', f, 'Читаем книгу Excel')
      if (!p) return
      configure({
        ...initial,
        local: mode === 'local',
        onlyInn: mode === 'inn',
        getCode: !mode,
        getIndustry: mode !== 'inn',
        sheet: p.sheet,
        map: p.map,
        header: p.header,
      })
      setPreview(p)
      go('Новая проверка')
    })
  }
  function restore(s: Summary) {
    if (s.id === job?.id) {
      go('Результаты')
      return
    }
    safe('Перейти к другому заданию', async () => {
      const r = await call<Summary>('restore', s.id, 'Восстанавливаем задание')
      setCustom(r.industry === 'ОКВЭД-2' ? '' : r.industry)
      go('Результаты')
    })
  }
  const menu = (which: (typeof nav)[number]) => {
    const [name, Icon] = which
    return (
      <button
        key={name}
        className={name === page ? 'selected' : ''}
        title={name}
        disabled={name === 'Результаты' && !job}
        onClick={() => (name === 'Новая проверка' && !preview ? open() : go(name))}
      >
        <Icon />
        <span>{name}</span>
        {name === 'Результаты' && job?.running && <i className="pulse" />}
      </button>
    )
  }
  const error = message.startsWith('!')
  return (
    <ctx.Provider
      value={{
        page,
        go,
        job,
        history,
        call,
        custom,
        setCustom,
        preview,
        setPreview,
        config,
        configure,
        conn,
        toast,
        refresh,
        restore,
        connect: () => connect(true),
        open,
      }}
    >
      <div
        className={'shell ' + (collapsed ? 'compact' : '')}
        onDragOver={(e) => e.preventDefault()}
        onDragEnter={(e) => {
          e.preventDefault()
          if (e.dataTransfer.types.includes('Files')) {
            count.current++
            dragging(true)
          }
        }}
        onDragLeave={() => {
          if (--count.current <= 0) dragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          count.current = 0
          dragging(false)
          if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0])
        }}
      >
        <aside>
          <div className="brand">
            <img src={logo} />
            <strong>Сверка</strong>
          </div>
          <nav>{nav.slice(0, 5).map(menu)}</nav>
          <div className="grow" />
          <nav>{nav.slice(5).map(menu)}</nav>
          <small className="version">Версия {conn.appVersion}</small>
        </aside>
        <div className="body">
          <header>
            <button title="Боковое меню" className="icon" onClick={() => collapse(!collapsed)}>
              <PanelLeft />
            </button>
            <span className="divider" />
            <b>{page}</b>
            <span className="grow" />
            {job && (
              <button className="plain summary" onClick={() => go('Результаты')}>
                {fmt(job.done)} из {fmt(job.total)} строк · {fmt(job.used)} запр. · {fmt(job.hits)} из кэша
              </button>
            )}
            <button className="plain connection" onClick={() => connect(true)}>
              <i className={'dot ' + (conn.checked ? 'on' : '')} />
              <span>
                {conn.checked ? 'DaData подключена' : conn.ready ? 'DaData' : 'DaData не подключена'}
                {conn.ready && (
                  <small style={{ display: 'block' }}>
                    {conn.lastSuccess
                      ? 'Последняя связь · ' + date(conn.lastSuccess)
                      : 'Нет успешных подключений'}
                  </small>
                )}
              </span>
              <ChevronRight />
            </button>
            <span className="divider" />
            <button
              className="icon"
              aria-label="Сменить тему"
              title="Сменить тему"
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </header>
          <main ref={main}>
            <div
              className={'content ' + (['Результаты', 'Новая проверка'].includes(page) ? 'fluid' : '')}
              key={page}
            >
              {page === 'Обзор' ? (
                <Home />
              ) : page === 'Новая проверка' && preview ? (
                <Wizard key={preview.file} />
              ) : page === 'Результаты' && job ? (
                <Results key={job.id} />
              ) : page === 'История' ? (
                <>
                  <Head
                    title="История"
                    sub="Откройте задание, чтобы продолжить проверку или повторить экспорт"
                  />
                  <History />
                </>
              ) : page === 'Настройки' ? (
                <Settings />
              ) : page === 'Справка' ? (
                <Help />
              ) : page === 'Справочники' ? (
                <Directories />
              ) : page === 'Экспорт' && job ? (
                <Export />
              ) : (
                <Home />
              )}
            </div>
          </main>
        </div>
        {drag && (
          <div className="overlay">
            <FileSpreadsheet />
            Отпустите файл, чтобы открыть XLSX
          </div>
        )}
        {dialog && <Connect close={() => connect(false)} />}
        {busy && (
          <div className="overlay">
            <LoaderCircle className="spin" />
            {busy}…
          </div>
        )}
        {message && (
          <div className={'toast ' + (error ? 'error' : '')} role="alert">
            {error ? <CircleAlert /> : <CheckCircle2 />}
            {message.replace(/^!/, '')}
            <button aria-label="Скрыть" onClick={() => banner('')}>
              <X />
            </button>
          </div>
        )}
        {confirm && (
          <Modal title={confirm.name + '?'} close={() => ask(undefined)}>
            <Note warn>
              Текущее задание существует только в этом сеансе. При замене его результаты будут потеряны.
              Сохраните копию перед переходом.
            </Note>
            <div className="actions">
              <button onClick={() => ask(undefined)}>Отмена</button>
              <button
                className="primary"
                onClick={() => {
                  ask(undefined)
                  confirm.run()
                }}
              >
                Продолжить
              </button>
            </div>
          </Modal>
        )}
      </div>
    </ctx.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
