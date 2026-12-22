const { app, dialog } = require('electron')
const { Readable } = require('node:stream')
const { EventEmitter } = require('node:events')
const https = require('node:https')
const path = require('node:path')
const { response } = require('./mock.cjs')
const root = process.env.SVERKA_TEST
if (!root) throw Error('Missing test directory')
delete process.env.DADATA_API_KEY
app.setPath('userData', root)
app.getVersion = () => require('../package.json').version
require('electron').shell.openPath = async (file) => {
  if (!file.endsWith('Sverka-Guide.pdf') || !require('node:fs').existsSync(file)) return 'missing'
  global.guide = true
  return ''
}
dialog.showOpenDialog = async () => ({ filePaths: [path.join(root, 'input.xlsx')] })
dialog.showSaveDialog = async () => ({ filePath: path.join(root, 'Результат проверки.xlsx') })
global.calls = []
https.request = (url, options, cb) => {
  if (
    url === 'https://dadata.ru/api/v2/stat/daily' &&
    options.method === 'GET' &&
    options.headers.Authorization === 'Token fixture' &&
    options.headers['X-Secret'] === 'one-use'
  ) {
    const req = new EventEmitter()
    req.end = () => {
      const res = Readable.from([
        JSON.stringify({
          date: new Date(Date.now() + 10800000).toISOString().slice(0, 10),
          services: { suggestions: 30000 },
          remaining: { suggestions: 20000 },
        }),
      ])
      res.statusCode = 200
      res.headers = {}
      cb(res)
    }
    return req
  }
  if (!url.startsWith('https://suggestions.dadata.ru/') || options.headers.Authorization !== 'Token fixture')
    throw Error('Unexpected request')
  const req = new EventEmitter()
  req.end = (body) => {
    const json = JSON.parse(body)
    global.calls.push(json)
    const res = Readable.from([JSON.stringify(response(url, json))])
    res.statusCode = 200
    res.headers = {}
    cb(res)
  }
  return req
}
require('../dist/main.cjs')
