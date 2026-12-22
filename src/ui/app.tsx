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
  Search,
} from 'lucide-react'
import {
  Action,
  pauseFirst,
  ctx,
  useApp,
  Head,
  Note,
  Tip,
  CheckBox,
  Modal,
  History,
  fmt,
  date,
  rate,
  type Page,
} from './shared'
import {
  remaining,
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
  const searchReason = busy ? 'Дождитесь ответа DaData на текущий запрос.' : job?.running ? pauseFirst : ''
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
            aria-description={busy ? searchReason : undefined}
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
          <Action
            type="button"
            reason={searchReason}
            onClick={() => {
              close()
              open(undefined, 'inn')
            }}
          >
            <FileSpreadsheet />
            Список ИНН из Excel
          </Action>
          <Action className="primary" reason={searchReason}>
            {busy ? 'Ищем…' : conn.ready ? 'Найти название' : 'Подключить DaData'}
          </Action>
        </div>
      </form>
    </Modal>
  )
}
function NewTask({ close, lookup }: { close: () => void; lookup: () => void }) {
  const { open, preview, go, job } = useApp()
  return (
    <Modal title="Новая проверка" close={close}>
      <p>Что вы хотите сделать?</p>
      <div className="taskList">
        <Action
          className="choice"
          reason={job?.running ? pauseFirst : ''}
          onClick={() => {
            close()
            open()
          }}
        >
          <span className="tile blue">
            <Search />
          </span>
          <span>
            Проверка и поиск ИНН по названию компании
            <small>Найти недостающие ИНН и проверить реквизиты в Excel</small>
          </span>
          <ChevronRight />
        </Action>
        <Action className="choice" reason={job?.running ? pauseFirst : ''} onClick={lookup}>
          <span className="tile violet">
            <Building2 />
          </span>
          <span>
            Название по ИНН<small>Ввести один номер или выбрать список в Excel</small>
          </span>
          <ChevronRight />
        </Action>
        <Action
          className="choice"
          reason={job?.running ? pauseFirst : ''}
          onClick={() => {
            close()
            open(undefined, 'local')
          }}
        >
          <span className="tile green">
            <ChartPie />
          </span>
          <span>
            Отрасли по ОКВЭД<small>Определить отрасли по готовым кодам без DaData</small>
          </span>
          <ChevronRight />
        </Action>
      </div>
      {job?.running ? (
        <Note warn>Поставьте текущую проверку на паузу, чтобы начать новую.</Note>
      ) : (
        preview && (
          <button
            className="link"
            onClick={() => {
              close()
              go('Новая проверка')
            }}
          >
            Вернуться к файлу <span className="cut">{preview.file}</span>
          </button>
        )
      )}
    </Modal>
  )
}
function Home({ lookup }: { lookup: () => void }) {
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
        <section className="hero panel">
          <img src={art} alt="" />
          <div>
            <h2>
              Поиск и проверка ИНН
              <br />
              по названию компании
            </h2>
            <p>Перетащите сюда таблицу с названиями или выберите файл Excel.</p>
            <Action reason={job?.running ? pauseFirst : ''} className="primary" onClick={() => open()}>
              <ArrowUpFromLine />
              Выбрать файл Excel
            </Action>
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
              <small>Сегодня в «Сверке»</small>
              <strong>
                {fmt(conn.used)} <span>из {fmt(conn.limit)}</span>
              </strong>
            </div>
          </div>
          <p>
            Доступно ≈ <b>{fmt(remaining(conn))}</b>
            <br />
            <small>
              {conn.tariff ? 'Сверено с DaData · ' + date(conn.tariff.stamp) : 'По лимиту приложения'}
            </small>
          </p>
          <div className="borderTop">
            <button className="link" onClick={conn.ready ? () => go('Настройки') : connect}>
              {conn.ready ? <Settings2 /> : <PlugZap />}
              {conn.ready ? 'Лимиты и тариф' : 'Подключить DaData'}
              <ChevronRight />
            </button>
          </div>
        </section>
      </div>
      <div className="grid2 quickTools">
        <Action reason={job?.running ? pauseFirst : ''} className="choice" onClick={lookup}>
          <Building2 />
          <span>
            Название по ИНН<small>Один номер или список из Excel</small>
          </span>
          <ChevronRight />
        </Action>
        <Action
          reason={job?.running ? pauseFirst : ''}
          className="choice"
          onClick={() => open(undefined, 'local')}
        >
          <ChartPie />
          <span>
            Отрасли по ОКВЭД<small>Из готовых кодов в Excel, без DaData</small>
          </span>
          <ChevronRight />
        </Action>
      </div>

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
  const { conn, call, refresh, job } = useApp()
  const [key, set] = useState(''),
    [remember, keep] = useState(conn.stored),
    [ok, confirm] = useState(''),
    [error, fail] = useState(''),
    [loading, wait] = useState(false)
  const busyReason = loading ? 'Подождите, пока DaData проверит ключ.' : job?.running ? pauseFirst : ''
  const checkReason = busyReason || (!key.trim() && !conn.ready ? 'Введите API-ключ DaData.' : '')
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
          if (checkReason) return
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
          reason={
            !conn.available ? 'Защищённое хранилище недоступно. Ключ можно использовать до выхода.' : ''
          }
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
            <Action
              type="button"
              className="link red"
              reason={busyReason}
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
            </Action>
          )}
          <span className="grow" />
          {ok ? (
            <button type="button" className="primary" onClick={close}>
              Готово
            </button>
          ) : (
            <Action className="primary" inline reason={checkReason}>
              {loading && <LoaderCircle className="spin" />}Проверить подключение
            </Action>
          )}
        </div>
      </form>
    </Modal>
  )
}
function TariffDialog({ close }: { close: () => void }) {
  const { call, refresh } = useApp()
  const field = useRef<HTMLInputElement>(null)
  const [sending, send] = useState(false),
    [error, fail] = useState('')
  return (
    <Modal title="Сверить тариф DaData" close={close}>
      <p>
        Получим расход и остаток подсказок за сегодня. API-ключ и секретный ключ отправятся только на
        dadata.ru. Секретный ключ не сохраняется.
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!field.current || sending) return
          const value = field.current.value.trim()
          field.current.value = ''
          if (!value) return fail('Введите секретный ключ.')
          send(true)
          fail('')
          try {
            await call('tariff', value)
            refresh()
            close()
          } catch (e) {
            fail((e as Error).message)
          } finally {
            send(false)
          }
        }}
      >
        <label>
          Секретный ключ DaData
          <input
            type="password"
            ref={field}
            disabled={sending}
            aria-description={sending ? 'Дождитесь ответа DaData со статистикой.' : undefined}
            required
            maxLength={512}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        {error && <Note warn>{error}</Note>}
        <div className="between">
          <button className="link" type="button" onClick={() => call('profile')}>
            Личный кабинет DaData <ExternalLink />
          </button>
          <Action
            className="primary"
            type="submit"
            reason={sending ? 'Дождитесь ответа DaData со статистикой.' : ''}
          >
            {sending ? 'Запрашиваем…' : 'Получить статистику'}
          </Action>
        </div>
      </form>
    </Modal>
  )
}
function Settings() {
  const { conn, call, refresh, connect, toast, history, job } = useApp()
  const [checking, check] = useState(false)
  const tariff = conn.tariff
  const [limit, set] = useState(conn.limit),
    [days, retain] = useState(conn.days),
    [size, ask] = useState(-1)
  const settingsReason =
    !Number.isInteger(limit) || limit < 1 || limit > 100000000
      ? 'Укажите целый суточный лимит от 1 до 100 000 000.'
      : !Number.isInteger(days) || days < 1 || days > 365
        ? 'Укажите срок хранения от 1 до 365 целых дней.'
        : ''
  useEffect(() => set(conn.limit), [conn.limit, conn.ready])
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
        <div className="between tariffBox">
          <div>
            <h3>Тариф «Подсказки»</h3>
            {tariff ? (
              <>
                <p>
                  По данным DaData на {date(tariff.stamp)}
                  <br />
                  Использовано <b>{fmt(tariff.spent)}</b> из <b>{fmt(tariff.spent + tariff.balance)}</b> ·
                  остаток <b>{fmt(tariff.balance)}</b>
                </p>
                <p>
                  С учётом лимита и последующих запросов «Сверки» доступно ≈ {fmt(remaining(conn))}. Для учёта
                  других приложений повторите сверку.
                </p>
                {tariff.spent + tariff.balance > 0 &&
                  tariff.spent + tariff.balance <= 100000000 &&
                  limit !== tariff.spent + tariff.balance && (
                    <button className="link" onClick={() => set(tariff.spent + tariff.balance)}>
                      Подставить лимит тарифа
                    </button>
                  )}
              </>
            ) : (
              <p>Для платного тарифа укажите свой лимит или запросите статистику DaData.</p>
            )}
          </div>
          <Action reason={job?.running ? pauseFirst : ''} onClick={conn.ready ? () => check(true) : connect}>
            Сверить тариф
          </Action>
        </div>
        {checking && <TariffDialog close={() => check(false)} />}
        <div className="grid2">
          <label>
            Лимит «Сверки» на сутки{' '}
            <Tip>
              Лимит приложения для текущего ключа. Учитывает повторы и проверку связи. Сброс в полночь по
              Москве.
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
          <Action
            inline
            reason={settingsReason}
            className="primary"
            onClick={async () => {
              await call('settings', { limit, days })
              refresh()
              toast('Настройки сохранены')
            }}
          >
            Сохранить настройки
          </Action>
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
          <Action
            reason={job?.running ? pauseFirst : ''}
            className="danger"
            onClick={async () => ask(await call('stats'))}
          >
            <Trash2 />
            Удалить историю и кэш
          </Action>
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
      <small>
        Автор исходной программы «Сверка» — ArtemLapys. Условия использования приведены в LICENSE.md.
      </small>
      <section className="panel help">
        {[
          [
            'Выберите задачу',
            'Нажмите «Новая проверка» и выберите поиск ИНН по названию, обратный поиск или определение отраслей. Для одного ИНН файл не нужен.',
          ],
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
            'Сверьте тариф',
            'В настройках выберите «Сверить тариф». Секретный ключ нужен для одного запроса к dadata.ru. Сверка учитывает остаток до полуночи по Москве. Чтобы изменить лимит приложения, нажмите «Подставить лимит тарифа» и сохраните настройки.',
          ],
          [
            'Разберите результат',
            '«Уверен» означает подтверждённые реквизиты. «Предварительно» требует проверки отличий. При «Не уверен» выберите организацию вручную. При ручном подтверждении рядом с оценкой появится «Подтверждено пользователем», а в «100% по ИНН» — «Да».',
          ],
          [
            'Сохраните копию',
            'Проверьте число изменений. Подтверждённые ИНН переносятся в «Добавлено ИНН». Для обновления ОКВЭД и отраслей по изменённым ИНН подтвердите запросы перед выходом из результатов. При паузе доступен частичный отчёт. Для повторной выгрузки откройте задание из истории.',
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
    [task, chooseTask] = useState<'new' | 'inn'>(),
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
    const timer = window.setInterval(() => void call('status').then(update), 60000)
    const off = window.desktop.progress((s) => {
      assign(s)
      void call('status').then(update)
      if (!s.running) void call('history').then(historySet)
    })
    return () => {
      clearInterval(timer)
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
  const [leaving, leave] = useState<{ next: () => void }>()
  const [updating, updateCodes] = useState(false),
    [problem, reportProblem] = useState('')
  const canExit = useRef(false)
  const pending = page === 'Результаты' && !!job?.pendingInns
  function guard(next: () => void) {
    if (!pending) return next()
    reportProblem('')
    leave({ next })
  }
  useEffect(() => {
    if (!pending && !updating) return
    function before(e: BeforeUnloadEvent) {
      if (canExit.current) return
      e.preventDefault()
      e.returnValue = false
      if (!updating)
        guard(() => {
          canExit.current = true
          window.close()
        })
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [pending, updating])
  function go(p: Page) {
    if (p === page) return
    guard(() => navigate(p))
  }
  function proceed() {
    leave(undefined)
    leaving?.next()
  }
  async function recheck() {
    if (!job || !job.pendingInns || updating) return
    updateCodes(true)
    reportProblem('')
    try {
      const answer = await call('refreshActivities', { id: job.id, count: job.pendingInns })
      if (answer.remaining) {
        reportProblem(
          'Для части ИНН не найдена однозначная запись. Повторите запрос или продолжите без обновления оставшихся строк.',
        )
        return
      }
      toast('Данные обновлены. Строк — ' + answer.updated)
      proceed()
    } catch (e) {
      reportProblem((e as Error).message)
    } finally {
      updateCodes(false)
      refresh()
    }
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
    guard(() =>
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
        navigate('Новая проверка')
      }),
    )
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
      <Action
        key={name}
        className={name === page ? 'selected' : ''}
        title={name}
        aria-label={name}
        reason={
          name === 'Результаты' && !job
            ? 'Запустите новую проверку или откройте сохранённую в разделе «История».'
            : ''
        }
        onClick={() => (name === 'Новая проверка' ? chooseTask('new') : go(name))}
      >
        <Icon />
        <span>{name}</span>
        {name === 'Результаты' && job?.running && <i className="pulse" />}
      </Action>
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
                <Home lookup={() => chooseTask('inn')} />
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
                <Home lookup={() => chooseTask('inn')} />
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
        {task === 'new' && <NewTask close={() => chooseTask(undefined)} lookup={() => chooseTask('inn')} />}
        {task === 'inn' && <InnLookup close={() => chooseTask(undefined)} />}
        {leaving && job && (
          <Modal
            title={job.getIndustry ? 'Обновить ОКВЭД и отрасли?' : 'Обновить ОКВЭД?'}
            close={() => {
              if (!updating) leave(undefined)
            }}
          >
            <p>
              Вы изменили ИНН или выбрали компанию для строк без совпадения. Старые коды могут относиться к
              другой организации.
            </p>
            <Note>
              Строк к обновлению — {fmt(job.pendingRows || 0)}. Уникальных ИНН — {fmt(job.pendingInns || 0)}.
              В DaData отправим только эти ИНН, по одному запросу на номер. Повторные попытки учитываются в
              лимите.{job.getIndustry && ' Отрасли пересчитаем на компьютере.'}
            </Note>
            <p>
              Без обновления подтверждённые ИНН сохранятся. В этих строках не будет нового кода из DaData.
            </p>
            {problem && <Note warn>{problem}</Note>}
            {!conn.ready && <button onClick={() => connect(true)}>Подключить DaData</button>}
            <div className="actions wrapGap">
              <Action
                reason={updating ? 'Дождитесь завершения запросов.' : ''}
                onClick={() => leave(undefined)}
              >
                Назад
              </Action>
              <Action reason={updating ? 'Дождитесь завершения запросов.' : ''} onClick={proceed}>
                Без обновления
              </Action>
              <Action
                className="primary"
                reason={updating ? 'Выполняются запросы.' : !conn.ready ? 'Сначала подключите DaData.' : ''}
                onClick={recheck}
              >
                {updating ? 'Обновляем…' : 'Запросить в DaData'}
              </Action>
            </div>
          </Modal>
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
