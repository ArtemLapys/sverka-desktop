import catalog from './okved.json'
import {
  chosen,
  maybe,
  type Card,
  type Dictionary,
  type Row,
  type Activity,
  type Classification,
} from '../model'
import { hash } from './api'
export const codes: Record<string, string> = catalog
export const cleanCode = (s = '') => s.replace(/\s+/g, '').replace(/^(\d{2}),(\d{1,2})$/, '$1.$2')
export const validCode = (s: string) => Object.hasOwn(codes, s)
const sections: [string, number, number, string][] = [
  ['A', 1, 3, 'Сельское и лесное хозяйство, рыболовство'],
  ['B', 5, 9, 'Добыча полезных ископаемых'],
  ['C', 10, 33, 'Обрабатывающая промышленность'],
  ['D', 35, 35, 'Электроэнергия, газ и тепло'],
  ['E', 36, 39, 'Водоснабжение и обращение с отходами'],
  ['F', 41, 43, 'Строительство'],
  ['G', 45, 47, 'Торговля и ремонт автотранспорта'],
  ['H', 49, 53, 'Транспорт и хранение'],
  ['I', 55, 56, 'Гостиницы и общепит'],
  ['J', 58, 63, 'Информация и связь'],
  ['K', 64, 66, 'Финансы и страхование'],
  ['L', 68, 68, 'Недвижимость'],
  ['M', 69, 75, 'Наука и профессиональные услуги'],
  ['N', 77, 82, 'Административные и вспомогательные услуги'],
  ['O', 84, 84, 'Госуправление и оборона'],
  ['P', 85, 85, 'Образование'],
  ['Q', 86, 88, 'Здравоохранение и социальные услуги'],
  ['R', 90, 93, 'Культура, спорт и досуг'],
  ['S', 94, 96, 'Прочие услуги'],
  ['T', 97, 98, 'Деятельность домашних хозяйств'],
  ['U', 99, 99, 'Экстерриториальные организации'],
]
export const badNumeric = (code: string, type?: string) =>
  type === 'date' || (type === 'number' && !/^\d\d(?:\.\d\d)?$/.test(code))
