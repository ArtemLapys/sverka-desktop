import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useId,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from 'react'
import {
  Trash2,
  CircleHelp,
  AlertTriangle,
  X,
  Check,
  Info,
  FileSpreadsheet,
  ChevronRight,
  Clock3,
  Inbox,
  ArrowRight,
} from 'lucide-react'
import type { Connection, Summary, Preview, Config } from '../model'
import type { Cmd } from '../commands'
export type Page =
  'Обзор' | 'Новая проверка' | 'Результаты' | 'История' | 'Справочники' | 'Настройки' | 'Справка' | 'Экспорт'
declare global {
  interface Window {
    desktop: {
      call: (cmd: Cmd, data?: unknown) => Promise<any>
      drop: (file: File) => Promise<any>
      progress: (fn: (s: Summary) => void) => () => void
    }
  }
}
export const fmt = (n: number) => n.toLocaleString('ru-RU')
export const date = (v: number | string) =>
  new Date(v).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
export const rate = (s: Summary) =>
  s.total ? Math.round(((s.done + s.skipped + s.errors) / s.total) * 100) : 0
export const ctx = createContext<{
  conn: Connection
  job?: Summary
  history: Summary[]
  go: (p: Page) => void
  page: Page
  open: (f?: File, mode?: 'local' | 'inn') => void
  connect: () => void
  call: <T = any>(cmd: Cmd, data?: unknown, busy?: string) => Promise<T>
  toast: (s: string) => void
  refresh: () => void
  restore: (s: Summary) => void
  preview?: Preview
  config: Config
  configure: (c: Config) => void
  setPreview: (p: Preview) => void
  custom: string
  setCustom: (s: string) => void
}>(null!)
export const useApp = () => useContext(ctx)
export const pauseFirst = 'Поставьте текущую проверку на паузу в разделе «Результаты».'

export function Reason({ text, id }: { text?: string; id?: string }) {
  return text ? (
    <div id={id} role="status" className="blockReason">
      <Info aria-hidden="true" />
      <span>{text}</span>
    </div>
  ) : null
}

