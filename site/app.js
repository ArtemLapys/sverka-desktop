'use strict'
const $ = (s) => document.querySelector(s)
const api = 'https://api.github.com/repos/ArtemLapys/sverka-desktop'
const root = document.documentElement
function theme() {
  const dark = root.dataset.theme === 'dark'
  $('#theme use').setAttribute('href', dark ? '#sun' : '#moon')
  $('#theme').setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему')
}
theme()
$('#theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  try {
    localStorage.theme = root.dataset.theme
  } catch {}
  theme()
}
const range = $('.compare input')
function slide() {
  $('.compare').style.setProperty('--cut', range.value + '%')
  range.setAttribute(
    'aria-valuetext',
    'Светлая тема ' + range.value + '%, тёмная ' + (100 - range.value) + '%',
  )
}
range.oninput = slide
slide()
const descriptions = {
  review: 'Сравнение компаний с одинаковым названием',
  confirmed: 'Выбранный ИНН и зелёная отметка о ручном подтверждении',
  update: 'Согласие на обновление ОКВЭД по изменившимся ИНН',
}
const steps = document.querySelectorAll('.tabs button')
for (const tab of steps)
  tab.onclick = () => {
    for (const t of steps) t.setAttribute('aria-pressed', String(t === tab))
    const key = tab.dataset.shot
    const img = $('#step')
    img.alt = descriptions[key]
    img.src = img.parentElement.href = 'images/' + key + '.png'
  }
const dialog = $('#viewer')
for (const link of document.querySelectorAll('.zoom'))
  link.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || !dialog.showModal) return
    e.preventDefault()
    $('#viewer img').src = link.href
    $('#viewer img').alt = link.firstElementChild.alt
    dialog.showModal()
  }
dialog.onclick = () => dialog.close()
async function recommend() {
  const ua = navigator.userAgent
  const data = navigator.userAgentData
  const platform = data?.platform || navigator.platform || ua
  if (/iPhone|iPad|Android|Mobile/.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1)) return
  const find = (file) => document.querySelector('[data-file="' + file + '"]')
  const platforms = $('.platforms')
  function offer(file, title, detail) {
    const link = find(file)
    if (!link) return
    platforms.prepend(link)
    link.classList.add('active')
    $('#primary').href = link.href
    $('#primary span').textContent = 'Скачать для ' + title
    $('#detect').textContent = detail
  }
  function choose(files, name, details) {
    platforms.prepend(...files.map(find))
    $('#primary span').textContent = 'Выбрать версию для ' + name
    $('#detect').textContent = details
  }
  if (/Win/.test(platform)) offer('Sverka-x64.exe', 'Windows', 'Windows 10 и 11 · x64 · EXE')
  else if (/mac/i.test(platform)) {
    let arch = ''
    try {
      arch = (await data?.getHighEntropyValues(['architecture']))?.architecture
    } catch {}
    if (arch === 'arm') offer('Sverka-arm64.dmg', 'macOS', 'Apple Silicon · arm64 · DMG')
    else if (arch === 'x86') offer('Sverka-x64.dmg', 'macOS', 'Intel · x64 · DMG')
    else choose(['Sverka-arm64.dmg', 'Sverka-x64.dmg'], 'macOS', 'Выберите Apple Silicon или Intel')
  } else if (/Linux/.test(platform)) {
    if (/Ubuntu|Debian/i.test(ua)) offer('Sverka-amd64.deb', 'Linux', 'Ubuntu или Debian · x64 · DEB')
    else if (/Fedora|Red Hat|CentOS/i.test(ua))
      offer('Sverka-x86_64.rpm', 'Linux', 'Fedora и совместимые · x64 · RPM')
    else choose(['Sverka-amd64.deb', 'Sverka-x86_64.rpm'], 'Linux', 'DEB или RPM · x64')
  }
}
recommend()
async function get(path) {
  const response = await fetch(api + path, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw Error('GitHub API')
  return response.json()
}
get('/releases/latest')
  .then((r) => {
    if (/^v[0-9.]+$/.test(r.tag_name)) $('#ver').textContent = 'Версия ' + r.tag_name.slice(1)
  })
  .catch(() => {})
get('/issues?state=open&per_page=100&sort=created&direction=desc')
  .then((rows) => {
    const ideas = rows
      .filter(
        (r) =>
          !r.pull_request &&
          Number.isSafeInteger(r.number) &&
          (/^\[Идея\]/i.test(r.title) || r.labels?.some((l) => l.name === 'enhancement')),
      )
      .slice(0, 3)
    if (!ideas.length) {
      $('#issues p').textContent = 'Открытых предложений пока нет. Поделитесь первой идеей.'
      return
    }
    $('#issues').replaceChildren(
      ...ideas.map((r) => {
        const link = document.createElement('a')
        link.href = 'https://github.com/ArtemLapys/sverka-desktop/issues/' + r.number
        link.textContent = '#' + r.number + ' · ' + r.title.replace(/^\[Идея\]\s*/i, '')
        return link
      }),
    )
  })
  .catch(() => {
    $('#issues p').textContent = 'Список предложений доступен на GitHub.'
  })
