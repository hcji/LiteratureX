declare module 'citeproc' {
  interface CiteprocSystem {
    retrieveLocale: (lang?: string) => string
    retrieveItem: (id: string) => unknown
  }

  interface CiteprocEngine {
    updateItems(ids: string[]): void
    makeCitationCluster(items: Array<{ id: string }>): string
    makeBibliography(): [Record<string, unknown>, string[]] | false
  }

  const CSL: {
    Engine: new (sys: CiteprocSystem, style: string, locale?: string) => CiteprocEngine
  }

  export default CSL
}

declare module 'citeproc-locales/getLocalePath.js' {
  const localeDir: string
  export default localeDir
}
