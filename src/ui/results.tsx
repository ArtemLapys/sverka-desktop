import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Check,
  Clock3,
  Database,
  Download,
  FileText,
  Filter,
  Pause,
  Play,
  Search,
  Square,
  Undo2,
  X,
  RefreshCw,
} from 'lucide-react'
import {
  Action,
  Reason,
  pauseFirst,
  useApp,
  Head,
  Note,
  CheckBox,
  FileName,
  fmt,
  date,
  rate,
  Tip,
  Modal,
} from './shared'
import {
  remaining,
  filters,
  chosen,
  confirmed,
  confidenceOf,
  acceptedByUser,
  manual,
  orgStatus,
  sure,
  maybe,
  unsure,
  defaults,
  type Display,
  type Detail,
  type Output,
  type ExportPreview,
} from '../model'
function Badge({ text }: { text: string }) {
  return (
    <span
      className={
        'pill ' +
        (text === confirmed ? 'confirmedGrade ' : '') +
        (text === sure || text === confirmed
          ? 'green'
          : text === maybe
            ? 'amber'
            : text === unsure
              ? 'pink'
              : '')
      }
    >
      {text || 'Без оценки'}
    </span>
  )
}
function Name({ name, original }: { name: string; original: string }) {
  const tokens = (s: string) =>
    s
      .toUpperCase()
      .replace(/Ё/g, 'Е')
      .split(/[^\p{L}\d+&]+/u)
  const words = tokens(original)
  return (
    <b>
      {name.split(/([\p{L}\d+&]+)/u).map((w, i) =>
        !original || i % 2 === 0 ? (
          w
        ) : (
          <mark key={i} className={words.includes(tokens(w)[0]) ? 'green' : 'amber'}>
            {w}
          </mark>
        ),
      )}
    </b>
  )
}
function Review({ n, close }: { n: number; close: () => void }) {
  const { call, toast, conn, connect, job } = useApp()
  const [data, set] = useState<Detail>(),
    [pick, choose] = useState(-1),
    [group, spread] = useState(false),
    [search, show] = useState(false),
    [q, query] = useState(''),
    [msg, info] = useState('')
  const [code, select] = useState(''),
    [hint, text] = useState(''),
    [suggest, options] = useState<string[][]>([]),
    [industry, title] = useState(''),
    [comment, note] = useState(''),
    [loading, wait] = useState(false),
    [err, error] = useState('')
  function load(d: Detail) {
    set(d)
    const r = d.row,
      c = chosen(r)
    choose(d.options.findIndex((o) => o.inn === c?.inn && o.ogrn === c.ogrn && o.kpp === c.kpp))
    select(r.action?.code || '')
    title(r.action?.industry || '')
    note(r.action?.comment || '')
  }
  useEffect(() => {
    void call('detail', n).then(load)
  }, [n])
  useEffect(() => {
    let stale = false
    if (!hint) {
      options([])
      return
    }
    void call('hints', hint).then((r) => {
      if (!stale) options(r)
    })
    return () => {
      stale = true
    }
  }, [hint])
  useEffect(() => {
    if (!search || q.trim().length < 3) {
      info('')
      return
    }
    let stale = false
    info('Поиск…')
    const t = setTimeout(async () => {
      try {
        const r = await call('search', { n, q: q.trim() })
        if (!r || stale) return
        const d: Detail = await call('detail', n)
        if (stale) return
        set(d)
        choose(-1)
        info(
          'Найдено — ' +
            r.options.length +
            (r.partial ? ' · выдача может быть неполной' : '') +
            '. Ниже также сохранены исходные кандидаты.',
        )
      } catch (e: any) {
        if (!stale) info(e.message)
      }
    }, 550)
    return () => {
      stale = true
      clearTimeout(t)
      void call('cancelSearch')
    }
  }, [q, search])
  const r = data?.row
  async function act(kind: string) {
    wait(true)
    error('')
    try {
      const changed = await call('decide', { n, kind, index: pick, group, code, industry, comment })
      load(changed)
      toast(kind === 'undo' ? 'Восстановлено автоматическое решение' : 'Решение сохранено')
      close()
    } catch (e: any) {
      error(e.message)
    } finally {
      wait(false)
    }
  }
  const editReason = job?.running
    ? pauseFirst
    : job?.risk.includes('недоступна')
      ? 'Исходная книга недоступна или изменилась. Откройте актуальную книгу для новой проверки.'
      : !r || !['Готово', 'Ошибка'].includes(r.state)
        ? 'Выбор доступен только для обработанных строк.'
        : ''
  const editable = !editReason
  const saving = loading ? 'Дождитесь сохранения текущего решения.' : ''
  const confirmReason =
    saving ||
    (pick < 0
      ? data?.options.length
        ? 'Выберите компанию в списке кандидатов.'
        : 'Нажмите «Уточнить поиск» и выберите компанию.'
      : '')
  const changeReason =
    saving ||
    (hint
      ? 'Выберите код из подсказок или очистите поле поиска.'
      : !code && !industry && !r?.action
        ? job?.getIndustry === false
          ? 'Выберите код ОКВЭД из подсказок.'
          : 'Выберите ОКВЭД из подсказок или укажите отрасль.'
        : '')
  return (
    <Modal title={'Строка ' + n + (r?.values.id ? ' · ID ' + r.values.id : '')} close={close} wide>
      {r && data && (
        <>
          <div className="source">
            <div className="between">
              <b>Исходные данные</b>
              <Badge text={confidenceOf(r) || r.state} />
            </div>
            <p>
              {[
                r.values.name,
                r.values.inn,
                r.values.ogrn,
                r.values.kpp,
                r.values.city,
                r.values.code,
                r.values.industry,
              ]
                .filter(Boolean)
                .join(' · ') || 'Нет значений'}
            </p>
            <small>
              Автоматическая проверка · {r.result.method} {r.result.certain ? '· 100% по ИНН' : ''}{' '}
              {r.result.selected?.inn} {r.result.selected?.label}
            </small>
            <p>
              {r.result.reason} {r.result.partial ? 'Выдача может быть неполной.' : ''}
            </p>
            {r.result.owner && r.result.conflict && (
              <Note warn>
                Владелец номера — {r.result.owner.label} · {r.result.owner.inn}
              </Note>
            )}
            {r.activity && (
              <p>
                {[
                  r.activity.code,
                  r.activity.codeState,
                  r.activity.title,
                  r.activity.status,
                  r.activity.rule,
                  r.activity.warning,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {manual(r) && (
              <b>
                {manual(r)} · {chosen(r)?.label} {acceptedByUser(r) && chosen(r)?.inn}
              </b>
            )}
          </div>
          {editable && (
            <div className="between">
              <h3>Сравнение кандидатов ({data.options.length})</h3>
              <button onClick={() => show(!search)}>
                <Search />
                {search ? 'Закрыть поиск' : 'Уточнить поиск'}
              </button>
            </div>
          )}
          {search && (
            <div className="stack">
              <Note>
                Ввод от трёх символов отправляется в DaData после короткой паузы. Запросы учитываются в
                лимите.
              </Note>
              <label>
                Поиск в DaData
                <input
                  autoFocus
                  placeholder="Название, полный ИНН или ОГРН"
                  value={q}
                  onChange={(e) => query(e.target.value)}
                />
              </label>
              {msg && <small>{msg}</small>}
            </div>
          )}
          {!!data.options.length && <Reason text={editReason} />}
          <div className="candidates">
            {data.options.map((o, i) => (
              <Action
                reason={editReason || saving}
                className={'candidate ' + (pick === i ? 'picked' : '')}
                key={i}
                onClick={() => choose(i)}
              >
                <div className="between">
                  <span className="cut">
                    {o.type === 'LEGAL' ? 'Юрлицо' : 'ИП'}
                    {o.branch === 'BRANCH' ? ' · Филиал' : ''} · {orgStatus(o)}
                  </span>
                  {pick === i && <Check />}
                </div>
                <Name name={o.label} original={r.title} />
                {o.full && o.full !== o.label && <span>{o.full}</span>}
                <strong>ИНН {o.inn}</strong>
                <span>
                  {o.ogrn ? 'ОГРН ' + o.ogrn : ''} {o.kpp ? ' · КПП ' + o.kpp : ''}
                </span>
                <span>{o.address || o.place || 'Город неизвестен'}</span>
                <span>
                  {o.activity.code
                    ? 'ОКВЭД ' + o.activity.code + ' · ' + (o.activity.title || o.activity.status)
                    : o.activity.codeState}
                </span>
                <small>{o.why}</small>
                <small>DaData · {date(o.date)}</small>
              </Action>
            ))}
          </div>
          {!!r.trace.length && (
            <details>
              <summary>Ход проверки</summary>
              <div className="lines">
                {r.trace.map((s, i) => (
                  <div key={i}>{s}</div>
                ))}
              </div>
            </details>
          )}
          {editable && (
            <>
              {(job?.getCode !== false || job?.getIndustry !== false) && (
                <details open={!!r.activity?.choices || !data.options.length}>
                  <summary>Уточнить ОКВЭД или выбрать отрасль</summary>
                  <div className="grid2">
                    <label>
                      ОКВЭД{' '}
                      <Tip>
                        Начните ввод кода или наименования и выберите подсказку. Ввод не отправляется в сеть.
                      </Tip>
                      <input
                        value={hint}
                        placeholder={code || r.activity?.code || 'Начните ввод'}
                        onChange={(e) => text(e.target.value)}
                      />
                    </label>
                    <label>
                      Отрасль
                      <input
                        disabled={job?.getIndustry === false}
                        aria-description={
                          job?.getIndustry === false
                            ? 'Определение отраслей отключено для этой проверки.'
                            : undefined
                        }
                        list="choices"
                        value={industry}
                        placeholder={r.activity?.title || 'Введите вручную'}
                        onChange={(e) => title(e.target.value)}
                      />
                      {job?.getIndustry === false && (
                        <small>Определение отраслей отключено для этой проверки.</small>
                      )}
                      <datalist id="choices">
                        {r.activity?.choices?.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </datalist>
                    </label>
                  </div>
                  {suggest.length > 0 && (
                    <div className="lines">
                      {suggest.map(([k, v]) => (
                        <button
                          className="link"
                          key={k}
                          onClick={() => {
                            select(k)
                            text('')
                          }}
                        >
                          {k} — {v}
                        </button>
                      ))}
                    </div>
                  )}
                  {code && (
                    <button className="link" onClick={() => select('')}>
                      Выбран код {code} <X />
                    </button>
                  )}
                  {r.activity?.choices?.map((c) => (
                    <button className="link" onClick={() => title(c)} key={c}>
                      {c}
                    </button>
                  ))}
                  <div>
                    <Action inline reason={changeReason} onClick={() => act('edit')}>
                      Сохранить изменения
                    </Action>
                  </div>
                </details>
              )}
              <label>
                Комментарий
                <input
                  maxLength={512}
                  value={comment}
                  onChange={(e) => note(e.target.value)}
                  placeholder="Необязательно"
                />
              </label>
              {!!data.duplicates.length && pick >= 0 && (
                <>
                  <CheckBox
                    label={'Подтвердить также для дублей (' + data.duplicates.length + ')'}
                    value={group}
                    onChange={spread}
                  />
                  {group && <div className="lines">Строки {data.duplicates.join(', ')}</div>}
                </>
              )}
              {!conn.ready && search && <button onClick={connect}>Подключить DaData</button>}
              {pick >= 0 && (
                <small>
                  Выбранный ИНН попадёт в «Добавлено ИНН» с отметкой «100% по ИНН». Подтверждение не расходует
                  запросы.
                </small>
              )}
              {err && <Note warn>{err}</Note>}
              <div className="actions sticky">
                {r.action && (
                  <Action reason={saving} onClick={() => act('undo')}>
                    <Undo2 />
                    Отменить решение
                  </Action>
                )}
                {!confirmReason && <span className="grow" />}
                <Action reason={saving} onClick={() => act('skip')}>
                  Пропустить
                </Action>
                <Action className="primary" inline reason={confirmReason} onClick={() => act('accept')}>
                  <Check />
                  {loading ? 'Сверяем…' : 'Подтвердить'}
                </Action>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  )
}
const allHeaders: Partial<Record<keyof Display, string>> = {
  n: '№',
  name: 'Исходное название',
  inn: 'Номер',
  proposal: 'Предложение',
  newInn: 'Добавлено ИНН',
  confidence: 'Уверенность',
  code: 'ОКВЭД',
  industry: 'Отрасль',
  reason: 'Основание',
  status: 'Статус',
  id: 'ID',
  city: 'Город',
  source: 'Источник',
  state: 'Обработка',
  manual: 'Решение',
}
export function Results() {
  const { job, call, go, conn, connect, open } = useApp(),
    s = job!
  const headers = Object.fromEntries(
    Object.entries(allHeaders).filter(
      ([k]) =>
        !(k === 'code' && s.getCode === false && s.getIndustry === false) &&
        !(k === 'industry' && s.getIndustry === false),
    ),
  )
  const [filter, pick] = useState(filters[0]),
    [query, search] = useState(''),
    [sort, by] = useState('n'),
    [desc, direction] = useState(false),
    [offset, move] = useState(0),
    [detail, show] = useState(0),
    [budget, limit] = useState(s.budget)
  const [view, set] = useState<{ total: number; rows: Display[]; at: number }>({ total: 0, rows: [], at: 0 })
  const table = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (table.current) table.current.scrollTop = 0
    move(0)
  }, [filter, query, sort, desc])
  useEffect(() => {
    let stale = false
    const t = setTimeout(
      () => {
        void call('page', { query, filter, sort, desc, offset }).then((p) => {
          if (!stale) set({ ...p, at: offset })
        })
      },
      query ? 150 : 0,
    )
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query, sort, desc, filter, offset, s])
  const pending = s.total - s.done - s.skipped - s.errors
  return (
    <>
      <Head title="Результаты проверки">
        <Action
          reason={
            s.getIndustry === false
              ? 'Для этой проверки отрасли отключены. Запустите новую с опцией «Определить отрасли по ОКВЭД».'
              : s.running
                ? pauseFirst
                : ''
          }
          onClick={() => go('Справочники')}
        >
          <BookOpen />
          Отрасли
        </Action>
        <Action
          className="primary"
          reason={
            s.running
              ? 'Дождитесь окончания проверки или нажмите «Пауза», чтобы сохранить частичный результат.'
              : ''
          }
          onClick={() => go('Экспорт')}
        >
          <Download />
          {pending ? 'Сохранить частичный результат' : 'Экспорт в Excel'}
        </Action>
      </Head>
      <section className="panel stack processing">
        <FileName
          name={s.file}
          sub={
            s.sheet +
            ' · ' +
            (s.getIndustry === false ? (s.getCode ? 'Без отраслей' : 'Только реквизиты') : s.industry) +
            (s.trial ? ' · Проба' : '')
          }
        >
          <span className={'pill ' + (pending ? 'blue' : 'green')}>{s.stage}</span>
          {s.running ? (
            <>
              <button onClick={() => call('pause')}>
                <Pause />
                Пауза
              </button>
              <button onClick={() => call('stop')}>
                <Square />
                Остановить и сохранить
              </button>
            </>
          ) : pending ? (
            <>
              <button onClick={() => call('cache')}>
                <Database />
                Заполнить из кэша
              </button>
              <button className="primary" onClick={() => (conn.ready ? call('resume', budget) : connect())}>
                <Play />
                Продолжить
              </button>
            </>
          ) : (
            <button onClick={() => open()}>
              <RefreshCw />
              Проверить заново в DaData
            </button>
          )}
        </FileName>
        <div className="progress">
          <div style={{ width: rate(s) + '%' }} />
        </div>
        <div className="flex progressText">
          <b>
            {rate(s)}% · {fmt(s.done)} из {fmt(s.total)} проверено
          </b>
          <span>
            Пропущено {fmt(s.skipped)} · Ошибок {s.errors}
          </span>
          <span className="grow" />
          <Clock3 />
          {s.running
            ? s.eta
              ? '≈ ' + Math.ceil(s.eta / 60) + ' мин'
              : 'Оценка времени…'
            : 'Из кэша ' + fmt(s.hits)}
          <span>
            Запросы {fmt(s.used)} / {fmt(budget)} · осталось ≈ {fmt(remaining(conn))}
          </span>
        </div>
        {!s.running && pending > 0 && (
          <div className="flex">
            <label className="budget">
              Предел запуска{' '}
              <input type="number" min={1} value={budget || ''} onChange={(e) => limit(+e.target.value)} />
            </label>
            <small>При продолжении отправятся только незавершённые запросы.</small>
          </div>
        )}
        {s.message && <Note warn>{s.message}</Note>}
      </section>
      <div className="segments">
        {[
          [filters[0], s.total, ''],
          [sure, s.sure, 'green'],
          [maybe, s.maybe, 'amber'],
          [unsure, s.unsure, 'pink'],
          ['100% по ИНН', s.certain, 'blue'],
        ].map(([label, count, color]) => (
          <button
            key={label}
            onClick={() => pick(String(label))}
            className={filter === label ? 'selected' : ''}
          >
            {label}
            <b className={String(color)}>{fmt(Number(count))}</b>
          </button>
        ))}
        <Tip>
          «100% по ИНН» означает точное совпадение при проверке или ваш ручной выбор. В последнем случае в
          оценке указано «Подтверждено пользователем».
        </Tip>
      </div>
      <section className="panel list">
        <div className="tools flex">
          <label className="search grow">
            <Search />
            <input
              placeholder="Поиск по названию, ИНН, ID…"
              value={query}
              maxLength={512}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <span>{fmt(view.total)} строк</span>
          <Filter />
          <select aria-label="Фильтр" value={filter} onChange={(e) => pick(e.target.value)}>
            {filters.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
        <div
          className="tableBox resultTable"
          ref={table}
          onScroll={(e) => move(Math.max(0, Math.floor(e.currentTarget.scrollTop / 50 / 30) * 30 - 30))}
        >
          <table>
            <thead>
              <tr>
                {Object.entries(headers).map(([k, v]) => (
                  <th key={k}>
                    <button
                      onClick={() => {
                        direction(k === sort ? !desc : false)
                        by(k)
                      }}
                    >
                      {v}
                      {k === sort ? desc ? ' ↓' : ' ↑' : <ArrowUpDown />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.at > 0 && <tr style={{ height: view.at * 50 }} />}
              {view.rows.map((r) => (
                <tr
                  key={r.n}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') show(r.n)
                  }}
                  onClick={() => show(r.n)}
                >
                  {Object.keys(headers).map((k) => (
                    <td key={k} title={String(r[k as keyof Display] || '')}>
                      {k === 'confidence' ? (
                        <Badge text={r.confidence} />
                      ) : k === 'name' ? (
                        <b>{r.name || '—'}</b>
                      ) : (
                        r[k as keyof Display] || '—'
                      )}
                      {k === (r.confidence === confirmed ? 'newInn' : 'inn') && r.certain && (
                        <small className="certain">100% по ИНН</small>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              {view.total > view.at + 100 && <tr style={{ height: (view.total - view.at - 100) * 50 }} />}
            </tbody>
          </table>
          {!view.total && <div className="empty">Строк по этим условиям нет</div>}
        </div>
        <div className="tableFoot">Нажмите на строку для сравнения кандидатов и ручного решения.</div>
      </section>
      {detail > 0 && <Review n={detail} close={() => show(0)} />}
    </>
  )
}
export function Export() {
  const { job, call, toast, go } = useApp(),
    s = job!
  const [out, set] = useState<Output>({ ...defaults, separate: !!s.risk, policy: s.risk ? 'view' : 'sure' }),
    [preview, display] = useState<ExportPreview>(),
    [file, saved] = useState(''),
    [previewError, fail] = useState(''),
    [revision, retry] = useState(0)
  const forced = s.risk.includes('недоступна') || s.risk.includes('защищён') ? s.risk : ''
  const transferReason = out.separate
    ? forced ||
      'В отдельном отчёте нет исходных листов. Снимите отметку «Отдельный отчёт без исходных листов».'
    : ''
  useEffect(() => {
    let stale = false
    display(undefined)
    fail('')
    const t = setTimeout(() => {
      void call('exportPlan', out)
        .then((v) => {
          if (!stale) display(v)
        })
        .catch((e) => {
          if (!stale) fail('Не удалось подготовить копию. ' + e.message)
        })
    }, 80)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [out, revision])
  async function save() {
    const dest = await call('save', preview!.token, 'Проверяем и сохраняем книгу')
    if (dest) {
      saved(dest)
      toast('Копия сохранена и проверена')
    }
  }
  return (
    <>
      <Head title="Экспорт в Excel" sub={s.file}>
        <button onClick={() => go('Результаты')}>
          <ArrowLeft />К результатам
        </button>
      </Head>
      <section className="panel stack">
        <h2>Параметры отчёта</h2>
        <Note>
          Подтверждённые ИНН попадают в «Добавлено ИНН» в копии книги. Если там уже есть номер, заменим его.
          Режим «Только просмотр» не меняет исходные столбцы.
        </Note>
        {s.risk && <Note warn>{s.risk}</Note>}
        <div className="grid2">
          <label>
            Переносить в книгу{' '}
            <Tip>
              {transferReason ||
                'Правило также действует на полученные коды и отрасли. Отрасль по исходному коду не требует оценки.'}
            </Tip>
            <select
              value={out.policy}
              disabled={out.separate}
              aria-description={transferReason || undefined}
              onChange={(e) => set({ ...out, policy: e.target.value as Output['policy'] })}
            >
              <option value="sure">Только уверенные</option>
              <option value="both">Уверенные и предварительные</option>
              <option value="view">Только просмотр</option>
            </select>
          </label>
          <label>
            Подробность отчёта{' '}
            <Tip>Стандартный добавляет карточки и кандидатов, подробный — лист с этапами проверки.</Tip>
            <select
              value={out.report}
              onChange={(e) => set({ ...out, report: e.target.value as Output['report'] })}
            >
              <option value="short">Краткий</option>
              <option value="standard">Стандартный</option>
              <option value="full">Подробный</option>
            </select>
          </label>
        </div>
        <CheckBox
          label="Перенести ручные правки ОКВЭД и отраслей"
          value={out.manual && out.policy !== 'view' && !out.separate}
          reason={
            transferReason ||
            (out.policy === 'view'
              ? 'В поле «Переносить в книгу» выберите вариант вместо «Только просмотр».'
              : '')
          }
          onChange={(manual) => set({ ...out, manual })}
        />
        {out.report === 'full' && (
          <CheckBox
            label="Включить баллы сходства"
            tip="Это мера сходства строк, а не вероятность совпадения."
            value={out.scores}
            onChange={(scores) => set({ ...out, scores })}
          />
        )}
        <CheckBox
          label="Отдельный отчёт без исходных листов"
          tip="Новая книга только с выбранными исходными значениями и предложениями. Подходит для сложных книг."
          reason={forced}
          value={out.separate}
          onChange={(separate) => set({ ...out, separate, policy: separate ? 'view' : 'sure' })}
        />
      </section>
      <section className="panel stack">
        <h2>Предпросмотр записи</h2>
        {preview ? (
          <>
            <div className="counts">
              {[
                [preview.offers, 'Предложений'],
                [preview.total, 'Ячеек к записи'],
                [preview.occupied, 'Уже заполнено'],
                [preview.sheets.length, 'Листов'],
              ].map(([n, k]) => (
                <div key={k}>
                  <strong>{n}</strong>
                  <small>{k}</small>
                </div>
              ))}
            </div>
            <div>
              {Object.entries(preview.writes).map(([k, v]) => (
                <span key={k} className="pill blue">
                  {k} · {v}
                </span>
              ))}
            </div>
            <p>Листы — {preview.sheets.join(', ')}</p>
            <details>
              <summary>Столбцы отчёта</summary>
              <div className="lines">
                {preview.columns.map((c) => (
                  <div key={c}>{c}</div>
                ))}
              </div>
            </details>
            <p className="wrap">{file ? 'Сохранено — ' + file : 'Предлагаемый путь — ' + preview.file}</p>
          </>
        ) : previewError ? (
          <div>
            <button onClick={() => retry((n) => n + 1)}>Повторить</button>
          </div>
        ) : null}
        <div className="actions">
          {s.log !== 'off' && s.persist && (
            <button
              onClick={async () => {
                if (await call('saveLog')) toast('Журнал сохранён')
              }}
            >
              <FileText />
              Сохранить журнал
            </button>
          )}
          <Action
            className="primary"
            inline
            reason={preview ? '' : previewError || 'Подождите, пока программа рассчитает изменения в книге.'}
            onClick={save}
          >
            <ArrowDownToLine />
            Сохранить копию
          </Action>
        </div>
      </section>
    </>
  )
}
