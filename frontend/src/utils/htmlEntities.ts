const named = new Map(Object.entries({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·',
  copy: '©', reg: '®', trade: '™', deg: '°', euro: '€', pound: '£',
  agrave: 'à', egrave: 'è', igrave: 'ì', ograve: 'ò', ugrave: 'ù',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  acirc: 'â', ecirc: 'ê', icirc: 'î', ocirc: 'ô', ucirc: 'û',
  atilde: 'ã', otilde: 'õ', auml: 'ä', euml: 'ë', iuml: 'ï', ouml: 'ö', uuml: 'ü',
  ntilde: 'ñ', ccedil: 'ç',
}))
for (const name of [...named.keys()]) {
  const letter = named.get(name)!
  if (letter !== letter.toUpperCase()) named.set(name[0].toUpperCase() + name.slice(1), letter.toUpperCase())
}
for (const name of ['amp', 'lt', 'gt', 'quot']) named.set(name.toUpperCase(), named.get(name)!)

// HTML numeric references in this range use legacy Windows-1252 substitutions.
const legacyCharacters = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'

export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#(?:[0-9]+|[xX][0-9a-fA-F]+)|[a-zA-Z][a-zA-Z0-9]*);/g, (entity, reference: string) => {
    if (!reference.startsWith('#')) return named.get(reference) ?? entity
    const hex = reference[1].toLowerCase() === 'x'
    const point = Number.parseInt(reference.slice(hex ? 2 : 1), hex ? 16 : 10)
    if (point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return entity
    if (point >= 0x80 && point <= 0x9f) return legacyCharacters[point - 0x80]
    return String.fromCodePoint(point)
  })
}