export function dictionary(name: string, sheet: string, rows: Iterable<[number, string, string, string]>) {
  const rules: Dictionary['rules'] = {},
    errors: string[] = [],
    preview: string[] = []
  for (const [n, original, label, type] of rows) {
    const code = cleanCode(original),
      title = label.trim()
    if (!original && !title) continue
    let error = badNumeric(code, type)
      ? 'Excel изменил код. Задайте текстовый формат'
      : !code
        ? 'Нет кода'
        : !validCode(code)
          ? 'Проверить ОКВЭД «' + original + '»'
          : !title
            ? 'Нет отрасли'
            : ''
    if (error) {
      errors.push('Строка ' + n + ' · ' + error)
      continue
    }
    const options = (rules[code] ??= [])
    const same = options.find((o) => o.title === title)
    if (same) same.rows.push(n)
    else options.push({ title, rows: [n] })
    if (preview.length < 20) preview.push(n + ' · ' + code + ' → ' + title)
  }
  for (const [code, items] of Object.entries(rules))
    if (items.length > 1)
      errors.push(code + ' · разные отрасли в строках ' + items.flatMap((o) => o.rows).join(', '))
  const dict = { name, sheet, rules, hash: hash(JSON.stringify(rules)) }
  return { dict, view: { name, sheet, count: Object.keys(rules).length, preview, errors } }
}
export function classify(code: string, dict?: Dictionary): Classification {
  if (!validCode(code)) return { title: '', rule: '', status: code ? 'Проверить ОКВЭД' : 'Без ОКВЭД' }
  if (!dict) {
    const n = Number(code.slice(0, 2)),
      s = sections.find(([, a, b]) => n >= a && n <= b)!
    return { title: s[3], rule: 'ОКВЭД-2 · ' + code.slice(0, 2) + ' · раздел ' + s[0], status: 'Определено' }
  }
  for (let key = code; key.length >= 2; key = key.slice(0, -1).replace(/\.$/, '')) {
    const list = dict.rules[key]
    if (!list) continue
    const rule =
      'Правило ' +
      key +
      ' · ' +
      dict.name +
      ' · ' +
      dict.sheet +
      ' · стр. ' +
      list.flatMap((o) => o.rows).join(', ')
    if (list.length > 1)
      return { title: '', rule, status: 'Конфликт отраслей', choices: list.map((o) => o.title) }
    return { title: list[0].title, rule, status: key === code ? 'Точное правило' : 'Родительское правило' }
  }
  return { title: '', rule: dict.name, status: 'Код не найден в справочнике' }
}
export function primary(c?: Card) {
  const review = { code: '', warning: 'Проверить ОКВЭД' }
  if (!c) return { code: '', warning: '' }
  const code = cleanCode(c.okved),
    mains = c.okveds.filter((o) => o.main)
  if ((c.okvedType && c.okvedType !== '2014') || mains.length > 1) return review
  if (mains.length) {
    const main = mains[0],
      alt = cleanCode(main.code)
    if (main.type !== '2014' || !validCode(alt) || (validCode(code) && alt !== code)) return review
    return { code: alt, warning: '' }
  }
  if (!code) return { code: '', warning: '' }
  if (!validCode(code)) return review
  return { code, warning: c.okvedType ? '' : 'Версия не указана. Код найден в ОКВЭД-2' }
}
export function activity(
  r: Row,
  dict?: Dictionary,
  card?: Card,
  config?: Pick<import('../model').Config, 'getCode' | 'getIndustry' | 'local'>,
): Activity {
  const refresh = card ? undefined : r.action?.refresh
  const codeEnabled = (config?.getCode !== false || !!refresh) && !config?.local
  const industryEnabled = config?.getIndustry !== false
  const c = card ?? chosen(r),
    p = primary(codeEnabled && refresh !== 'pending' ? c : undefined)
  const file = card || refresh ? '' : r.fileCode,
    manual = card ? undefined : r.action
  const code = (codeEnabled && manual?.code) || (codeEnabled || industryEnabled ? file : '') || p.code
  const source = manual?.code ? 'Вручную' : file ? 'Из файла' : c ? 'DaData' : ''
  const warning =
    refresh === 'pending'
      ? 'ОКВЭД для подтверждённого ИНН не обновлён'
      : !card && r.result.codeError && !manual?.selected
        ? r.result.codeError
        : file && p.code && p.code !== file
          ? 'В DaData другой код — ' + p.code
          : !card && !refresh && r.values.code && !file
            ? 'Проверить исходный ОКВЭД. ' + p.warning
            : p.warning
  const status =
    refresh === 'pending' && !manual?.code
      ? 'Ожидает обновления'
      : manual?.code
        ? 'Вручную'
        : file
          ? 'Из файла'
          : code
            ? !card && !manual?.selected && r.result.confidence === maybe
              ? 'Подобрано автоматически'
              : 'Найдено'
            : warning
              ? 'Проверить ОКВЭД'
              : c
                ? 'Нет основного ОКВЭД'
                : r.state === 'Пропущено'
                  ? r.result.reason
                  : ''
  if (!industryEnabled)
    return {
      code,
      codeState: codeEnabled ? status : '',
      source: codeEnabled ? source : '',
      warning: codeEnabled ? warning : '',
      title: '',
      status: '',
      rule: '',
    }
  const result = classify(code, dict)
  if (manual?.industry)
    Object.assign(result, { title: manual.industry, status: 'Выбрано вручную', rule: 'Ручное решение' })
  return {
    ...result,
    code,
    source: codeEnabled || file ? source : '',
    warning: codeEnabled ? warning : '',
    codeState: codeEnabled || file ? status : 'Без исходного кода',
  }
}
export function hints(q: string, dict?: Dictionary) {
  const input = cleanCode(q).toLowerCase()
  const items = dict
    ? Object.entries(dict.rules).map(([k, v]) => [k, v.map((o) => o.title).join(' / ')])
    : Object.entries(codes)
  return items
    .filter(([key, title]) => key.startsWith(input) || title.toLowerCase().includes(q.toLowerCase()))
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, 15)
}
