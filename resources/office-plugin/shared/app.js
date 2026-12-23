(function () {
  'use strict'

  var cfg = window.__LX_CONFIG__ || {}
  var KEY = 'literaturex.citationIds'
  var CITATION_KEY = 'literaturex.citations'
  var BIBLIOGRAPHY_KEY = 'literaturex.bibliography'
  var BIBLIOGRAPHY_PLAIN_KEY = 'literaturex.bibliographyPlain'
  var state = {
    items: [],
    selected: {},
    cited: [],
    citations: [],
    bibliographyBookmark: null,
    bibliographyPlain: false,
    formatId: 'public-apa',
    template: null,
    formats: [],
    publicStyleUrl: 'https://www.zotero.org/styles',
    host: 'preview',
    canInsert: false,
    loading: false,
    connected: false,
    started: false,
    foreignDetection: null,
    takeoverBusy: false,
    takeoverDismissed: false,
    cslInstallingId: null
  }
  var bookmarkSeq = 0

  var root = document.getElementById('app')
  var toastTimer = null

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function renderShell() {
    root.innerHTML =
      '<div class="lx-header">' +
      '  <div class="lx-logo">Lx</div>' +
      '  <div class="lx-brand-text">' +
      '    <div class="lx-title">LiteratureX</div>' +
      '    <div class="lx-sub">参考文献助手 / References</div>' +
      '  </div>' +
      '  <button type="button" class="lx-icon-btn" id="lx-prefs-open" title="文档首选项">⚙</button>' +
      '  <button type="button" class="lx-icon-btn" id="lx-refresh" title="刷新">↻</button>' +
      '</div>' +
      '<div class="lx-status">' +
      '  <span class="lx-dot" id="lx-dot"></span>' +
      '  <span id="lx-status-text">正在连接 LiteratureX…</span>' +
      '  <span class="lx-cited" id="lx-cited">已引用 0</span>' +
      '</div>' +
      '<div class="lx-takeover" id="lx-takeover" hidden>' +
      '  <div class="lx-takeover-body">' +
      '    <div class="lx-takeover-title" id="lx-takeover-title"></div>' +
      '    <div class="lx-takeover-desc" id="lx-takeover-desc"></div>' +
      '  </div>' +
      '  <button type="button" class="lx-btn primary lx-takeover-btn" id="lx-takeover-btn">接管引用</button>' +
      '  <button type="button" class="lx-icon-btn lx-takeover-close" id="lx-takeover-dismiss" title="忽略">×</button>' +
      '</div>' +
      '<div class="lx-toolbar">' +
      '  <input type="search" class="lx-search" id="lx-search" placeholder="搜索标题、作者、DOI…" autocomplete="off">' +
      '  <select class="lx-format" id="lx-format" title="引用格式"></select>' +
      '</div>' +
      '<div class="lx-results" id="lx-results"></div>' +
      '<div class="lx-footer">' +
      '  <div class="lx-selected" id="lx-selected">已选 0 篇</div>' +
      '  <div class="lx-actions">' +
      '    <button type="button" class="lx-btn primary" id="lx-insert" disabled>插入引用</button>' +
      '    <button type="button" class="lx-btn" id="lx-bib" disabled>参考文献表</button>' +
      '  </div>' +
      '</div>' +
      '<div class="lx-toast" id="lx-toast"></div>' +
      '<div class="lx-modal" id="lx-prefs" hidden>' +
      '  <div class="lx-modal-card">' +
      '    <div class="lx-modal-head"><strong>文档首选项</strong><button type="button" class="lx-icon-btn" id="lx-prefs-close">×</button></div>' +
      '    <div class="lx-modal-body">' +
      '      <div class="lx-section-title">引用格式</div>' +
      '      <div class="lx-format-list" id="lx-format-list"></div>' +
      '      <label class="lx-toggle"><input type="checkbox" id="lx-numbered"> 参考文献列表显示序号</label>' +
      '      <div class="lx-section-title" style="margin-top:14px">从 Zotero 样式库下载 CSL 格式</div>' +
      '      <div class="lx-row">' +
      '        <input type="search" class="lx-example lx-csl-query" id="lx-csl-query" placeholder="搜索样式名称，如 Nature Communications、APA" autocomplete="off">' +
      '        <button type="button" class="lx-btn" id="lx-csl-search">搜索</button>' +
      '      </div>' +
      '      <div class="lx-csl-results" id="lx-csl-results"></div>' +
      '      <div class="lx-analyze-status" id="lx-csl-status"></div>' +
      '      <button type="button" class="lx-link" id="lx-public-styles">在浏览器中打开 Zotero 样式库 ↗</button>' +
      '      <div class="lx-section-title" style="margin-top:14px">从示例学习格式（LLM）</div>' +
      '      <textarea class="lx-example" id="lx-example" rows="4" placeholder="粘贴一个参考文献示例，例如：Ji, H., Wang, M. Deep learning for mass spectra. J. Nat. Prod., 2024, 87(4), 1001-1012."></textarea>' +
      '      <div class="lx-row"><button type="button" class="lx-btn primary" id="lx-analyze">分析并保存格式</button><span class="lx-analyze-status" id="lx-analyze-status"></span></div>' +
      '      <div class="lx-hint">下载的 CSL 样式会出现在上方引用格式列表中，可用于引用与参考文献；示例分析会把格式保存为本地模板。</div>' +
      '    </div>' +
      '  </div>' +
      '</div>'

    document.getElementById('lx-refresh').addEventListener('click', function () {
      state.takeoverDismissed = false
      refreshStatus()
      doSearch(document.getElementById('lx-search').value)
      refreshCitations().then(function (refreshed) {
        if (refreshed) toast('引用与参考文献已刷新')
      })
      refreshForeignDetection()
    })
    document.getElementById('lx-takeover-btn').addEventListener('click', function () {
      runTakeover(false)
    })
    document.getElementById('lx-takeover-dismiss').addEventListener('click', function () {
      state.takeoverDismissed = true
      renderTakeoverBanner(null)
    })
    document.getElementById('lx-search').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') doSearch(event.target.value)
    })
    document.getElementById('lx-format').addEventListener('change', function (event) {
      selectFormat(event.target.value)
      renderResults()
    })
    document.getElementById('lx-prefs-open').addEventListener('click', openPreferences)
    document.getElementById('lx-prefs-close').addEventListener('click', closePreferences)
    document.getElementById('lx-prefs').addEventListener('click', function (event) {
      if (event.target && event.target.id === 'lx-prefs') closePreferences()
    })
    document.getElementById('lx-public-styles').addEventListener('click', function () {
      apiSend('POST', '/api/plugin/open-style-library', {})
        .then(function () {
          toast('已在浏览器中打开 Zotero 样式库')
        })
        .catch(function (error) {
          toast('无法打开样式库：' + (error && error.message ? error.message : error), true)
        })
    })
    document.getElementById('lx-csl-search').addEventListener('click', searchCslStyles)
    document.getElementById('lx-csl-query').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') searchCslStyles()
    })
    document.getElementById('lx-csl-results').addEventListener('click', function (event) {
      var target = event.target
      while (target && target !== this && !target.getAttribute) target = target.parentNode
      var styleId = target && target.getAttribute ? target.getAttribute('data-csl-install') : null
      if (styleId) installCslStyle(styleId)
    })
    document.getElementById('lx-analyze').addEventListener('click', analyzeExample)
    document.getElementById('lx-numbered').addEventListener('change', function (event) {
      if (!state.template) return
      try {
        localStorage.setItem('literaturex.numbered.' + state.template.id, event.target.checked ? '1' : '0')
      } catch (error) {
        /* localStorage may be unavailable */
      }
      state.template.numbered = event.target.checked
      refreshBibliography()
    })
    document.getElementById('lx-format-list').addEventListener('change', function (event) {
      var input = event.target
      if (!input || input.type !== 'radio') return
      selectFormat(input.value)
      renderResults()
      renderFormatList()
    })
    document.getElementById('lx-format-list').addEventListener('click', function (event) {
      var target = event.target
      while (target && target !== this && !target.getAttribute) target = target.parentNode
      var id = target && target.getAttribute ? target.getAttribute('data-delete-format') : null
      if (id) {
        event.preventDefault()
        deleteFormat(id)
      }
    })
    document.getElementById('lx-format-list').addEventListener('contextmenu', function (event) {
      var target = event.target
      while (target && target !== this && !target.getAttribute) target = target.parentNode
      var id = target && target.getAttribute ? target.getAttribute('data-format-id') : null
      if (!id) return
      event.preventDefault()
      showFormatMenu(event, id)
    })
    document.getElementById('lx-insert').addEventListener('click', insertCitation)
    document.getElementById('lx-bib').addEventListener('click', insertBibliography)
    document.getElementById('lx-results').addEventListener('change', function (event) {
      var input = event.target
      if (!input || input.type !== 'checkbox') return
      var id = input.getAttribute('data-id')
      if (!id) return
      if (input.checked) state.selected[id] = true
      else delete state.selected[id]
      updateFooter()
    })
  }

  function toast(message, isError) {
    var node = document.getElementById('lx-toast')
    if (!node) return
    node.textContent = message
    node.className = 'lx-toast show' + (isError ? ' error' : '')
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(function () {
      node.className = 'lx-toast'
    }, 2600)
  }

  function setStatus(ok, text) {
    var dot = document.getElementById('lx-dot')
    var label = document.getElementById('lx-status-text')
    if (dot) dot.className = 'lx-dot' + (ok === true ? ' ok' : ok === false ? ' err' : '')
    if (label) label.textContent = text
  }

  function apiGet(path) {
    return fetch(cfg.apiBase + path, {
      headers: { 'X-LiteratureX-Token': cfg.token || '' }
    }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return response.json()
    })
  }

  function apiSend(method, path, body) {
    return fetch(cfg.apiBase + path, {
      method: method,
      headers: {
        'X-LiteratureX-Token': cfg.token || '',
        'Content-Type': 'application/json'
      },
      body: body == null ? undefined : JSON.stringify(body)
    }).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) throw new Error((data && data.error) || 'HTTP ' + response.status)
        return data
      })
    })
  }

  function applyWordResident(enabled) {
    if (!isWordRuntime()) return
    try {
      Office.context.document.settings.set('Office.AutoShowTaskpaneWithDocument', !!enabled)
      Office.context.document.settings.saveAsync(function () {})
    } catch (error) {
      /* document settings unavailable */
    }
  }

  function refreshStatus() {
    return apiGet('/api/plugin/status')
      .then(function (data) {
        state.connected = true
        applyWordResident(data && data.resident === true)
        setStatus(true, state.host + ' · 已连接 · ' + data.count + ' 篇文献')
        return data
      })
      .catch(function () {
        state.connected = false
        setStatus(false, '未连接 · 请先启动 LiteratureX')
        return null
      })
  }

  function doSearch(query) {
    if (state.loading) return Promise.resolve()
    state.loading = true
    var results = document.getElementById('lx-results')
    if (results) results.innerHTML = '<div class="lx-empty"><span class="lx-spinner"></span>正在搜索…</div>'
    var path = '/api/plugin/search?limit=40&q=' + encodeURIComponent(query || '')
    return apiGet(path)
      .then(function (data) {
        state.items = data.items || []
        state.connected = true
        renderResults()
        setStatus(true, state.host + ' · 已连接 · ' + (data.total != null ? data.total : state.items.length) + ' 篇文献')
      })
      .catch(function () {
        state.connected = false
        state.items = []
        if (results) {
          results.innerHTML =
            '<div class="lx-empty">无法连接 LiteratureX。<br>请先启动 LiteratureX 桌面应用，然后点击右上角刷新。</div>'
        }
        setStatus(false, '未连接 · 请先启动 LiteratureX')
      })
      .then(function () {
        state.loading = false
        updateFooter()
      })
  }

  function isCslFormat(format) {
    return Boolean(format && format.source === 'csl' && format.cslStyleId)
  }

  function cslFormatByStyleId(styleId) {
    for (var i = 0; i < state.formats.length; i += 1) {
      if (state.formats[i] && state.formats[i].cslStyleId === styleId) return state.formats[i]
    }
    return null
  }

  function renderCslResults() {
    var container = document.getElementById('lx-csl-results')
    if (!container) return
    var items = state.cslSearchItems || []
    if (!items.length) {
      container.innerHTML = ''
      return
    }
    container.innerHTML = items
      .map(function (item) {
        var installed = Boolean(cslFormatByStyleId(item.styleId))
        var installing = state.cslInstallingId === item.styleId
        var formatLabel =
          item.format === 'numeric'
            ? '数字'
            : item.format === 'author-date'
              ? '作者-年份'
              : item.format === 'note'
                ? '脚注'
                : item.format || ''
        var meta = [formatLabel, (item.fields || []).slice(0, 2).join(' / '), item.styleId]
          .filter(Boolean)
          .join(' · ')
        return (
          '<div class="lx-csl-item">' +
          '<div class="lx-csl-item-body">' +
          '<div class="lx-csl-item-title">' +
          escapeHtml(item.title) +
          '</div>' +
          '<div class="lx-csl-item-meta">' +
          escapeHtml(meta) +
          '</div>' +
          '</div>' +
          '<button type="button" class="lx-btn' +
          (installed ? '' : ' primary') +
          ' lx-csl-install-btn" data-csl-install="' +
          escapeHtml(item.styleId) +
          '"' +
          (installed || state.cslInstallingId ? ' disabled' : '') +
          '>' +
          (installing ? '下载中…' : installed ? '已安装' : '下载') +
          '</button>' +
          '</div>'
        )
      })
      .join('')
  }

  function searchCslStyles() {
    var input = document.getElementById('lx-csl-query')
    var query = input ? input.value.trim() : ''
    if (!query) {
      toast('请输入 CSL 样式名称', true)
      return
    }
    var status = document.getElementById('lx-csl-status')
    var container = document.getElementById('lx-csl-results')
    if (status) status.textContent = '正在联网搜索 Zotero 样式库…'
    if (container) container.innerHTML = ''
    state.cslSearchItems = []
    apiGet('/api/plugin/csl/search?q=' + encodeURIComponent(query))
      .then(function (data) {
        state.cslSearchItems = data && Array.isArray(data.items) ? data.items : []
        var total = data && typeof data.total === 'number' ? data.total : state.cslSearchItems.length
        if (status) {
          status.textContent = state.cslSearchItems.length
            ? '找到 ' +
              total +
              ' 个样式' +
              (total > state.cslSearchItems.length ? '，显示前 ' + state.cslSearchItems.length + ' 个' : '')
            : '未找到匹配的样式'
        }
        renderCslResults()
      })
      .catch(function (error) {
        if (status) status.textContent = ''
        toast(error && error.message ? error.message : '搜索 CSL 样式失败', true)
      })
  }

  function installCslStyle(styleId) {
    if (state.cslInstallingId) return
    state.cslInstallingId = styleId
    renderCslResults()
    var status = document.getElementById('lx-csl-status')
    if (status) status.textContent = '正在下载并解析样式…'
    apiSend('POST', '/api/plugin/csl/install', { styleId: styleId })
      .then(function (data) {
        return loadFormats().then(function () {
          var format = data && data.format ? data.format : cslFormatByStyleId(styleId)
          if (format && format.id) selectFormat(format.id)
          renderResults()
          renderFormatList()
          if (status) status.textContent = '已下载并启用：' + (format ? format.name : styleId)
          toast('已下载并启用 CSL 样式' + (format ? '：' + format.name : ''))
        })
      })
      .catch(function (error) {
        if (status) status.textContent = ''
        toast(error && error.message ? error.message : '下载 CSL 样式失败', true)
      })
      .then(function () {
        state.cslInstallingId = null
        renderCslResults()
      })
  }

  function familyName(name) {
    var value = String(name || '').trim()
    if (!value) return ''
    if (value.indexOf(',') >= 0) return value.split(',')[0].trim()
    var parts = value.split(/\s+/)
    return parts.length > 1 ? parts[parts.length - 1] : value
  }

  function authorYear(ref) {
    var authors = ref.authors || []
    var first = authors.length ? familyName(authors[0]) : 'Anon'
    return first + (authors.length > 1 ? ' et al.' : '') + ', ' + (ref.year || 'n.d.')
  }

  function renderResults() {
    var container = document.getElementById('lx-results')
    if (!container) return
    if (!state.items.length) {
      container.innerHTML = '<div class="lx-empty">没有找到文献。<br>试试更短的关键词，或先在 LiteratureX 中导入 PDF。</div>'
      return
    }
    container.innerHTML = state.items
      .map(function (ref) {
        var authors = (ref.authors || []).slice(0, 3).join(', ')
        if ((ref.authors || []).length > 3) authors += ' et al.'
        var meta = [authors, ref.journalTitle, ref.year].filter(Boolean).join(' · ')
        var preview = isCslFormat(state.template)
          ? 'CSL · ' + (state.template.name || '')
          : formatTemplate(state.template ? state.template.inText : '[{index}]', ref, 1)
        var checked = state.selected[ref.id] ? ' checked' : ''
        return (
          '<div class="lx-item">' +
          '<input type="checkbox" data-id="' + escapeHtml(ref.id) + '"' + checked + '>' +
          '<div class="lx-item-body">' +
          '<div class="lx-item-title">' + escapeHtml(ref.title) + '</div>' +
          '<div class="lx-item-meta">' + escapeHtml(meta || '—') + '</div>' +
          '<div class="lx-item-cite" title="' + escapeHtml(preview) + '">' + escapeHtml(preview) + '</div>' +
          '</div>' +
          '</div>'
        )
      })
      .join('')
    updateFooter()
  }

  function selectedIds() {
    return Object.keys(state.selected).filter(function (id) {
      return state.selected[id]
    })
  }

  function updateFooter() {
    var count = selectedIds().length
    var selectedLabel = document.getElementById('lx-selected')
    var citedLabel = document.getElementById('lx-cited')
    var insertButton = document.getElementById('lx-insert')
    var bibButton = document.getElementById('lx-bib')
    if (selectedLabel) selectedLabel.textContent = '已选 ' + count + ' 篇'
    if (citedLabel) citedLabel.textContent = '已引用 ' + state.cited.length
    if (insertButton) insertButton.disabled = !state.canInsert || count === 0
    if (bibButton) bibButton.disabled = !state.canInsert || (count === 0 && state.cited.length === 0)
  }

  function foreignLib() {
    return window.LXForeignCitations || null
  }

  function parseForeignFieldCode(code) {
    var lib = foreignLib()
    if (!lib || typeof lib.parseFieldCode !== 'function') return null
    try {
      return lib.parseFieldCode(code)
    } catch (error) {
      return null
    }
  }

  function summarizeForeignEntries(entries) {
    var lib = foreignLib()
    if (!lib || typeof lib.summarizeFields !== 'function') return null
    try {
      return lib.summarizeFields(entries)
    } catch (error) {
      return null
    }
  }

  function newBookmarkName(prefix) {
    bookmarkSeq += 1
    return prefix + Date.now() + '_' + bookmarkSeq
  }

  function wpsFieldBounds(field) {
    try {
      var code = field.Code
      var result = field.Result
      var start = code ? Number(code.Start) : NaN
      var end = result ? Number(result.End) : NaN
      if (!isFinite(start)) return null
      if (!isFinite(end) || end < start) end = code ? Number(code.End) : NaN
      if (!isFinite(end) || end < start) return null
      return { start: start, end: end }
    } catch (error) {
      return null
    }
  }

  function wpsReadForeignFields() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return []
    var count = 0
    try {
      count = Number(doc.Fields.Count) || 0
    } catch (error) {
      return []
    }
    var entries = []
    for (var i = 1; i <= count; i += 1) {
      var field = null
      try {
        field = doc.Fields.Item(i)
      } catch (error) {
        continue
      }
      if (!field) continue
      var code = ''
      try {
        if (field.Code && field.Code.Text != null) code = String(field.Code.Text)
        else if (field.Code != null) code = String(field.Code)
      } catch (error) {
        continue
      }
      var parsed = parseForeignFieldCode(code)
      if (!parsed) continue
      var bounds = wpsFieldBounds(field)
      if (!bounds) continue
      entries.push({
        code: code,
        parsed: parsed,
        start: bounds.start,
        end: bounds.end,
        fieldIndex: i
      })
    }
    entries.sort(function (a, b) {
      return a.start - b.start
    })
    return entries
  }

  function wordReadForeignDocument() {
    if (!isWordRuntime()) return Promise.resolve(null)
    return Word.run(function (context) {
      var ooxml = context.document.body.getOoxml()
      return context.sync().then(function () {
        var lib = foreignLib()
        if (!lib || typeof lib.scanWordOoxml !== 'function') return null
        var xml = ooxml && typeof ooxml.value === 'string' ? ooxml.value : ''
        return { ooxml: xml, entries: lib.scanWordOoxml(xml) }
      })
    }).catch(function () {
      return null
    })
  }

  function wordReadForeignFields() {
    return wordReadForeignDocument().then(function (document) {
      return document ? document.entries : null
    })
  }

  function detectForeignCitations() {
    if (isWordRuntime()) {
      return wordReadForeignFields().then(function (entries) {
        return entries ? summarizeForeignEntries(entries) : null
      })
    }
    var app = getWpsApp()
    if (app && app.ActiveDocument) {
      return Promise.resolve(summarizeForeignEntries(wpsReadForeignFields()))
    }
    return Promise.resolve(null)
  }

  function renderTakeoverBanner(detection) {
    var banner = document.getElementById('lx-takeover')
    if (!banner) return
    var actionable = detection && detection.citationCount > 0 && !state.takeoverDismissed
    if (!actionable) {
      banner.hidden = true
      return
    }
    var title = document.getElementById('lx-takeover-title')
    var desc = document.getElementById('lx-takeover-desc')
    var button = document.getElementById('lx-takeover-btn')
    var sources =
      detection.sources && detection.sources.length ? detection.sources.join(' / ') : '其他软件'
    var parts = []
    if (detection.citationCount) parts.push(detection.citationCount + ' 处引用')
    if (detection.bibliographyCount) parts.push(detection.bibliographyCount + ' 个参考文献表')
    if (title) title.textContent = '检测到 ' + sources + ' 的 ' + parts.join('、')
    if (desc) {
      desc.textContent =
        '涉及 ' + detection.itemCount + ' 篇文献，可导入文库并转换为 LiteratureX 引用'
    }
    if (button) {
      button.disabled = !!state.takeoverBusy
      button.textContent = state.takeoverBusy ? '接管中…' : '接管引用'
    }
    banner.hidden = false
  }

  function refreshForeignDetection() {
    return detectForeignCitations()
      .then(function (detection) {
        state.foreignDetection = detection
        renderTakeoverBanner(detection)
        return detection
      })
      .catch(function () {
        state.foreignDetection = null
        renderTakeoverBanner(null)
        return null
      })
  }

  function importForeignEntries(entries) {
    var lib = foreignLib()
    if (!lib || typeof lib.collectImportItems !== 'function') {
      return Promise.reject(new Error('引用解析组件未加载'))
    }
    var items = lib.collectImportItems(entries)
    if (!items.length) return Promise.reject(new Error('未找到可导入的文献信息'))
    return apiSend('POST', '/api/plugin/references/import', { items: items }).then(function (response) {
      var refToId = {}
      var results = response && Array.isArray(response.items) ? response.items : []
      results.forEach(function (item) {
        if (item && item.ref && item.articleId) refToId[item.ref] = item.articleId
      })
      if (!Object.keys(refToId).length) throw new Error('未能导入引用对应的文献')
      return { response: response, refToId: refToId }
    })
  }

  function buildCitationPlan(entries, refToId, existingCited) {
    var lib = foreignLib()
    var ordered = (existingCited || []).slice()
    var plans = []
    entries.forEach(function (entry) {
      var parsed = entry && entry.parsed
      if (!parsed) return
      if (parsed.kind === 'bibliography') {
        plans.push({ entry: entry, kind: 'bibliography' })
        return
      }
      if (parsed.kind !== 'citation') return
      var ids = lib ? lib.resolveFieldItemIds(parsed, refToId) : []
      if (!ids.length) return
      ids.forEach(function (id) {
        if (ordered.indexOf(id) < 0) ordered.push(id)
      })
      plans.push({ entry: entry, kind: 'citation', ids: ids })
    })
    return { ordered: ordered, plans: plans }
  }

  function wpsTakeover() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return Promise.reject(new Error('没有打开的文档'))
    var entries = wpsReadForeignFields()
    if (!entries.length) return Promise.reject(new Error('未在文档中找到可接管的外部引用'))
    return importForeignEntries(entries).then(function (imported) {
      var planData = buildCitationPlan(entries, imported.refToId, state.cited)
      var hasCitation = planData.plans.some(function (plan) {
        return plan.kind === 'citation'
      })
      if (!hasCitation) throw new Error('未能将外部引用匹配到文献库')
      var descending = planData.plans.slice().sort(function (a, b) {
        return b.entry.start - a.entry.start
      })
      var newCitations = []
      var counters = { citations: 0, bibliographies: 0 }
      var editState = beginWpsEdit()
      try {
        descending.forEach(function (plan) {
          try {
            var field = doc.Fields.Item(plan.entry.fieldIndex)
            var originalText = ''
            try {
              originalText = String(field.Result.Text == null ? '' : field.Result.Text)
            } catch (error) {
              originalText = ''
            }
            var textStart = plan.entry.start > 0 ? plan.entry.start - 1 : 0
            field.Unlink()
            var bookmarkRange = doc.Range(textStart, textStart + originalText.length)
            if (plan.kind === 'citation') {
              var name = newBookmarkName('LXCITE_')
              doc.Bookmarks.Add(name, bookmarkRange)
              newCitations.push({ bookmark: name, ids: plan.ids.slice(), start: textStart })
              counters.citations += 1
            } else {
              var bibName = newBookmarkName('LXBIB_')
              doc.Bookmarks.Add(bibName, bookmarkRange)
              state.bibliographyBookmark = bibName
              state.bibliographyPlain = true
              try {
                wpsSaveBibliographyBookmark(bibName)
                wpsSaveBibliographyPlain(true)
              } catch (error) {
                /* document variables unavailable */
              }
              counters.bibliographies += 1
            }
          } catch (error) {
            /* skip a field that the host cannot rewrite */
          }
        })
      } finally {
        endWpsEdit(editState)
      }
      if (!counters.citations) {
        throw new Error('未能在文档中接管引用（文档可能已保护或引用被锁定）')
      }
      newCitations.sort(function (a, b) {
        return a.start - b.start
      })
      newCitations.forEach(function (entry) {
        state.citations.push({ bookmark: entry.bookmark, ids: entry.ids })
      })
      wpsSaveCitations(state.citations)
      state.cited = planData.ordered.slice()
      saveCited()
      updateFooter()
      return {
        citations: counters.citations,
        bibliographies: counters.bibliographies,
        created: (imported.response && imported.response.created) || 0,
        matched: (imported.response && imported.response.matched) || 0
      }
    })
  }

  function wordTakeover() {
    if (!isWordRuntime()) return Promise.reject(new Error('当前宿主不支持接管引用'))
    return wordReadForeignDocument().then(function (document) {
      if (!document) return Promise.reject(new Error('无法读取 Word 文档内容'))
      var entries = document.entries
      if (!entries.length) return Promise.reject(new Error('未在文档中找到可接管的外部引用'))
      return importForeignEntries(entries).then(function (imported) {
        var planData = buildCitationPlan(entries, imported.refToId, state.cited)
        var hasCitation = planData.plans.some(function (plan) {
          return plan.kind === 'citation'
        })
        if (!hasCitation) throw new Error('未能将外部引用匹配到文献库')
        var lib = foreignLib()
        var unwrapped =
          lib && typeof lib.unwrapWordOoxml === 'function'
            ? lib.unwrapWordOoxml(document.ooxml)
            : null
        if (!unwrapped || !unwrapped.citations) {
          throw new Error('未能在文档中接管引用')
        }
        return wordRunUntracked(function (context) {
          context.document.body.insertOoxml(unwrapped.xml, 'Replace')
          return context.sync().then(function () {
            state.cited = planData.ordered.slice()
            saveCited()
            updateFooter()
            return {
              citations: unwrapped.citations,
              bibliographies: unwrapped.bibliographies,
              created: (imported.response && imported.response.created) || 0,
              matched: (imported.response && imported.response.matched) || 0
            }
          })
        })
      })
    })
  }

  function performTakeover() {
    if (isWordRuntime()) return wordTakeover()
    if (getWpsApp()) return wpsTakeover()
    return Promise.reject(new Error('当前宿主不支持接管引用'))
  }

  function runTakeover(fromRibbon) {
    if (state.takeoverBusy) return
    state.takeoverBusy = true
    state.takeoverDismissed = false
    if (state.foreignDetection) renderTakeoverBanner(state.foreignDetection)
    detectForeignCitations()
      .then(function (detection) {
        state.foreignDetection = detection
        if (!detection || !detection.citationCount) {
          state.takeoverBusy = false
          renderTakeoverBanner(detection)
          if (fromRibbon) toast('未检测到 Zotero、EndNote 或 Mendeley 插入的引用')
          return null
        }
        renderTakeoverBanner(detection)
        return performTakeover().then(function (result) {
          state.foreignDetection = null
          state.takeoverBusy = false
          renderTakeoverBanner(null)
          updateFooter()
          var message = '已接管 ' + result.citations + ' 处引用'
          if (result.bibliographies) message += '、' + result.bibliographies + ' 个参考文献表'
          if (result.created) message += '，新增 ' + result.created + ' 篇文献'
          else if (result.matched) message += '，匹配 ' + result.matched + ' 篇已有文献'
          toast(message)
          doSearch(document.getElementById('lx-search').value)
          return result
        })
      })
      .catch(function (error) {
        state.takeoverBusy = false
        renderTakeoverBanner(state.foreignDetection)
        toast(error && error.message ? error.message : '接管失败', true)
      })
  }

  function getWpsApp() {
    if (window.Application) return window.Application
    try {
      if (window.wps && typeof window.wps.WpsApplication === 'function') return window.wps.WpsApplication()
    } catch (error) {
      return null
    }
    return null
  }

  function isWordRuntime() {
    return typeof Office !== 'undefined' && typeof Word !== 'undefined' && !!(Office.context && Office.context.document)
  }

  function wordGetCited() {
    try {
      var value = Office.context.document.settings.get(KEY)
      return value ? JSON.parse(value) : []
    } catch (error) {
      return []
    }
  }

  function wordSaveCited(ids) {
    try {
      Office.context.document.settings.set(KEY, JSON.stringify(ids))
      Office.context.document.settings.saveAsync(function () {})
    } catch (error) {
      /* document settings unavailable */
    }
  }

  function wpsGetCited() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return []
    try {
      var variable = doc.Variables.Item(KEY)
      return variable && variable.Value ? JSON.parse(variable.Value) : []
    } catch (error) {
      return []
    }
  }

  function wpsSaveCited(ids) {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return
    try {
      try {
        doc.Variables.Item(KEY).Value = JSON.stringify(ids)
      } catch (error) {
        doc.Variables.Add(KEY, JSON.stringify(ids))
      }
    } catch (error) {
      /* document variables unavailable */
    }
  }

  function wpsGetCitations() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return []
    try {
      var variable = doc.Variables.Item(CITATION_KEY)
      return variable && variable.Value ? JSON.parse(variable.Value) : []
    } catch (error) {
      return []
    }
  }

  function wpsSaveCitations(citations) {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return
    try {
      try {
        doc.Variables.Item(CITATION_KEY).Value = JSON.stringify(citations)
      } catch (error) {
        doc.Variables.Add(CITATION_KEY, JSON.stringify(citations))
      }
    } catch (error) {
      /* document variables unavailable */
    }
  }

  function wpsGetBibliographyBookmark() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return null
    try {
      var variable = doc.Variables.Item(BIBLIOGRAPHY_KEY)
      return variable && variable.Value ? variable.Value : null
    } catch (error) {
      return null
    }
  }

  function wpsSaveBibliographyBookmark(name) {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return
    try {
      try {
        doc.Variables.Item(BIBLIOGRAPHY_KEY).Value = name || ''
      } catch (error) {
        doc.Variables.Add(BIBLIOGRAPHY_KEY, name || '')
      }
    } catch (error) {
      /* document variables unavailable */
    }
  }

  function wpsGetBibliographyPlain() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return false
    try {
      var variable = doc.Variables.Item(BIBLIOGRAPHY_PLAIN_KEY)
      return Boolean(variable && variable.Value === '1')
    } catch (error) {
      return false
    }
  }

  function wpsSaveBibliographyPlain(plain) {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return
    try {
      var value = plain ? '1' : '0'
      try {
        doc.Variables.Item(BIBLIOGRAPHY_PLAIN_KEY).Value = value
      } catch (error) {
        doc.Variables.Add(BIBLIOGRAPHY_PLAIN_KEY, value)
      }
    } catch (error) {
      /* document variables unavailable */
    }
  }

  function loadCited() {
    if (isWordRuntime()) {
      state.cited = wordGetCited()
      return Promise.resolve()
    }
    if (getWpsApp()) {
      state.cited = wpsGetCited()
      if (!state.cited.length) {
        try {
          state.cited = JSON.parse(localStorage.getItem(KEY) || '[]')
        } catch (error) {
          state.cited = []
        }
      }
      updateFooter()
      return Promise.resolve()
    }
    try {
      state.cited = JSON.parse(localStorage.getItem(KEY) || '[]')
    } catch (error) {
      state.cited = []
    }
    updateFooter()
    return Promise.resolve()
  }

  function saveCited() {
    if (isWordRuntime()) {
      wordSaveCited(state.cited)
      return
    }
    if (getWpsApp()) wpsSaveCited(state.cited)
    try {
      localStorage.setItem(KEY, JSON.stringify(state.cited))
    } catch (error) {
      /* ignore */
    }
  }

  function beginWpsEdit() {
    var app = getWpsApp()
    var doc = app && app.ActiveDocument
    if (!doc) return null
    try {
      var previous = doc.TrackRevisions
      if (previous) doc.TrackRevisions = false
      return { doc: doc, previous: previous }
    } catch (error) {
      return null
    }
  }

  function endWpsEdit(state) {
    if (!state || !state.doc || !state.previous) return
    try {
      state.doc.TrackRevisions = true
    } catch (error) {
      /* restore failed; revision mode stays unchanged */
    }
  }

  function wordSupportsChangeTracking() {
    try {
      if (
        typeof Office !== 'undefined' &&
        Office.context &&
        Office.context.requirements &&
        typeof Office.context.requirements.isSetSupported === 'function'
      ) {
        return Office.context.requirements.isSetSupported('WordApi', '1.4')
      }
    } catch (error) {
      /* assume unsupported */
    }
    return true
  }

  function wordTrackingOffValue() {
    if (typeof Word !== 'undefined' && Word.ChangeTrackingMode && Word.ChangeTrackingMode.off) {
      return Word.ChangeTrackingMode.off
    }
    return 'Off'
  }

  function wordTrackingIsOn(mode) {
    if (mode == null) return false
    return mode !== wordTrackingOffValue() && String(mode).toLowerCase() !== 'off'
  }

  function wordRunUntracked(edit) {
    return Word.run(function (context) {
      var doc = context.document
      var canControl = wordSupportsChangeTracking()
      var previous = null
      var setup = Promise.resolve()
      if (canControl) {
        doc.load('changeTrackingMode')
        setup = context.sync().then(function () {
          previous = doc.changeTrackingMode
          if (wordTrackingIsOn(previous)) {
            doc.changeTrackingMode = wordTrackingOffValue()
            return context.sync()
          }
        })
      }
      return setup
        .then(function () {
          return edit(context)
        })
        .then(
          function (value) {
            if (canControl && wordTrackingIsOn(previous)) {
              doc.changeTrackingMode = previous
              return context.sync().then(function () {
                return value
              })
            }
            return value
          },
          function (error) {
            if (canControl && wordTrackingIsOn(previous)) {
              try {
                doc.changeTrackingMode = previous
                context.sync()
              } catch (restoreError) {
                /* ignore restore failure */
              }
            }
            throw error
          }
        )
    })
  }

  function insertText(text, superscript) {
    if (isWordRuntime()) {
      return wordRunUntracked(function (context) {
        var range = context.document.getSelection()
        var inserted = range.insertText(text, Word.InsertLocation.end)
        if (superscript && inserted && inserted.font) {
          try {
            inserted.font.superscript = true
          } catch (error) {
            /* superscript formatting is best effort */
          }
        }
        return context.sync()
      })
    }
    var app = getWpsApp()
    if (!app) return Promise.reject(new Error('当前宿主不支持插入'))
    if (!app.Selection) return Promise.reject(new Error('请先在文档中放置光标'))
    var editState = beginWpsEdit()
    try {
      var doc = app.ActiveDocument
      var selection = app.Selection
      var start = selection.Start
      selection.TypeText(text)
      if (superscript && doc) {
        try {
          var insertedRange = doc.Range(start, selection.End)
          insertedRange.Font.Superscript = true
        } catch (error) {
          /* superscript formatting is best effort */
        }
      }
    } finally {
      endWpsEdit(editState)
    }
    return Promise.resolve()
  }

  function insertTrackedCitation(text, ids, superscript) {
    var app = getWpsApp()
    if (!app || !app.Selection || !app.ActiveDocument) {
      return insertText(text + ' ', superscript).then(function () {
        return false
      })
    }
    try {
      var doc = app.ActiveDocument
      var selection = app.Selection
      var start = selection.Start
      var editState = beginWpsEdit()
      try {
        selection.TypeText(text)
        var end = selection.End
        var name = 'LXCITE_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
        doc.Bookmarks.Add(name, doc.Range(start, end))
        if (superscript) {
          try {
            doc.Range(start, end).Font.Superscript = true
          } catch (error) {
            /* superscript formatting is best effort */
          }
        }
        state.citations.push({ bookmark: name, ids: ids.slice() })
        wpsSaveCitations(state.citations)
        selection.TypeText(' ')
      } finally {
        endWpsEdit(editState)
      }
      return Promise.resolve(true)
    } catch (error) {
      return insertText(text + ' ', superscript).then(function () {
        return false
      })
    }
  }

  function usesNumericCitations() {
    var template = state.template ? state.template.inText : ''
    if (template.indexOf('{index}') >= 0) return true
    return Boolean(
      state.template &&
        state.template.numbered === true &&
        !/\{author\}|\{year\}/.test(template)
    )
  }

  function formatCitationGroupWithNumbers(refs, numbers) {
    var template = state.template ? state.template.inText : '[{index}]'
    var numeric = usesNumericCitations()
    if (numeric) {
      var values = refs
        .map(function (ref) {
          return numbers[ref.id]
        })
        .filter(Boolean)
      return template.replace('{index}', values.join(','))
    }
    return refs
      .map(function (ref) {
        return formatTemplate(template, ref, numbers[ref.id] || 1)
      })
      .join('; ')
  }

  function refreshCitations() {
    var app = getWpsApp()
    if (!app || !app.ActiveDocument) return Promise.resolve(false)
    var doc = app.ActiveDocument
    var mapping = {}
    state.citations.forEach(function (entry) {
      if (entry && entry.bookmark && entry.ids && entry.ids.length) mapping[entry.bookmark] = entry
    })
    var found = []
    try {
      var count = doc.Bookmarks.Count
      for (var i = 1; i <= count; i += 1) {
        var bookmark = doc.Bookmarks.Item(i)
        var name = bookmark && bookmark.Name
        if (!name || name.indexOf('LXCITE_') !== 0 || !mapping[name]) continue
        found.push({ name: name, start: bookmark.Range.Start, entry: mapping[name] })
      }
    } catch (error) {
      return Promise.resolve(false)
    }
    if (!found.length) return Promise.resolve(false)
    found.sort(function (a, b) {
      return a.start - b.start
    })
    var ids = []
    var ordered = []
    found.forEach(function (citation) {
      citation.entry.ids.forEach(function (id) {
        if (ids.indexOf(id) < 0) ids.push(id)
        if (ordered.indexOf(id) < 0) ordered.push(id)
      })
    })
    var formatting
    if (isCslFormat(state.template)) {
      formatting = apiSend('POST', '/api/plugin/csl/format', {
        styleId: state.template.cslStyleId,
        clusters: found.map(function (citation) {
          return citation.entry.ids
        }),
        orderedIds: ordered
      }).then(function (data) {
        var list = data && Array.isArray(data.citations) ? data.citations : []
        return found.map(function (citation, index) {
          var item = list[index]
          if (!item || !item.text) return null
          return { text: item.text, sup: Boolean(item.sup) }
        })
      })
    } else {
      formatting = fetchReferences(ids).then(function (refs) {
        var refById = {}
        refs.forEach(function (ref) {
          refById[ref.id] = ref
        })
        var numbers = {}
        ordered.forEach(function (id, index) {
          numbers[id] = index + 1
        })
        return found.map(function (citation) {
          var groupRefs = citation.entry.ids
            .map(function (id) {
              return refById[id]
            })
            .filter(Boolean)
          if (!groupRefs.length) return null
          return {
            text: formatCitationGroupWithNumbers(groupRefs, numbers),
            sup: null
          }
        })
      })
    }
    return formatting
      .then(function (results) {
        var editState = beginWpsEdit()
        try {
          found.forEach(function (citation, index) {
            var formatted = results[index]
            if (!formatted || !formatted.text) return
            try {
              var bookmark = doc.Bookmarks.Item(citation.name)
              if (!bookmark) return
              var start = bookmark.Range.Start
              bookmark.Range.Text = formatted.text
              if (formatted.sup != null) {
                try {
                  doc.Range(start, start + formatted.text.length).Font.Superscript =
                    formatted.sup === true
                } catch (error) {
                  /* superscript formatting is best effort */
                }
              }
              try {
                doc.Bookmarks.Item(citation.name).Delete()
              } catch (error) {
                /* bookmark may be removed by the text assignment */
              }
              doc.Bookmarks.Add(citation.name, doc.Range(start, start + formatted.text.length))
            } catch (error) {
              /* skip a citation that the host cannot rewrite */
            }
          })
        } finally {
          endWpsEdit(editState)
        }
        state.cited = ordered.slice()
        state.citations = found.map(function (citation) {
          return citation.entry
        })
        saveCited()
        wpsSaveCitations(state.citations)
        updateFooter()
        return refreshBibliography().then(function () {
          return true
        })
      })
      .catch(function () {
        return false
      })
  }

  function insertBibliographyText(entries) {
    var heading = '参考文献'
    if (isWordRuntime()) {
      return wordRunUntracked(function (context) {
        var body = context.document.body
        body.insertParagraph(heading, Word.InsertLocation.end)
        for (var i = 0; i < entries.length; i += 1) {
          body.insertParagraph(entries[i], Word.InsertLocation.end)
        }
        return context.sync()
      })
    }
    var app = getWpsApp()
    if (!app || !app.ActiveDocument) return Promise.reject(new Error('当前没有打开的文档'))
    var editState = beginWpsEdit()
    try {
      app.ActiveDocument.Content.InsertAfter('\r' + heading + '\r' + entries.join('\r'))
    } finally {
      endWpsEdit(editState)
    }
    return Promise.resolve()
  }

  function insertBibliographyTracked(entries) {
    var app = getWpsApp()
    if (!app || !app.ActiveDocument) {
      return insertBibliographyText(entries).then(function () {
        return false
      })
    }
    var doc = app.ActiveDocument
    var before = doc.Content.End
    return insertBibliographyText(entries).then(function () {
      try {
        var after = doc.Content.End
        var name = 'LXBIB_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
        doc.Bookmarks.Add(name, doc.Range(before, after))
        state.bibliographyBookmark = name
        state.bibliographyPlain = false
        wpsSaveBibliographyBookmark(name)
        wpsSaveBibliographyPlain(false)
        return true
      } catch (error) {
        return false
      }
    })
  }

  function refreshBibliography() {
    var app = getWpsApp()
    if (!app || !app.ActiveDocument) return Promise.resolve(false)
    var name = state.bibliographyBookmark || wpsGetBibliographyBookmark()
    if (!name) return Promise.resolve(false)
    var doc = app.ActiveDocument
    var bookmark = null
    try {
      bookmark = doc.Bookmarks.Item(name)
    } catch (error) {
      return Promise.resolve(false)
    }
    if (!bookmark) return Promise.resolve(false)
    var ids = state.cited.slice()
    if (!ids.length) return Promise.resolve(false)
    return getBibliographyEntriesForIds(ids)
      .then(function (entries) {
        if (!entries.length) return false
        var text = state.bibliographyPlain
          ? entries.join('\r')
          : '\r参考文献\r' + entries.join('\r')
        var start = bookmark.Range.Start
        var editState = beginWpsEdit()
        try {
          bookmark.Range.Text = text
          try {
            doc.Bookmarks.Item(name).Delete()
          } catch (error) {
            /* bookmark may be removed by the text assignment */
          }
          doc.Bookmarks.Add(name, doc.Range(start, start + text.length))
        } finally {
          endWpsEdit(editState)
        }
        state.bibliographyBookmark = name
        wpsSaveBibliographyBookmark(name)
        return true
      })
      .catch(function () {
        return false
      })
  }

  function fallbackFormats() {
    return [
      {
        id: 'public-apa',
        name: 'APA (public CSL style)',
        description: 'Template inspired by the open-source APA CSL style.',
        inText: '({author}, {year})',
        bibliography: '{authors}. ({year}). {title}. {journal}, {volume}({issue}), {pages}. {doi}',
        numbered: false,
        source: 'public'
      },
      {
        id: 'public-gbt7714',
        name: 'GB/T 7714 (public CSL style)',
        description: 'Template inspired by the open-source GB/T 7714 CSL style.',
        inText: '[{index}]',
        bibliography: '[{index}] {authors}. {title}[J]. {journal}, {year}, {volume}({issue}): {pages}.',
        numbered: true,
        source: 'public'
      },
      {
        id: 'public-nature',
        name: 'Nature (public CSL style)',
        description: 'Template inspired by the open-source Nature CSL style.',
        inText: '{index}',
        bibliography: '{index}. {authors}. {title}. {journal} {volume}, {pages} ({year}).',
        numbered: true,
        source: 'public'
      },
      {
        id: 'public-ieee',
        name: 'IEEE (public CSL style)',
        description: 'Template inspired by the open-source IEEE CSL style.',
        inText: '[{index}]',
        bibliography: '[{index}] {authors}, "{title}," {journal}, vol. {volume}, no. {issue}, pp. {pages}, {year}.',
        numbered: true,
        source: 'public'
      }
    ]
  }

  function loadFormats() {
    return apiGet('/api/plugin/formats')
      .then(function (data) {
        state.formats = data.formats && data.formats.length ? data.formats : fallbackFormats()
        state.publicStyleUrl = data.publicStyleUrl || state.publicStyleUrl
        var stored = null
        try {
          stored = localStorage.getItem('literaturex.formatId')
        } catch (error) {
          stored = null
        }
        if (stored) state.formatId = stored
        selectFormat(state.formatId, false)
        renderFormatOptions()
        renderFormatList()
      })
      .catch(function () {
        state.formats = fallbackFormats()
        selectFormat(state.formatId, false)
        renderFormatOptions()
        renderFormatList()
      })
  }

  function selectFormat(id, persist) {
    var format = null
    for (var i = 0; i < state.formats.length; i += 1) {
      if (state.formats[i].id === id) {
        format = state.formats[i]
        break
      }
    }
    if (!format) format = state.formats[0]
    if (!format) return
    state.formatId = format.id
    state.template = format
    if (persist !== false) {
      try {
        localStorage.setItem('literaturex.formatId', format.id)
      } catch (error) {
        /* ignore */
      }
    }
    var select = document.getElementById('lx-format')
    if (select) select.value = format.id
    syncNumberedCheckbox()
    if (persist !== false) refreshCitations()
  }

  function formatSourceLabel(source) {
    if (source === 'public') return '公开'
    if (source === 'custom') return '自定义'
    if (source === 'csl') return 'CSL'
    return '内置'
  }

  function renderFormatOptions() {
    var select = document.getElementById('lx-format')
    if (!select) return
    select.innerHTML = state.formats
      .map(function (format) {
        return '<option value="' + escapeHtml(format.id) + '">' + escapeHtml(format.name) + '</option>'
      })
      .join('')
    select.value = state.formatId
  }

  function renderFormatList() {
    var container = document.getElementById('lx-format-list')
    if (!container) return
    container.innerHTML = state.formats
      .map(function (format) {
        var checked = format.id === state.formatId ? ' checked' : ''
        var remove =
          format.source === 'custom' || format.source === 'csl'
            ? '<button type="button" class="lx-link danger" data-delete-format="' +
              escapeHtml(format.id) +
              '">' +
              (format.source === 'csl' ? '移除' : '删除') +
              '</button>'
            : ''
        return (
          '<label class="lx-format-item" data-format-id="' + escapeHtml(format.id) + '">' +
          '<input type="radio" name="lx-format-choice" value="' + escapeHtml(format.id) + '"' + checked + '>' +
          '<span class="lx-format-body">' +
          '<span class="lx-format-name">' + escapeHtml(format.name) + '</span>' +
          '<span class="lx-format-desc">' + escapeHtml(format.description || '') + '</span>' +
          '</span>' +
          '<span class="lx-format-source">' + formatSourceLabel(format.source) + '</span>' +
          remove +
          '</label>'
        )
      })
      .join('')
    syncNumberedCheckbox()
  }

  function openPreferences() {
    var modal = document.getElementById('lx-prefs')
    if (!modal) return
    modal.hidden = false
    if (!state.formats.length) loadFormats()
    else renderFormatList()
    var input = document.getElementById('lx-example')
    if (input) input.focus()
  }

  function closePreferences() {
    var modal = document.getElementById('lx-prefs')
    if (modal) modal.hidden = true
  }

  function analyzeExample() {
    var input = document.getElementById('lx-example')
    var button = document.getElementById('lx-analyze')
    var status = document.getElementById('lx-analyze-status')
    var example = input ? input.value.trim() : ''
    if (!example) {
      toast('请先粘贴一个引用示例', true)
      return
    }
    if (status) status.textContent = 'LLM 正在分析…'
    if (button) button.disabled = true
    var language = (navigator.language || '').toLowerCase().indexOf('zh') === 0 ? 'zh' : 'en'
    apiSend('POST', '/api/plugin/formats/analyze', { example: example, language: language })
      .then(function (data) {
        return loadFormats().then(function () {
          selectFormat(data.format.id)
          renderResults()
          renderFormatList()
          if (status) status.textContent = '已保存：' + data.format.name
          toast('格式已保存并启用')
        })
      })
      .catch(function (error) {
        if (status) status.textContent = ''
        toast(error && error.message ? error.message : '格式分析失败', true)
      })
      .then(function () {
        if (button) button.disabled = false
      })
  }

  var formatMenuKeyHandler = null

  function closeFormatMenu() {
    var menu = document.getElementById('lx-format-menu')
    if (menu && menu.parentNode) menu.parentNode.removeChild(menu)
    if (formatMenuKeyHandler) {
      document.removeEventListener('keydown', formatMenuKeyHandler)
      formatMenuKeyHandler = null
    }
  }

  function showFormatMenu(event, id) {
    closeFormatMenu()
    var format = null
    for (var i = 0; i < state.formats.length; i += 1) {
      if (state.formats[i].id === id) {
        format = state.formats[i]
        break
      }
    }
    if (!format) return
    var menu = document.createElement('div')
    menu.id = 'lx-format-menu'
    menu.className = 'lx-context-menu'
    menu.addEventListener('mousedown', function (mouseEvent) {
      mouseEvent.stopPropagation()
    })

    var useItem = document.createElement('button')
    useItem.type = 'button'
    useItem.className = 'lx-context-item'
    useItem.textContent = '使用此格式'
    useItem.addEventListener('click', function () {
      selectFormat(format.id)
      renderResults()
      renderFormatList()
      closeFormatMenu()
    })
    menu.appendChild(useItem)

    if (format.source === 'custom' || format.source === 'csl') {
      var deleteItem = document.createElement('button')
      deleteItem.type = 'button'
      deleteItem.className = 'lx-context-item danger'
      deleteItem.textContent = format.source === 'csl' ? '移除 CSL 样式' : '删除格式'
      deleteItem.addEventListener('click', function () {
        closeFormatMenu()
        deleteFormat(format.id)
      })
      menu.appendChild(deleteItem)
    }

    menu.style.left = event.clientX + 'px'
    menu.style.top = event.clientY + 'px'
    document.body.appendChild(menu)
    var rect = menu.getBoundingClientRect()
    menu.style.left = Math.max(6, Math.min(event.clientX, window.innerWidth - rect.width - 6)) + 'px'
    menu.style.top = Math.max(6, Math.min(event.clientY, window.innerHeight - rect.height - 6)) + 'px'
    formatMenuKeyHandler = function (keyEvent) {
      if (keyEvent.key === 'Escape') closeFormatMenu()
    }
    setTimeout(function () {
      document.addEventListener('mousedown', closeFormatMenu, { once: true })
      document.addEventListener('keydown', formatMenuKeyHandler)
    }, 0)
  }

  function deleteFormat(id) {
    apiSend('DELETE', '/api/plugin/formats/' + encodeURIComponent(id))
      .then(function () {
        if (state.formatId === id) state.formatId = 'public-apa'
        return loadFormats().then(function () {
          renderFormatList()
          renderResults()
          toast('格式已删除')
        })
      })
      .catch(function (error) {
        toast(error && error.message ? error.message : '删除失败', true)
      })
  }

  function formatTemplate(template, ref, index) {
    var authors = (ref.authors || []).join(', ')
    var first = ref.authors && ref.authors.length ? familyName(ref.authors[0]) : ''
    var values = {
      authors: authors,
      author: first,
      year: ref.year != null ? String(ref.year) : 'n.d.',
      title: ref.title || 'Untitled',
      journal: ref.journalTitle || '',
      volume: ref.volume || '',
      issue: ref.issue || '',
      pages: ref.pages || '',
      doi: ref.doi || '',
      url: ref.url || '',
      index: String(index)
    }
    var text = String(template || '')
    Object.keys(values).forEach(function (key) {
      text = text.split('{' + key + '}').join(values[key])
    })
    return cleanupCitation(text)
  }

  function cleanupCitation(text) {
    return String(text || '')
      .replace(/\s*\(\s*\)/g, '')
      .replace(/\bvol\.\s*,/gi, '')
      .replace(/\bno\.\s*,/gi, '')
      .replace(/\bpp\.\s*,/gi, '')
      .replace(/\s+([,.;:])/g, '$1')
      .replace(/([,;:])\s*([,.;:])/g, '$2')
      .replace(/\.\s*\./g, '.')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,;:.]+|[\s,;:.]+$/g, '')
  }

  function formatNumbered(format) {
    if (!format) return false
    var override = null
    try {
      override = localStorage.getItem('literaturex.numbered.' + format.id)
    } catch (error) {
      override = null
    }
    if (override === '1') return true
    if (override === '0') return false
    if (typeof format.numbered === 'boolean') return format.numbered
    return String(format.bibliography || '').indexOf('{index}') >= 0
  }

  function syncNumberedCheckbox() {
    var checkbox = document.getElementById('lx-numbered')
    if (!checkbox) return
    checkbox.checked = formatNumbered(state.template)
    checkbox.disabled = isCslFormat(state.template)
  }

  function formatBibliography(ref, index) {
    var template = state.template ? state.template.bibliography : fallbackFormats()[0].bibliography
    if (formatNumbered(state.template) && template.indexOf('{index}') < 0) {
      template = '[{index}] ' + template
    }
    return formatTemplate(template, ref, index)
  }

  function formatCitationGroup(refs) {
    var template = state.template ? state.template.inText : '[{index}]'
    var numeric = usesNumericCitations()
    if (numeric) {
      var numbers = refs.map(function (ref) {
        return state.cited.indexOf(ref.id) + 1
      })
      return template.replace('{index}', numbers.join(','))
    }
    return refs
      .map(function (ref, index) {
        return formatTemplate(template, ref, state.cited.indexOf(ref.id) + 1 || index + 1)
      })
      .join('; ')
  }

  function fetchReferences(ids) {
    var unique = []
    ;(ids || []).forEach(function (id) {
      if (id && unique.indexOf(id) < 0) unique.push(id)
    })
    if (!unique.length) return Promise.resolve([])
    var chunks = []
    for (var i = 0; i < unique.length; i += 100) chunks.push(unique.slice(i, i + 100))
    return Promise.all(
      chunks.map(function (chunk) {
        return apiGet('/api/plugin/references?ids=' + encodeURIComponent(chunk.join(',')))
      })
    ).then(function (responses) {
      var items = []
      responses.forEach(function (data) {
        ;(data && data.items ? data.items : []).forEach(function (item) {
          items.push(item)
        })
      })
      return items
    })
  }

  function formatCitationForState(refs, ids) {
    if (isCslFormat(state.template)) {
      return apiSend('POST', '/api/plugin/csl/format', {
        styleId: state.template.cslStyleId,
        clusters: [ids],
        orderedIds: state.cited.slice()
      }).then(function (data) {
        var item = data && Array.isArray(data.citations) && data.citations[0] ? data.citations[0] : null
        return {
          text: item && item.text ? item.text : '',
          sup: Boolean(item && item.sup)
        }
      })
    }
    return Promise.resolve({ text: formatCitationGroup(refs), sup: false })
  }

  function getBibliographyEntriesForIds(ids) {
    if (isCslFormat(state.template)) {
      return apiSend('POST', '/api/plugin/csl/format', {
        styleId: state.template.cslStyleId,
        bibliographyIds: ids
      }).then(function (data) {
        return data && Array.isArray(data.bibliography) ? data.bibliography : []
      })
    }
    return fetchReferences(ids).then(function (refs) {
      return refs.map(function (ref, index) {
        return formatBibliography(ref, index + 1)
      })
    })
  }

  function insertCitation() {
    var ids = selectedIds()
    if (!ids.length) return
    loadCited().then(function () {
      var added = []
      ids.forEach(function (id) {
        if (state.cited.indexOf(id) < 0) {
          state.cited.push(id)
          added.push(id)
        }
      })
      saveCited()
      return fetchReferences(ids).then(function (refs) {
        return formatCitationForState(refs, ids).then(function (formatted) {
          var text = formatted.text
          if (!text) throw new Error('未能生成引用文本')
          return insertTrackedCitation(text, ids, formatted.sup).then(function (tracked) {
            return (tracked ? refreshCitations() : Promise.resolve(false)).then(function () {
              updateFooter()
              toast('已插入引用 ' + text)
            })
          })
        })
      })
    }).catch(function (error) {
      toast(error && error.message ? error.message : '插入失败', true)
    })
  }

  function insertNewBibliography() {
    var ids = state.cited.slice()
    if (!ids.length) ids = selectedIds()
    if (!ids.length) {
      toast('请先插入引用或选择文献', true)
      return Promise.resolve()
    }
    if (!state.cited.length) {
      state.cited = ids.slice()
      saveCited()
    }
    return getBibliographyEntriesForIds(ids).then(function (entries) {
      if (!entries.length) throw new Error('未能生成参考文献条目')
      return insertBibliographyTracked(entries).then(function (tracked) {
        updateFooter()
        toast(tracked ? '已插入参考文献表（可通过刷新更新）' : '已插入参考文献表（' + entries.length + ' 条）')
      })
    })
  }

  function insertBibliography() {
    loadCited()
      .then(function () {
        var existing = state.bibliographyBookmark || wpsGetBibliographyBookmark()
        if (existing) {
          return refreshBibliography().then(function (refreshed) {
            if (refreshed) {
              updateFooter()
              toast('参考文献表已刷新')
              return
            }
            return insertNewBibliography()
          })
        }
        return insertNewBibliography()
      })
      .catch(function (error) {
        toast(error && error.message ? error.message : '插入参考文献表失败', true)
      })
  }

  function exportBibliography() {
    loadCited()
      .then(function () {
        var ids = state.cited.length ? state.cited.slice() : selectedIds()
        if (!ids.length) {
          toast('请先选择文献或插入引用', true)
          return
        }
        return getBibliographyEntriesForIds(ids).then(function (entries) {
          var text = entries.join('\n')
          if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(function () {
              toast('参考文献已复制到剪贴板（' + entries.length + ' 条）')
            })
          }
          toast('当前环境不支持剪贴板导出', true)
        })
      })
      .catch(function (error) {
        toast(error && error.message ? error.message : '导出失败', true)
      })
  }

  function currentMode() {
    try {
      var params = new URLSearchParams(window.location.search)
      var mode = params.get('mode')
      if (mode) return mode
    } catch (error) {
      /* URLSearchParams may be unavailable in older hosts */
    }
    try {
      var app = getWpsApp()
      if (app && app.PluginStorage) {
        var stored = app.PluginStorage.getItem('literaturex_mode')
        if (stored) return stored
      }
    } catch (error) {
      /* PluginStorage is optional */
    }
    return ''
  }

  function applyMode() {
    var mode = currentMode()
    var search = document.getElementById('lx-search')
    if (mode === 'bibliography') {
      if (state.cited.length || selectedIds().length) {
        insertBibliography()
        return
      }
      var bibButton = document.getElementById('lx-bib')
      if (bibButton) bibButton.focus()
      toast('勾选文献后点击“参考文献表”插入。')
      return
    }
    if (mode === 'refresh') {
      refreshStatus()
      doSearch(document.getElementById('lx-search').value)
      refreshCitations().then(function (refreshed) {
        toast(refreshed ? '引用与参考文献已刷新' : '已刷新文献库连接')
      })
      return
    }
    if (mode === 'takeover') {
      runTakeover(true)
      return
    }
    if (mode === 'preferences') {
      openPreferences()
      return
    }
    if (mode === 'export') {
      exportBibliography()
      return
    }
    if (mode === 'note') {
      toast('请在 LiteratureX 桌面端为文献添加阅读笔记。')
      return
    }
    if (mode === 'about') {
      toast('LiteratureX 参考文献插件 v' + (cfg.version || '0.1.0'))
      return
    }
    if (search) {
      search.focus()
      if (search.select) search.select()
    }
  }

  function startHost() {
    if (state.started) return
    state.started = true
    if (isWordRuntime()) {
      state.host = 'Microsoft Word'
      state.canInsert = true
      refreshStatus()
      Promise.all([doSearch(''), loadCited(), loadFormats()]).then(function () {
        updateFooter()
        var mode = currentMode()
        applyMode()
        if (mode !== 'takeover') refreshForeignDetection()
      })
      return
    }
    var app = getWpsApp()
    if (app) {
      state.host = 'WPS Writer'
      state.canInsert = true
      refreshStatus()
      Promise.all([doSearch(''), loadCited(), loadFormats()]).then(function () {
        state.citations = wpsGetCitations()
        state.bibliographyBookmark = wpsGetBibliographyBookmark()
        state.bibliographyPlain = wpsGetBibliographyPlain()
        updateFooter()
        var mode = currentMode()
        applyMode()
        if (mode !== 'takeover') refreshForeignDetection()
      })
      return
    }
    state.host = '预览模式'
    state.canInsert = false
    refreshStatus()
    Promise.all([doSearch(''), loadCited(), loadFormats()]).then(function () {
      updateFooter()
      var mode = currentMode()
      applyMode()
      if (mode !== 'takeover') refreshForeignDetection()
    })
  }

  function tryWps(attempt) {
    if (getWpsApp()) {
      startHost()
      return
    }
    if (attempt > 20) {
      startHost()
      return
    }
    setTimeout(function () {
      tryWps(attempt + 1)
    }, 100)
  }

  renderShell()

  if (typeof Office !== 'undefined' && typeof Office.onReady === 'function') {
    Office.onReady(function () {
      startHost()
    })
    setTimeout(function () {
      if (!state.connected && !state.items.length) startHost()
    }, 4000)
  } else {
    tryWps(0)
  }
})()
