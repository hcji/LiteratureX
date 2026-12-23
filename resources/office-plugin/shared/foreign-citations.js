(function (root, factory) {
  var api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  if (root) root.LXForeignCitations = api
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict'

  function decodeXml(value) {
    return String(value == null ? '' : value)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&#x([0-9a-f]+);/gi, function (_match, hex) {
        return String.fromCodePoint(parseInt(hex, 16))
      })
      .replace(/&#(\d+);/g, function (_match, dec) {
        return String.fromCodePoint(parseInt(dec, 10))
      })
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  }

  function stripTags(value) {
    return decodeXml(String(value || '').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim()
  }

  function xmlTag(xml, tag) {
    var pattern = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i')
    var match = pattern.exec(xml)
    return match ? stripTags(match[1]) : ''
  }

  function xmlRawTag(xml, tag) {
    var pattern = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i')
    var match = pattern.exec(xml)
    return match ? match[1] : ''
  }

  function extractJsonObject(text, fromIndex) {
    var start = String(text || '').indexOf('{', Math.max(0, fromIndex || 0))
    if (start < 0) return null
    var depth = 0
    var inString = false
    var escaped = false
    for (var i = start; i < text.length; i += 1) {
      var ch = text.charAt(i)
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) return text.slice(start, i + 1)
      }
    }
    return null
  }

  function parseJsonObject(text, fromIndex) {
    var json = extractJsonObject(text, fromIndex)
    if (!json) return null
    try {
      var parsed = JSON.parse(json)
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch (error) {
      return null
    }
  }

  function usableCslItem(item) {
    if (!item || typeof item !== 'object') return false
    return Boolean(
      (typeof item.title === 'string' && item.title.trim()) ||
        (typeof item.DOI === 'string' && item.DOI.trim()) ||
        (typeof item.doi === 'string' && item.doi.trim())
    )
  }

  function extractCslItems(payload) {
    var citations = Array.isArray(payload && payload.citationItems) ? payload.citationItems : []
    var items = []
    for (var i = 0; i < citations.length; i += 1) {
      var entry = citations[i]
      if (!entry || typeof entry !== 'object') continue
      var candidate = entry.itemData && typeof entry.itemData === 'object' ? entry.itemData : entry
      if (usableCslItem(candidate)) items.push(candidate)
    }
    return items
  }

  function endNoteAuthor(raw) {
    var value = stripTags(raw)
    if (!value) return null
    var comma = value.indexOf(',')
    if (comma > 0) {
      return {
        family: value.slice(0, comma).trim(),
        given: value.slice(comma + 1).trim()
      }
    }
    if (/[\u3400-\u9fff]/.test(value)) return { literal: value }
    var parts = value.split(/\s+/)
    if (parts.length > 1) {
      return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') }
    }
    return { literal: value }
  }

  function endNoteRecordToCsl(xml) {
    var title = xmlTag(xml, 'title')
    var journal = xmlTag(xml, 'secondary-title')
    var doi = xmlTag(xml, 'electronic-resource-num')
    if (!title && !doi) return null
    var authorsBlock = xmlRawTag(xml, 'authors')
    var authors = []
    var authorRe = /<author\b[^>]*>([\s\S]*?)<\/author>/gi
    var match
    while ((match = authorRe.exec(authorsBlock))) {
      var author = endNoteAuthor(match[1])
      if (author) authors.push(author)
    }
    var year = parseInt(xmlTag(xml, 'year'), 10)
    var dateParts = Number.isFinite(year) ? [[year]] : undefined
    var item = {
      type: journal ? 'article-journal' : 'document',
      title: title || doi,
      author: authors,
      'container-title': journal || undefined,
      volume: xmlTag(xml, 'volume') || undefined,
      issue: xmlTag(xml, 'number') || undefined,
      page: xmlTag(xml, 'pages') || undefined,
      DOI: doi || undefined,
      publisher: xmlTag(xml, 'publisher') || undefined,
      abstract: xmlTag(xml, 'abstract') || undefined,
      URL: xmlTag(xml, 'url') || undefined,
      issued: dateParts ? { 'date-parts': dateParts } : undefined
    }
    return item
  }

  function parseEndNote(code) {
    if (!/<record\b|<EndNote\b/i.test(code)) return null
    var records = []
    var recordRe = /<record\b[^>]*>([\s\S]*?)<\/record>/gi
    var match
    while ((match = recordRe.exec(code))) records.push(match[1])
    if (!records.length) {
      var citeRe = /<Cite\b[^>]*>([\s\S]*?)<\/Cite>/gi
      while ((match = citeRe.exec(code))) records.push(match[1])
    }
    var items = []
    for (var i = 0; i < records.length; i += 1) {
      var item = endNoteRecordToCsl(records[i])
      if (item) items.push(item)
    }
    return items.length ? items : null
  }

  function parseFieldCode(code) {
    var text = String(code == null ? '' : code).trim()
    if (text.charAt(0) === '{' && text.charAt(text.length - 1) === '}') {
      text = text.slice(1, -1).trim()
    }
    if (!text) return null
    if (/^(?:ADDIN\s+)?ZOTERO_BIBL\b/i.test(text)) {
      return { kind: 'bibliography', source: 'Zotero', items: [] }
    }
    if (/^(?:ADDIN\s+)?EN\.(?:REFLIST|BIBLIOGRAPHY)\b/i.test(text)) {
      return { kind: 'bibliography', source: 'EndNote', items: [] }
    }
    if (/\bCSL_BIBLIOGRAPHY\b/i.test(text) && !/\bCSL_CITATION\b/i.test(text)) {
      return {
        kind: 'bibliography',
        source: /mendeley/i.test(text) ? 'Mendeley' : 'CSL',
        items: []
      }
    }
    if (/^(?:ADDIN\s+)?EN\.CITE\b/i.test(text)) {
      var endNoteItems = parseEndNote(text)
      return endNoteItems ? { kind: 'citation', source: 'EndNote', items: endNoteItems } : null
    }
    var cslMarker = /\bCSL_CITATION\b/i.exec(text)
    if (cslMarker) {
      var payload = parseJsonObject(text, cslMarker.index + cslMarker[0].length)
      if (!payload) return null
      var items = extractCslItems(payload)
      if (!items.length) return null
      var source = /\bZOTERO_ITEM\b/i.test(text)
        ? 'Zotero'
        : /mendeley/i.test(text)
          ? 'Mendeley'
          : 'CSL'
      return { kind: 'citation', source: source, items: items }
    }
    return null
  }

  function cslYear(item) {
    if (!item || typeof item !== 'object') return ''
    var keys = ['issued', 'published-print', 'published-online', 'original-date']
    for (var i = 0; i < keys.length; i += 1) {
      var value = item[keys[i]]
      if (!value || typeof value !== 'object') continue
      var parts = value['date-parts']
      if (Array.isArray(parts) && Array.isArray(parts[0]) && parts[0].length) {
        var year = parseInt(parts[0][0], 10)
        if (Number.isFinite(year)) return String(year)
      }
      if (typeof value.raw === 'string') {
        var rawMatch = value.raw.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/)
        if (rawMatch) return rawMatch[1]
      }
    }
    if (item.year != null) {
      var direct = parseInt(item.year, 10)
      if (Number.isFinite(direct)) return String(direct)
    }
    return ''
  }

  function normalizeKeyDoi(value) {
    return String(value || '')
      .trim()
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
      .replace(/^doi:\s*/i, '')
      .toLowerCase()
  }

  function itemKey(item) {
    if (!item || typeof item !== 'object') return ''
    var doi = normalizeKeyDoi(item.DOI || item.doi)
    if (doi) return 'doi:' + doi
    var title = String(item.title || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
    if (!title) return ''
    return 'title:' + title + '|' + cslYear(item)
  }

  function parsedList(fields) {
    var list = []
    if (!Array.isArray(fields)) return list
    for (var i = 0; i < fields.length; i += 1) {
      var entry = fields[i]
      var parsed = entry && entry.parsed ? entry.parsed : entry
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed.kind === 'citation' || parsed.kind === 'bibliography')
      ) {
        list.push(parsed)
      }
    }
    return list
  }

  function summarizeFields(fields) {
    var list = parsedList(fields)
    var sources = []
    var keys = []
    var seen = {}
    var citationCount = 0
    var bibliographyCount = 0
    for (var i = 0; i < list.length; i += 1) {
      var parsed = list[i]
      if (parsed.source && sources.indexOf(parsed.source) < 0) sources.push(parsed.source)
      if (parsed.kind === 'bibliography') {
        bibliographyCount += 1
        continue
      }
      citationCount += 1
      var items = Array.isArray(parsed.items) ? parsed.items : []
      for (var j = 0; j < items.length; j += 1) {
        var key = itemKey(items[j])
        if (key && !seen[key]) {
          seen[key] = true
          keys.push(key)
        }
      }
    }
    return {
      citationCount: citationCount,
      bibliographyCount: bibliographyCount,
      itemCount: keys.length,
      keys: keys,
      sources: sources,
      total: citationCount + bibliographyCount
    }
  }

  function collectImportItems(fields) {
    var list = parsedList(fields)
    var seen = {}
    var items = []
    for (var i = 0; i < list.length; i += 1) {
      var parsed = list[i]
      if (parsed.kind !== 'citation') continue
      var citations = Array.isArray(parsed.items) ? parsed.items : []
      for (var j = 0; j < citations.length; j += 1) {
        var item = citations[j]
        var key = itemKey(item)
        if (!key || seen[key]) continue
        seen[key] = true
        items.push({ ref: key, item: item })
      }
    }
    return items
  }

  function resolveFieldItemIds(parsed, refToId) {
    var ids = []
    if (!parsed || parsed.kind !== 'citation' || !Array.isArray(parsed.items)) return ids
    var mapping = refToId && typeof refToId === 'object' ? refToId : {}
    for (var i = 0; i < parsed.items.length; i += 1) {
      var id = mapping[itemKey(parsed.items[i])]
      if (id && ids.indexOf(id) < 0) ids.push(id)
    }
    return ids
  }

  function xmlEscape(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  }

  function attrByLocalName(tag, local) {
    var pattern = new RegExp('(?:^|\\s)(?:[\\w.-]+:)?' + local + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')')
    var match = pattern.exec(tag)
    if (!match) return ''
    return decodeXml(match[1] != null ? match[1] : match[2])
  }

  function extractRunProps(token) {
    var match = /<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/.exec(token)
    return match ? match[0] : ''
  }

  function scanOoxmlFields(xml) {
    var source = String(xml || '')
    var tokenRe = /<w:fldSimple\b[^>]*?(?:\/>|>[\s\S]*?<\/w:fldSimple>)|<w:r\b[^>]*?(?:\/>|>[\s\S]*?<\/w:r>)/g
    var fields = []
    var stack = []
    var match
    while ((match = tokenRe.exec(source))) {
      var token = match[0]
      var start = match.index
      var end = start + token.length
      if (/^<w:fldSimple\b/i.test(token)) {
        var instr = attrByLocalName(token, 'instr')
        var parsedSimple = parseFieldCode(instr)
        if (parsedSimple) {
          var simpleInner = ''
          if (!/\/>\s*$/i.test(token)) {
            var openEnd = token.indexOf('>')
            var closeStart = token.lastIndexOf('</w:fldSimple>')
            if (openEnd >= 0 && closeStart > openEnd) {
              simpleInner = token.slice(openEnd + 1, closeStart)
            }
          }
          fields.push({
            start: start,
            end: end,
            code: instr,
            parsed: parsedSimple,
            rPr: '',
            unwrapped: simpleInner
          })
        }
        continue
      }
      if (/^<w:r\b[^>]*\/>$/i.test(token)) continue
      var fldMatch = /<w:fldChar\b[^>]*>/.exec(token)
      var fldType = fldMatch ? attrByLocalName(fldMatch[0], 'fldCharType').toLowerCase() : ''
      var instrText = ''
      var instrRe = /<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g
      var instrMatch
      while ((instrMatch = instrRe.exec(token))) instrText += decodeXml(instrMatch[1])
      var top = stack.length ? stack[stack.length - 1] : null
      if (fldType === 'begin') {
        stack.push({
          start: start,
          end: end,
          instr: instrText,
          rPr: extractRunProps(token),
          resultStart: null
        })
        continue
      }
      if (top) {
        if (instrText) top.instr += instrText
        top.end = end
      }
      if (fldType === 'separate') {
        if (top) top.resultStart = end
        continue
      }
      if (fldType === 'end') {
        var frame = stack.pop()
        if (frame) {
          frame.end = end
          var parsed = parseFieldCode(frame.instr)
          if (parsed) {
            var unwrapped = ''
            if (frame.resultStart != null && start > frame.resultStart) {
              unwrapped = source.slice(frame.resultStart, start)
            }
            fields.push({
              start: frame.start,
              end: frame.end,
              code: frame.instr,
              parsed: parsed,
              rPr: frame.rPr,
              unwrapped: unwrapped
            })
          }
        }
        if (stack.length) stack[stack.length - 1].end = end
      }
    }
    fields.sort(function (a, b) {
      return a.start - b.start
    })
    return fields
  }

  function scanWordOoxml(xml) {
    var fields = scanOoxmlFields(xml)
    return fields.map(function (field) {
      return { code: field.code, parsed: field.parsed }
    })
  }

  function wordRunXml(text, rPr) {
    var value = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
    var lines = value.split('\n')
    var chunks = []
    for (var i = 0; i < lines.length; i += 1) {
      if (i > 0) chunks.push('<w:br/>')
      chunks.push('<w:t xml:space="preserve">' + xmlEscape(lines[i]) + '</w:t>')
    }
    return '<w:r>' + (rPr || '') + chunks.join('') + '</w:r>'
  }

  function rewriteWordOoxml(xml, replacements) {
    var source = String(xml || '')
    var fields = scanOoxmlFields(source)
    var output = ''
    var cursor = 0
    var counts = { citations: 0, bibliographies: 0 }
    for (var i = 0; i < fields.length; i += 1) {
      var field = fields[i]
      var replacement = replacements && i < replacements.length ? replacements[i] : null
      if (!replacement) continue
      if (field.start < cursor) continue
      var text = replacement.text == null ? '' : replacement.text
      output += source.slice(cursor, field.start) + wordRunXml(text, field.rPr)
      cursor = field.end
      if (replacement.kind === 'bibliography') counts.bibliographies += 1
      else counts.citations += 1
    }
    output += source.slice(cursor)
    return { xml: output, citations: counts.citations, bibliographies: counts.bibliographies }
  }

  function unwrapWordOoxml(xml) {
    var source = String(xml || '')
    var fields = scanOoxmlFields(source)
    var output = ''
    var cursor = 0
    var counts = { citations: 0, bibliographies: 0 }
    for (var i = 0; i < fields.length; i += 1) {
      var field = fields[i]
      if (field.start < cursor) continue
      var replacement = typeof field.unwrapped === 'string' ? field.unwrapped : ''
      output += source.slice(cursor, field.start) + replacement
      cursor = field.end
      if (field.parsed.kind === 'bibliography') counts.bibliographies += 1
      else counts.citations += 1
    }
    output += source.slice(cursor)
    return { xml: output, citations: counts.citations, bibliographies: counts.bibliographies }
  }

  return {
    parseFieldCode: parseFieldCode,
    itemKey: itemKey,
    cslYear: cslYear,
    extractJsonObject: extractJsonObject,
    summarizeFields: summarizeFields,
    collectImportItems: collectImportItems,
    resolveFieldItemIds: resolveFieldItemIds,
    scanWordOoxml: scanWordOoxml,
    rewriteWordOoxml: rewriteWordOoxml,
    unwrapWordOoxml: unwrapWordOoxml
  }
})
