type Messages = Record<string, string>

const en: Messages = {
  extName: 'LiteratureX Saver',
  actionTitle: 'Save to LiteratureX',
  popupTitle: 'Save to LiteratureX',
  save: 'Save to LiteratureX',
  saving: 'Saving…',
  savePdfOnly: 'Save PDF to LiteratureX',
  saved: 'Saved to LiteratureX',
  savedWithPdf: 'Saved with PDF',
  savedMetadataOnly: 'Saved metadata only',
  duplicate: 'Already in your library',
  noArticle: 'This page does not look like an article page.',
  noToken: 'Set the access token in extension options first.',
  openOptions: 'Open options',
  optionsTitle: 'LiteratureX Saver options',
  baseUrl: 'LiteratureX API',
  token: 'Access token',
  tokenHint: 'Settings → Citation add-ins → Browser extension → Copy token',
  autoPdf: 'Download the PDF when saving',
  saveSettings: 'Save',
  settingsSaved: 'Options saved',
  testConnection: 'Test connection',
  testing: 'Testing…',
  connected: 'Connected',
  connectionFailed: 'Connection failed: {error}',
  fillToken: 'Paste the access token shown in LiteratureX.',
  authors: 'Authors',
  journal: 'Journal',
  year: 'Year',
  doi: 'DOI',
  pdfFound: 'PDF detected',
  pdfMissing: 'No PDF link detected',
  pdfFailed: 'Metadata saved, PDF failed: {error}',
  pdfPermission: 'PDF access permission was not granted; saved metadata only.',
  pdfTooLarge: 'The PDF is too large for browser capture; import it manually.',
  pageNotReady: 'Reading page…',
  refresh: 'Refresh',
  close: 'Close',
  libraryCount: '{count} papers in library',
  version: 'LiteratureX {version}',
  unsupportedPage: 'Unsupported page',
  settingsHint: 'Keep LiteratureX running. The extension only talks to 127.0.0.1.'
}

const zh: Messages = {
  extName: 'LiteratureX 网页保存',
  actionTitle: '保存到 LiteratureX',
  popupTitle: '保存到 LiteratureX',
  save: '保存到 LiteratureX',
  saving: '正在保存…',
  savePdfOnly: '保存 PDF 到 LiteratureX',
  saved: '已保存到 LiteratureX',
  savedWithPdf: '已保存（含 PDF）',
  savedMetadataOnly: '已保存（仅元数据）',
  duplicate: '文库中已有此文献',
  noArticle: '当前页面不像文章页。',
  noToken: '请先在扩展设置中填写访问 Token。',
  openOptions: '打开设置',
  optionsTitle: 'LiteratureX 网页保存设置',
  baseUrl: 'LiteratureX 地址',
  token: '访问 Token',
  tokenHint: '设置 → 文献插件 → 浏览器扩展 → 复制 Token',
  autoPdf: '保存时自动抓取 PDF',
  saveSettings: '保存',
  settingsSaved: '设置已保存',
  testConnection: '测试连接',
  testing: '正在测试…',
  connected: '连接成功',
  connectionFailed: '连接失败：{error}',
  fillToken: '请粘贴 LiteratureX 设置页显示的 Token。',
  authors: '作者',
  journal: '期刊',
  year: '年份',
  doi: 'DOI',
  pdfFound: '检测到 PDF',
  pdfMissing: '未检测到 PDF 链接',
  pdfFailed: '元数据已保存，PDF 抓取失败：{error}',
  pdfPermission: '未授予 PDF 访问权限，已仅保存元数据。',
  pdfTooLarge: 'PDF 过大，浏览器无法传输，请手动导入。',
  pageNotReady: '正在读取页面…',
  refresh: '刷新',
  close: '关闭',
  libraryCount: '文库共 {count} 篇',
  version: 'LiteratureX {version}',
  unsupportedPage: '不支持的页面',
  settingsHint: '请保持 LiteratureX 运行；扩展只访问本机 127.0.0.1。'
}

const language = (navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en'
const messages = language === 'zh' ? zh : en

export function t(key: string, params?: Record<string, string | number>): string {
  let value = messages[key] ?? en[key] ?? key
  if (params) {
    for (const [name, replacement] of Object.entries(params)) {
      value = value.replaceAll(`{${name}}`, String(replacement))
    }
  }
  return value
}

export function applyI18n(root: ParentNode = document): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>('[data-i18n]'))) {
    const key = element.dataset['i18n']
    if (key) element.textContent = t(key)
  }
  for (const element of Array.from(root.querySelectorAll<HTMLElement>('[data-i18n-placeholder]'))) {
    const key = element.dataset['i18nPlaceholder']
    if (key) element.setAttribute('placeholder', t(key))
  }
  for (const element of Array.from(root.querySelectorAll<HTMLElement>('[data-i18n-title]'))) {
    const key = element.dataset['i18nTitle']
    if (key) element.setAttribute('title', t(key))
  }
}
