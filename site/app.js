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
  renderShots()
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
const dialog = $('#viewer'),
  walk = $('.walk'),
  steps = [...walk.querySelectorAll('button')]
let current = 0
function renderShots() {
  const path = (name) => 'images/' + name + (root.dataset.theme === 'dark' ? '-dark' : '') + '.png'
  const key = steps[current].dataset.shot
  steps.forEach((b, i) => b.setAttribute('aria-pressed', String(i === current)))
  walk.querySelectorAll('p').forEach((p, i) => (p.hidden = i !== current))
  const img = $('#step')
  img.alt = descriptions[key]
  img.src = img.parentElement.href = path(key)
  $('.demo img').src = $('.demo .zoom').href = path('results')
  if (dialog.open) {
    const source = dialog.contains(walk) ? img : $('.demo img')
    $('#viewer img').src = source.src
    $('#viewer img').alt = source.alt
    const area = $('.pan')
    const center = dialog.contains(walk) && key === 'confirmed' ? 0.81 : 0.5
    function position() {
      if (area.classList.contains('enlarged')) return
      area.scrollLeft = area.scrollWidth * center - area.clientWidth / 2
      area.scrollTop = 0
    }
    $('#viewer img').onload = position
    requestAnimationFrame(position)
  }
}
renderShots()
function chooseStep(i) {
  current = (i + steps.length) % steps.length
  renderShots()
  $('.pan').classList.remove('enlarged')
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    $(dialog.open ? '#viewer img' : '#step').animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 225 })
}
steps.forEach((tab, i) => (tab.onclick = () => chooseStep(i)))
for (const link of document.querySelectorAll('.zoom'))
  link.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || !dialog.showModal) return
    e.preventDefault()
    if (link.contains($('#step'))) $('.controls').append(walk)
    dialog.showModal()
    renderShots()
  }
dialog.onclose = () => {
  $('#review').insertBefore(walk, $('#review .zoom'))
  $('.pan').classList.remove('enlarged')
}
dialog.onkeydown = (e) => {
  if (dialog.contains(walk) && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault()
    chooseStep(current + (e.key === 'ArrowRight' ? 1 : -1))
    steps[current].focus()
  }
}
$('.close').onclick = () => dialog.close()
$('.pan img').onclick = (e) => {
  const area = $('.pan'),
    rect = e.target.getBoundingClientRect()
  const x = (e.clientX - rect.left) / rect.width,
    y = (e.clientY - rect.top) / rect.height
  if (area.classList.toggle('enlarged')) {
    area.scrollLeft = x * area.scrollWidth - area.clientWidth / 2
    area.scrollTop = y * area.scrollHeight - area.clientHeight / 2
  } else renderShots()
}
const free = $('.free button')
function price(open) {
  free.setAttribute('aria-expanded', String(open))
  const tip = $('#priceTip')
  tip.style.left =
    Math.max(12, Math.min(innerWidth - tip.offsetWidth - 12, free.getBoundingClientRect().left - 12)) -
    free.getBoundingClientRect().left +
    'px'
}
free.onpointerenter = (e) => {
  if (e.pointerType === 'mouse') price(true)
}
$('.free').onpointerleave = (e) => {
  if (e.pointerType === 'mouse') price(false)
}
free.onfocus = () => {
  if (free.matches(':focus-visible')) price(true)
}
free.onblur = () => price(false)
free.onclick = (e) => price(e.pointerType === 'mouse' || free.getAttribute('aria-expanded') !== 'true')
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') price(false)
})
document.addEventListener('click', (e) => {
  if (!e.target.closest('.free')) price(false)
})
window.addEventListener('resize', () => price(false))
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
