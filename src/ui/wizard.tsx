import { useEffect, useState } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  Check,
  FileUp,
  BookOpen,
  Layers3,
  Play,
  PlugZap,
  RefreshCw,
  BookOpenText,
} from 'lucide-react'
import {
  remaining,
  classifier,
  fields,
  letters,
  type Config,
  type DictView,
  type Field,
  type Plan,
  type Preview,
} from '../model'
import { useApp, Head, Tip, CheckBox, FileName, fmt, Note } from './shared'
function Picker({
  p,
  change,
  dictionary = false,
}: {
  p: Preview
  change: (p: Preview) => void
  dictionary?: boolean
}) {
  const { call } = useApp()
  const reload = async (sheet: string, header?: number) =>
    change(await call('preview', { sheet, header, dictionary }))
  const select = (key: Field) => (
    <label key={key}>
      {fields[key]}
      {key === 'city' && <Tip>Город помогает различить одноимённые организации.</Tip>}
      <select
        value={p.map[key] || ''}
        onChange={(e) => {
          const map = { ...p.map }
          if (e.target.value) map[key] = +e.target.value
          else delete map[key]
          change({ ...p, map })
        }}
      >
        <option value="">Не выбран</option>
        {p.headers.map((h, i) => (
          <option value={i + 1} key={i}>
            {letters(i + 1)} · {h || 'Без заголовка'}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <>
      <div className="gridForm">
        <label>
          Лист
          <select value={p.sheet} onChange={(e) => reload(e.target.value)}>
            {p.sheets.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Строка заголовков
          <input
            type="number"
            key={p.sheet + p.header}
            min={1}
            defaultValue={p.header}
            onBlur={(e) => {
              if (+e.target.value !== p.header) void reload(p.sheet, +e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </label>
        {dictionary ? (
          <>
            {select('code')}
            {select('industry')}
          </>
        ) : (
          <>
            {select('name')}
            {select('inn')}
            {select('city')}
            {select('country')}
            {select('code')}
            {select('industry')}
          </>
        )}
      </div>
      {!dictionary && (
        <details>
          <summary>ОГРН, КПП, ID и столбцы для записи</summary>
          <div className="gridForm">
            {(['ogrn', 'kpp', 'id', 'newInn', 'newName', 'confidence', 'codeState'] as Field[]).map(select)}
          </div>
        </details>
      )}
      {!!p.ambiguous.length && <Note warn>Проверьте повторяющиеся заголовки — {p.ambiguous.join(', ')}</Note>}
      {p.risk && <Note warn>{p.risk}</Note>}
    </>
  )
}
function Directory({ apply }: { apply: boolean }) {
  const { custom, setCustom, call, toast, go } = useApp()
  const [own, toggle] = useState(!!custom),
    [p, change] = useState<Preview>(),
    [rules, set] = useState<DictView>()
  const [delimiter, sep] = useState(';'),
    [encoding, charset] = useState('utf-8')
  useEffect(() => {
    set(undefined)
    if (!p?.map.code || !p.map.industry) return
    let stale = false
    void call('dictionary', {
      sheet: p.sheet,
      header: p.header,
      map: { code: p.map.code, industry: p.map.industry },
    }).then((r) => {
      if (!stale) set(r)
    })
    return () => {
      stale = true
    }
  }, [p])
  async function choose() {
    const preview = await call<Preview>('chooseRules', undefined, 'Открываем справочник')
    if (preview) {
      change(preview)
      toggle(true)
      sep(';')
      charset('utf-8')
    }
  }
  async function use(custom: boolean) {
    const count = await call('classify', { custom, apply }, 'Применяем правила')
    setCustom(custom ? rules?.name || '' : '')
    toggle(custom)
    if (apply) {
      toast(
        'Отрасли пересчитаны. Изменено строк — ' + fmt(count) + '. Используйте фильтр «Изменённые отрасли».',
      )
      go('Результаты')
    }
  }
  async function csv(d: string, e: string) {
    sep(d)
    charset(e)
    change(await call('csv', { delimiter: d, encoding: e }))
  }
  return (
    <section className="panel stack">
      <h2>
        Определение отраслей{' '}
        <Tip>Можно изменить способ после проверки. Коды, ручные правки и выбранные компании сохранятся.</Tip>
      </h2>
      <div className="grid2">
        <button
          className={'choice ' + (!own ? 'selected' : '')}
          onClick={() => {
            toggle(false)
            if (!apply) void use(false)
          }}
        >
          <Layers3 />
          <span>
            ОКВЭД-2<small>{classifier}</small>
          </span>
        </button>
        <button
          className={'choice ' + (own ? 'selected' : '')}
          onClick={() => {
            toggle(true)
            if (!p) void choose()
          }}
        >
          <BookOpen />
          <span>
            Мой справочник<small>{own && p ? p.file : custom || 'Правила из XLSX или CSV'}</small>
          </span>
        </button>
      </div>
      {!own ? (
        <>
          <p>
            Код проверяется по встроенному перечню и относится к разделу классификатора. Например, 62.01 →
            Информация и связь.
          </p>
          {apply && (
            <div>
              <button className="primary" onClick={() => use(false)}>
                Пересчитать по ОКВЭД-2
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="between">
            <span>Нужны столбцы с кодом и названием отрасли.</span>
            <button onClick={choose}>
              <FileUp />
              {p ? 'Другой файл' : 'Выбрать справочник'}
            </button>
          </div>
          {p?.csv && (
            <div className="grid2">
              <label>
                Разделитель
                <select value={delimiter} onChange={(e) => csv(e.target.value, encoding)}>
                  <option value=";">Точка с запятой</option>
                  <option value=",">Запятая</option>
                  <option value={'\t'}>Табуляция</option>
                  <option value="|">Вертикальная черта</option>
                </select>
              </label>
              <label>
                Кодировка
                <select value={encoding} onChange={(e) => csv(delimiter, e.target.value)}>
                  <option value="utf-8">UTF-8</option>
                  <option value="windows-1251">Windows-1251</option>
                </select>
              </label>
            </div>
          )}
          {p && <Picker p={p} change={change} dictionary />}
          {rules && (
            <>
              <b>Кодов в справочнике — {fmt(rules.count)}</b>
              <div className="lines">
                {rules.preview.map((s) => (
                  <div key={s}>{s}</div>
                ))}
              </div>
              {!!rules.errors.length && (
                <details open>
                  <summary>Замечания ({rules.errors.length})</summary>
                  <div className="lines amber">
                    {rules.errors.map((s, i) => (
                      <div key={i}>{s}</div>
                    ))}
                  </div>
                </details>
              )}
              <div>
                <button className="primary" disabled={!rules.count} onClick={() => use(true)}>
                  <Check />
                  {apply ? 'Применить и пересчитать' : 'Применить справочник'}
                </button>
              </div>
            </>
          )}
        </>
      )}
      <small>Выбран способ — {custom || 'ОКВЭД-2'}. Все вычисления выполняются на компьютере.</small>
    </section>
  )
}
export function Directories() {
  const { job, call, go } = useApp()
  return (
    <>
      <Head
        title="Справочники"
        sub={
          job
            ? 'Изменить отрасли для «' + job.file + '» без новых запросов'
            : 'Выберите правила, которые будут использованы при проверке'
        }
      />
      <section className="panel guideLink">
        <span className="tile blue">
          <BookOpenText />
        </span>
        <div>
          <h2>Инструкция по работе со «Сверкой»</h2>
          <p>Поиск ИНН, настройка лимитов, выбор справочника и экспорт.</p>
        </div>
        <button onClick={() => go('Справка')}>Краткая справка</button>
        <button className="primary" onClick={() => call('guide')}>
          Открыть PDF
        </button>
      </section>
      <Directory apply={!!job && job.getIndustry !== false} />
    </>
  )
}
const steps = ['Файл и столбцы', 'Правила и отрасли', 'Запуск']
export function Wizard() {
  const { preview, config: c, configure, setPreview, open, go, call, conn, connect, custom } = useApp(),
    p = preview!
  const [step, next] = useState(0),
    [plan, show] = useState<Plan>()
  const change = (p: Preview) => {
    setPreview(p)
    configure({ ...c, sheet: p.sheet, header: p.header, map: p.map })
  }
  useEffect(() => {
    let stale = false
    show(undefined)
    const t = setTimeout(() => {
      void call('plan', c).then((view) => {
        if (!stale) show(view)
      })
    }, 100)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [c, custom])
  const toggle = (key: keyof Config, label: string, tip?: string, disabled = false) => (
    <CheckBox
      label={label}
      value={!!c[key]}
      onChange={(b) => configure({ ...c, [key]: b })}
      tip={tip}
      disabled={disabled}
    />
  )
  const ready =
    !!(c.local ? p.map.code : c.onlyInn ? p.map.inn : p.map.name || p.map.inn || p.map.ogrn || p.map.code) &&
    !!plan &&
    (step < 2 || plan.canStart) &&
    (step === 0 || !c.getIndustry || c.getCode || !!p.map.code)
  async function run() {
    await call('start', c, 'Готовим строки')
    go('Результаты')
  }
  return (
    <>
      <Head
        title={
          c.local ? 'Отрасли по ОКВЭД' : c.onlyInn ? 'Название по ИНН' : 'Поиск и проверка ИНН по названию'
        }
      >
        <button onClick={() => go('Обзор')}>Отмена</button>
      </Head>
      <div className="steps">
        {steps.map((s, i) => (
          <button key={i} className={i <= step ? 'current' : ''} onClick={() => next(i)} disabled={i > step}>
            <span className="num">{i < step ? <Check /> : i + 1}</span>
            {s}
          </button>
        ))}
      </div>
      {step === 0 ? (
        <>
          <section className="panel stack">
            <FileName
              name={p.file}
              sub={plan ? fmt(plan.total) + ' строк · скрыто ' + fmt(plan.hidden) : 'Считаем строки…'}
            >
              <button onClick={() => open(undefined, c.local ? 'local' : c.onlyInn ? 'inn' : undefined)}>
                <RefreshCw />
                Изменить файл
              </button>
            </FileName>
            <label>
              Задача
              <select
                value={c.local ? 'local' : c.onlyInn ? 'inn' : 'all'}
                onChange={(e) => {
                  const v = e.target.value
                  configure({
                    ...c,
                    local: v === 'local',
                    onlyInn: v === 'inn',
                    getCode: v === 'all',
                    getIndustry: v !== 'inn',
                    byNumber: true,
                  })
                }}
              >
                <option value="all">Поиск ИНН и проверка компаний</option>
                <option value="inn">Название по ИНН</option>
                <option value="local">Отрасли по готовым кодам ОКВЭД</option>
              </select>
            </label>
            {c.onlyInn && (
              <Note>
                Укажите столбец ИНН. Для поиска отправим только номера. Названия запишем в отдельный столбец.
              </Note>
            )}
            {c.local && (
              <Note>Укажите столбец с кодами ОКВЭД. Все вычисления выполняются на компьютере.</Note>
            )}
            <Picker p={p} change={change} />
            <div className="flex wrapGap">
              {!c.local &&
                !p.map.country &&
                toggle(
                  'russian',
                  'Считать файл российским',
                  'Без столбца страны это нужно подтвердить перед поиском в DaData.',
                )}
              {toggle(
                'visible',
                'Только видимые строки',
                'По умолчанию учитываются также скрытые и отфильтрованные строки.',
              )}
            </div>
            {!c.local && !conn.ready && (
              <Note>
                Подключите DaData, чтобы проверить организации. Просмотр и работа с готовыми кодами доступны
                без ключа.
              </Note>
            )}
          </section>
          <section className="panel preview">
            <h2>
              Предпросмотр <small>Первые {p.samples.length} строк</small>
            </h2>
            <div className="tableBox">
              <table>
                <thead>
                  <tr>
                    <th>№</th>
                    {p.headers.map((h, i) => (
                      <th key={i}>
                        {letters(i + 1)} · {h || '—'}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {p.samples.map((r) => (
                    <tr key={r.n} className={r.hidden ? 'muted' : ''}>
                      <td>
                        {r.n}
                        {r.hidden ? ' (скрыта)' : ''}
                      </td>
                      {r.data.map((v, k) => (
                        <td key={k} title={v}>
                          {v || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : step === 1 ? (
        <>
          <section className="panel stack">
            <h2>
              {c.local ? 'Отрасли по готовым кодам' : c.onlyInn ? 'Найти название по ИНН' : 'Что проверить'}
            </h2>
            {!c.local && (
              <div className="grid2 checkGrid">
                {toggle('getCode', 'Определить ОКВЭД', 'Получить основной код компании из DaData.')}
                {toggle(
                  'getIndustry',
                  'Определить отрасли по ОКВЭД',
                  'Использовать код из файла или найденный в DaData.',
                )}
              </div>
            )}
            {!c.local && !c.getCode && c.getIndustry && (
              <Note>
                Для отраслей используем только коды из файла.{' '}
                {!p.map.code && 'Вернитесь и выберите столбец ОКВЭД или включите получение кода.'}
              </Note>
            )}
            {!c.local && !c.onlyInn && (
              <>
                <div className="grid2 checkGrid">
                  {toggle(
                    'exact',
                    'Точное совпадение',
                    'Сравнение официального названия с учётом правовой формы и сверка по ИНН.',
                    c.local,
                  )}
                  {toggle(
                    'indirect',
                    'Искать косвенные варианты',
                    'Проверять сокращения, опечатки и похожие названия. Может понадобиться больше запросов.',
                    c.local,
                  )}
                  {toggle(
                    'pairs',
                    'Проверять заполненные пары',
                    'Сначала найти владельца номера, затем сравнить имя.',
                    c.local,
                  )}
                  {toggle(
                    'byNumber',
                    'Находить название по номеру',
                    'Дополнить пустое название по ИНН или ОГРН.',
                    c.local,
                  )}
                  {toggle(
                    'also',
                    'Проверить также реквизиты',
                    'При готовом коде можно также найти компанию.',
                    c.local || !c.getIndustry || !p.map.code,
                  )}
                </div>
              </>
            )}
            <div className="borderTop">
              {toggle('trial', 'Проба на первых 30 строках', 'Остальные строки сохранятся без изменений.')}
            </div>
          </section>
          {c.getIndustry && <Directory apply={false} />}
        </>
      ) : (
        <>
          <section className="panel stack">
            <FileName
              name={p.file}
              sub={
                p.sheet +
                ' · ' +
                (c.getIndustry ? custom || 'ОКВЭД-2' : c.getCode ? 'Без отраслей' : 'Только реквизиты') +
                (c.trial ? ' · Проба' : '')
              }
            />
            {plan && (
              <>
                <div className="counts">
                  {Object.entries(plan.counts).map(([k, v]) => (
                    <div key={k}>
                      <strong>{fmt(v)}</strong>
                      <small>{k}</small>
                    </div>
                  ))}
                </div>
                {!!plan.warnings.length && (
                  <details>
                    <summary>Проверить исходные значения ({plan.warnings.length})</summary>
                    <div className="lines">
                      {plan.warnings.map((w) => (
                        <p key={w.n}>
                          Строка {w.n} · {w.message} · {w.value}
                        </p>
                      ))}
                    </div>
                  </details>
                )}
                {plan.network ? (
                  <>
                    <Note>
                      {c.onlyInn
                        ? 'В DaData будут переданы только ИНН.'
                        : 'В DaData уйдут выбранные названия, их варианты, ИНН или ОГРН, при необходимости город и КПП.'}{' '}
                      Книга и справочник останутся на компьютере.
                    </Note>
                    <div>
                      <b>
                        Для поиска — {fmt(plan.network)} из {fmt(plan.total)} строк · групп {fmt(plan.groups)}{' '}
                        · уникальных первичных запросов {fmt(plan.unique)}
                      </b>
                      <p>
                        Поля — {plan.sent.join(', ')}. Поиск вариантов и обратная сверка могут потребовать
                        дополнительных запросов.
                      </p>
                    </div>
                    <details>
                      <summary>Примеры первых запросов</summary>
                      <div className="lines">
                        {plan.examples.map((e) => (
                          <div key={e}>{e}</div>
                        ))}
                      </div>
                    </details>
                    <div className="grid2">
                      <label>
                        Предел запросов на запуск{' '}
                        <Tip>Включает повторы и ручной поиск. Можно увеличить после паузы.</Tip>
                        <input
                          type="number"
                          min={1}
                          value={c.budget || ''}
                          onChange={(e) => configure({ ...c, budget: +e.target.value })}
                        />
                      </label>
                      <div className="flex">
                        <span>
                          На сегодня осталось примерно <b>{fmt(remaining(conn))}</b>
                        </span>
                        <button onClick={connect}>
                          <PlugZap />
                          {conn.ready ? 'Проверить связь' : 'Подключить DaData'}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <Note>
                    {plan.canStart
                      ? 'Передачи в DaData не будет. Все строки можно обработать локально.'
                      : 'Нет строк для обработки. Проверьте столбцы, страну и правила.'}
                  </Note>
                )}
              </>
            )}
          </section>
          <section className="panel stack">
            {toggle(
              'persist',
              'Сохранить задание на этом компьютере',
              'При отказе пауза и повторный экспорт доступны только до закрытия приложения.',
            )}
            {c.persist && (
              <>
                <p className="wrap">
                  Путь к книге, выбранные поля, ответы, справочник и решения сохраняются на {conn.days} дн. в{' '}
                  {conn.folder}
                </p>
                <label>
                  Диагностика{' '}
                  <Tip>
                    Отдельно от отчёта Excel. События без ключа и содержимого запросов можно сохранить из
                    результатов.
                  </Tip>
                  <select
                    value={c.log}
                    onChange={(e) => configure({ ...c, log: e.target.value as Config['log'] })}
                  >
                    <option value="off">Без отдельного журнала</option>
                    <option value="summary">Общая сводка</option>
                    <option value="events">Технический журнал</option>
                  </select>
                </label>
              </>
            )}
          </section>
        </>
      )}
      <div className="wizardFoot">
        <button onClick={() => (step ? next(step - 1) : go('Обзор'))}>
          <ArrowLeft />
          Назад
        </button>
        <span className="grow" />
        {step === 2 &&
          !p.map.country &&
          !c.russian &&
          !c.local &&
          toggle('russian', 'Считать файл российским')}
        {step < 2 ? (
          <button
            disabled={!ready}
            className="primary"
            onClick={() => {
              next(step + 1)
              document.querySelector('main')!.scrollTop = 0
            }}
          >
            Далее <ArrowRight />
          </button>
        ) : (
          <button
            className="primary"
            disabled={
              !ready ||
              (!!plan?.network && !conn.ready) ||
              (!p.map.country && !c.russian && !c.local && !p.map.code)
            }
            onClick={run}
          >
            <Play />
            {plan?.network ? 'Начать проверку в DaData' : 'Определить отрасли'}
          </button>
        )}
      </div>
    </>
  )
}
