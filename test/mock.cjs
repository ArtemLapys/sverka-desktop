// Никогда не загружается поставляемым приложением.
const registry = require('../demo/registry.json')
const norm = (s) =>
  s
    .toUpperCase()
    .replace(/Ё/g, 'Е')
    .replace(/[^\p{L}\d+&]+/gu, ' ')
    .trim()
function response(url, body) {
  const { query, kpp } = body
  if (query === '7707083893') return { suggestions: [{ data: { inn: query } }] }
  const key = norm(query)
  const words = key.split(' ').filter((w) => w.length >= 5)
  const hits = registry.entities.filter((c) =>
    url.includes('findById')
      ? (c.inn === query || c.ogrn === query) && (kpp ? c.branch === 'BRANCH' : c.branch !== 'BRANCH')
      : [...c.names, ...c.bare].some(
          (name) => norm(name).includes(key) || words.some((w) => norm(name).split(' ').includes(w)),
        ),
  )
  return {
    suggestions: hits.map((c) => ({
      value: c.label,
      data: {
        inn: c.inn,
        ogrn: c.ogrn,
        name: {
          short_with_opf: c.label,
          short: c.bare[0],
          full: registry.aliases.find((a) => a.ogrn === c.ogrn)?.alias,
        },
        branch_type: c.branch,
        type: c.type,
        state: { status: c.status },
        address: { data: { city: c.place } },
        okved: '62.01',
        okved_type: '2014',
      },
    })),
  }
}
module.exports = { response }