// A native disabled button cannot receive keyboard focus or reliably report hover.
// Keep it disabled and expose its explanation on a focusable container.
export function Action({
  reason,
  inline,
  ...props
}: Omit<ComponentPropsWithoutRef<'button'>, 'disabled'> & { reason: string; inline?: boolean }) {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  if (!reason) return <button {...props} />
  if (inline)
    return (
      <>
        <Reason id={id} text={reason} />
        <button {...props} title={undefined} disabled aria-describedby={id} />
      </>
    )
  function hide() {
    ref.current?.hidePopover()
  }
  function show() {
    const tip = ref.current
    if (!tip) return
    const box = tip.parentElement!.getBoundingClientRect()
    tip.showPopover()
    const { width, height } = tip.getBoundingClientRect()
    tip.style.left = Math.max(8, Math.min(innerWidth - width - 8, box.left + (box.width - width) / 2)) + 'px'
    tip.style.top =
      Math.max(8, box.bottom + height + 16 <= innerHeight ? box.bottom + 8 : box.top - height - 8) + 'px'
  }
  return (
    <div
      className="blockedAction"
      tabIndex={0}
      role="group"
      aria-labelledby={props.id || id + '-button'}
      aria-describedby={id}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={show}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && ref.current?.matches(':popover-open')) {
          e.preventDefault()
          hide()
        }
      }}
    >
      <button {...props} id={props.id || id + '-button'} title={undefined} disabled aria-describedby={id} />
      <div ref={ref} id={id} role="tooltip" className="blockedTip" popover="manual">
        {reason}
      </div>
    </div>
  )
}
export function Tip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [pos, set] = useState<{ left: number; top: number } | null>(null)
  function show() {
    const b = ref.current!.getBoundingClientRect()
    set({
      left: Math.min(innerWidth - 300, Math.max(12, b.x - 127)),
      top: b.bottom + 135 < innerHeight ? b.bottom + 8 : b.top - 118,
    })
  }
  return (
    <span className="tip">
      <button
        type="button"
        ref={ref}
        aria-label="Подсказка"
        onMouseEnter={show}
        onFocus={show}
        onClick={show}
        onBlur={() => set(null)}
        onMouseLeave={() => set(null)}
      >
        <CircleHelp size={15} />
      </button>
      {pos && (
        <span role="tooltip" style={pos}>
          {children}
        </span>
      )}
    </span>
  )
}
export function Note({ children, warn = false }: { children: ReactNode; warn?: boolean }) {
  return (
    <div className={'note ' + (warn ? 'warn' : '')}>
      {warn ? <AlertTriangle /> : <Info />}
      <div>{children}</div>
    </div>
  )
}
export function CheckBox({
  value,
  onChange,
  label,
  tip,
  reason = '',
}: {
  value: boolean
  onChange: (b: boolean) => void
  label: ReactNode
  tip?: string
  reason?: string
}) {
  return (
    <div className="check">
      <label>
        <input
          type="checkbox"
          checked={value}
          disabled={!!reason}
          aria-description={reason || undefined}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>
          <Check size={14} />
        </span>
        {label}
      </label>
      {(reason || tip) && <Tip>{reason || tip}</Tip>}
    </div>
  )
}
export function Head({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="flex">{children}</div>
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function History({ brief = false }: { brief?: boolean }) {
  const { history, restore, go, call, refresh, job, toast } = useApp()
  const [pending, select] = useState<{ s: Summary; token: string; paths: string[] }>()
  const [kept, show] = useState<string[]>([])
  const list = job && !job.persist && !brief ? [job, ...history] : history
  return (
    <section className="history panel">
      <div className="between">
        <h2>{brief ? 'Последние проверки' : 'Сохранённые задания'}</h2>
        {brief && (
          <button className="link" onClick={() => go('История')}>
            Вся история <ArrowRight />
          </button>
        )}
      </div>
      {list.length ? (
        <div className="historyList">
          {(brief ? list.slice(0, 5) : list).map((s) => (
            <div className="historyRow" key={s.id}>
              <Action reason={job?.running && job.id !== s.id ? pauseFirst : ''} onClick={() => restore(s)}>
                <span className="fileIcon">
                  <FileSpreadsheet />
                </span>
                <span className="grow cut">
                  <strong>{s.file}</strong>
                  <small>
                    {date(s.date)} · {s.sheet}
                    {s.trial ? ' · Проба' : ''}
                  </small>
                </span>
                <span>{fmt(s.total)} строк</span>
                <span className={'pill ' + (s.stage === 'Завершено' ? 'green' : 'amber')}>
                  {s.stage === 'Завершено' ? <Check /> : <Clock3 />}
                  {s.stage}
                </span>
                <ChevronRight />
              </Action>
              {!brief && (
                <Action
                  className="removeOne"
                  reason={job?.running ? pauseFirst : ''}
                  title="Удалить проверку"
                  aria-label={'Удалить проверку ' + s.file}
                  onClick={async () =>
                    select({ s, ...(await call<{ token: string; paths: string[] }>('removal', s.id)) })
                  }
                >
                  <Trash2 />
                </Action>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="empty">
          <Inbox />
          <b>Проверок пока нет</b>
          <span>Здесь появятся файлы, для которых вы сохранили задание</span>
        </div>
      )}
      {pending && (
        <Modal title="Удалить проверку без возможности отмены?" close={() => select(undefined)}>
          <b className="wrap">
            {pending.s.file} · {date(pending.s.date)}
          </b>
          <Note warn>
            Будут удалены результаты, ручные решения, кэш и журнал этой проверки. Исходная книга сохранится.
          </Note>
          {!!pending.paths.length && (
            <>
              <b>Эти файлы будут удалены без корзины</b>
              <div className="lines wrap">
                {pending.paths.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </>
          )}
          <small>
            Изменённые и перемещённые файлы, старые выгрузки до версии 1.1 и резервные копии нужно проверить
            отдельно.
          </small>
          <div className="actions">
            <button onClick={() => select(undefined)}>Отмена</button>
            <button
              className="danger"
              onClick={async () => {
                const result = await call(
                  'remove',
                  { id: pending.s.id, token: pending.token },
                  'Удаляем проверку',
                )
                select(undefined)
                show(result.kept)
                refresh()
                toast(
                  result.clean
                    ? 'Проверка удалена. Удалено файлов — ' + result.removed
                    : '!Записи удалены. Для очистки журнала базы закройте другие подключения и перезапустите программу.',
                )
              }}
            >
              Удалить безвозвратно
            </button>
          </div>
        </Modal>
      )}
      {kept.length > 0 && (
        <Modal title="Эти файлы остались на диске" close={() => show([])}>
          <Note warn>Файлы изменились. Проверьте и удалите их вручную.</Note>
          <div className="lines wrap">
            {kept.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </Modal>
      )}
    </section>
  )
}
export function FileName({ name, sub, children }: { name: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="flex filename">
      <span className="fileIcon">
        <FileSpreadsheet />
      </span>
      <div className="grow cut">
        <b title={name}>{name}</b>
        {sub && <small>{sub}</small>}
      </div>
      {children}
    </div>
  )
}
