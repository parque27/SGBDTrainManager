import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { decodeHtmlEntities } from '../src/utils/htmlEntities.ts'

test('decodes common named punctuation and accented letters', () => {
  assert.equal(decodeHtmlEntities('&laquo;M&oacute;ra&nbsp;d&apos;Ebre&raquo; &amp; &Egrave; &quot;R15&quot;'),
    '«Móra\u00a0d\'Ebre» & È "R15"')
})

test('decodes decimal, hexadecimal and legacy Windows-1252 references found in announcements', () => {
  assert.equal(decodeHtmlEntities('l&#146;SNCF &#39; &#x2019; &#X00E9; 09.&#8203;11 &#x1F686;'),
    "l’SNCF ' ’ é 09.\u200b11 🚆")
})

test('preserves correctly encoded text, lines, identifiers, empty input and malformed entities', () => {
  const original = 'Barcelona-Sants · línia R1\nrenfe:123@2026-11-05 · La circulació continua 🚆'
  assert.equal(decodeHtmlEntities(original), original)
  assert.equal(decodeHtmlEntities(''), '')
  const malformed = '&unknown; &constructor; &#xzz; &#; &#0; &#xD800; &#1114112; &amp without semicolon'
  assert.equal(decodeHtmlEntities(malformed), malformed)
  assert.equal(decodeHtmlEntities('&amp;lt;'), '&lt;')
})

test('React escapes decoded and literal markup and leaves URLs as inert text', () => {
  const text = '&lt;img src=x onerror=alert(1)&gt;\n<script>alert(2)</script> javascript:alert(3)'
  const markup = renderToStaticMarkup(createElement('p', null, decodeHtmlEntities(text)))
  assert.equal(markup, '<p>&lt;img src=x onerror=alert(1)&gt;\n&lt;script&gt;alert(2)&lt;/script&gt; javascript:alert(3)</p>')
})
