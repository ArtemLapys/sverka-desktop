export const version = '2.0.0'
export const classifier = 'ОК 029-2014 · изм. 92/2026'
export const confirmed = 'Уверен. Подтверждено пользователем'
export const sure = 'Уверен',
  maybe = 'Предварительно',
  unsure = 'Не уверен'
export type Confidence = typeof sure | typeof maybe | typeof unsure
export const statuses: Record<string, string> = {
  ACTIVE: 'Действует',
  LIQUIDATING: 'Ликвидируется',
  LIQUIDATED: 'Ликвидирована',
  BANKRUPT: 'Банкротство',
  REORGANIZING: 'Реорганизация',
}
export const fields = {
  name: 'Название организации',
  inn: 'ИНН',
  ogrn: 'ОГРН или ОГРНИП',
  kpp: 'КПП',
  city: 'Город',
  country: 'Страна',
  id: 'ID',
  code: 'ОКВЭД',
  industry: 'Отрасль',
  newInn: 'Добавлено ИНН',
  newName: 'Добавить название',
  codeState: 'Статус ОКВЭД',
  confidence: 'Уверенность',
}
export type Field = keyof typeof fields
export type Mapping = Partial<Record<Field, number>>
export interface Config {
  sheet: string
  header: number
  map: Mapping
  russian: boolean
  visible: boolean
  trial: boolean
  exact: boolean
  indirect: boolean
  pairs: boolean
  byNumber: boolean
  also: boolean
  getCode: boolean
  getIndustry: boolean
  onlyInn: boolean
  local: boolean
  budget: number
  persist: boolean
  log: 'off' | 'summary' | 'events'
}
export const initial: Config = {
  sheet: '',
  header: 1,
  map: {},
  russian: false,
  visible: false,
  trial: false,
  exact: true,
  indirect: true,
  pairs: true,
  byNumber: true,
  also: false,
  getCode: true,
  getIndustry: true,
  onlyInn: false,
  local: false,
  budget: 9000,
  persist: true,
  log: 'off',
}
export type Output = {
  policy: 'sure' | 'both' | 'view'
  report: 'short' | 'standard' | 'full'
  manual: boolean
  scores: boolean
  separate: boolean
}
export const defaults: Output = {
  policy: 'sure',
  report: 'standard',
  manual: true,
  scores: false,
  separate: false,
}
export type Method = 'suggest' | 'findById'
export type Query = {
  query: string
  count: number
  kpp?: string
  branch_type?: 'MAIN'
  type?: 'INDIVIDUAL' | 'LEGAL'
  status?: ['ACTIVE']
}
export type Card = {
  inn: string
  ogrn: string
  kpp: string
  label: string
  short: string
  full: string
  names: string[]
  bare: string[]
  status: string
  branch: string
  type: string
  place: string
  cities: string[]
  address: string
  okved: string
  okvedType: string
  okveds: { main: boolean; type: string; code: string }[]
  date: string
  method: Method
}
export type Answer = {
  cards: Card[]
  date: string
  size: number
  partial: boolean
  cached?: boolean
  retries: number
}
export type Option = Card & { score: number; exact: boolean; why: string; city: number; blocked: boolean }
export type Decision = {
  reason: string
  method: string
  confidence?: Confidence
  certain?: boolean
  selected?: Card
  owner?: Card
  options: Option[]
  conflict?: boolean
  date?: string
  partial?: boolean
  cached?: boolean
  variant?: string
  codeError?: string
}
export type Dictionary = {
  name: string
  sheet: string
  rules: Record<string, { title: string; rows: number[] }[]>
  hash: string
}
export type Classification = { title: string; rule: string; status: string; choices?: string[] }
export type Activity = Classification & { code: string; codeState: string; source: string; warning: string }
export type Action = {
  kind?: 'accept' | 'skip'
  refresh?: 'pending' | 'done'
  selected?: Card
  code?: string
  industry?: string
  comment?: string
}
export type Source = {
  n: number
  values: Partial<Record<Field, string>>
  types: Partial<Record<Field, string>>
  hidden: boolean
}
export type Row = Source & {
  title: string
  number: string
  kind: string
  problem: string
  conflict: boolean
  city: string
  kpp: string
  ogrn: string
  group: string
  fileCode: string
  state: 'Ожидает' | 'Выполняется' | 'Пропущено' | 'Готово' | 'Ошибка' | 'Остановлено'
  phase: 1 | 2 | 3
  result: Decision
  trace: string[]
  action?: Action
  hits?: Card[]
  partial?: boolean
  activity?: Activity
  changed?: boolean
}
export type Stats = {
  total: number
  done: number
  skipped: number
  errors: number
  sure: number
  maybe: number
  unsure: number
  certain: number
  manual: number
  conflicts: number
  noCode: number
  noRule: number
  pairs: number
}
export type Summary = Stats & {
  pendingInns?: number
  pendingRows?: number
  id: string
  file: string
  sheet: string
  date: number
  stage: string
  message: string
  running: boolean
  trial: boolean
  persist: boolean
  used: number
  hits: number
  eta: number
  getCode?: boolean
  getIndustry?: boolean
  industry: string
  budget: number
  log: Config['log']
  risk: string
}
export type Preview = {
  file: string
  sheets: string[]
  sheet: string
  header: number
  map: Mapping
  headers: string[]
  ambiguous: string[]
  samples: { n: number; data: string[]; hidden: boolean }[]
  risk: string
  csv?: boolean
}
export type Plan = {
  counts: Record<string, number>
  unique: number
  groups: number
  total: number
  hidden: number
  network: number
  warnings: { n: number; message: string; value: string }[]
  examples: string[]
  sent: string[]
  skippedReasons: string[]
  canStart: boolean
}
export type Tariff = { stamp: string; spent: number; balance: number; local: number }
export function remaining(c: Connection) {
  return Math.max(0, Math.min(c.limit, c.tariff ? c.tariff.local + c.tariff.balance : Infinity) - c.used)
}
export type Connection = {
  tariff?: Tariff
  ready: boolean
  lastSuccess?: string
  checked: string
  stored: boolean
  available: boolean
  used: number
  limit: number
  folder: string
  days: number
  notice: string
  appVersion: string
}
export type DictView = { name: string; sheet: string; count: number; errors: string[]; preview: string[] }
export type Display = {
  n: number
  id: string
  name: string
  inn: string
  city: string
  proposal: string
  newInn: string
  code: string
  industry: string
  confidence: string
  certain: boolean
  reason: string
  source: string
  status: string
  state: string
  manual: string
  options: number
  conflict: boolean
  problem: boolean
  rule: string
  changed: boolean
}
export type Detail = { row: Row; duplicates: number[]; options: (Option & { activity: Activity })[] }
export type ExportPreview = {
  sheets: string[]
  columns: string[]
  writes: Record<string, number>
  total: number
  occupied: number
  offers: number
  file: string
  token: string
}
export const filters = [
  'Все строки',
  'На разбор',
  sure,
  maybe,
  unsure,
  '100% по ИНН',
  'Конфликт',
  'Несколько кандидатов',
  'Проблема с номером',
  'Не найдено',
  'Не проверено',
  'Без ОКВЭД',
  'Нет правила',
  'Конфликт отраслей',
  'Решено вручную',
  'Изменённые отрасли',
  'Пропущено',
  'Ошибка',
]
export function letters(n: number): string {
  return n ? letters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : ''
}
export const acceptedByUser = (r: Row) => r.action?.kind === 'accept' && !!r.action.selected
export const confidenceOf = (r: Row) => (acceptedByUser(r) ? confirmed : r.result.confidence)
export const certainOf = (r: Row) => acceptedByUser(r) || !!r.result.certain
export const chosen = (r: Row) =>
  r.action?.kind === 'skip' ? undefined : (r.action?.selected ?? r.result.selected)
export const manual = (r: Row) =>
  r.action?.kind === 'skip'
    ? 'Отклонено'
    : r.action?.kind === 'accept'
      ? 'Подтверждено пользователем'
      : r.action?.industry || r.action?.code
        ? 'Ручная правка'
        : ''
export const orgStatus = (c?: Card) => (c ? statuses[c.status] || 'Нет данных' : '')
