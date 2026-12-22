import { mkdirSync, copyFileSync } from 'node:fs'
const root = '.cache/pages/'
mkdirSync(root + 'images', { recursive: true })
mkdirSync(root + 'fonts', { recursive: true })
for (const file of ['index.html', 'app.js', 'style.css', 'sitemap.xml', 'robots.txt'])
  copyFileSync('site/' + file, root + file)
for (const name of ['home', 'dark', 'review', 'confirmed', 'results', 'update'])
  copyFileSync('docs/images/' + name + '.png', root + 'images/' + name + '.png')
for (const name of ['results', 'review', 'confirmed', 'update']) {
  const file = 'images/' + name + '-dark.png'
  copyFileSync('site/' + file, root + file)
}
copyFileSync('assets/logo.svg', root + 'logo.svg')
for (const file of ['onest-cyrillic-wght-normal.woff2', 'onest-latin-wght-normal.woff2', 'OFL.txt'])
  copyFileSync('site/fonts/' + file, root + 'fonts/' + file)
