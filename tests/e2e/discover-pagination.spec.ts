import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { _electron as electron } from 'playwright'
import type { PreloadApi } from '../../src/preload/index'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

declare global {
  interface Window {
    api: PreloadApi
  }
}

const root = process.cwd()

let app: ElectronApplication
let page: Page
let userDataDir: string

async function launch(): Promise<void> {
  app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: {
      ...process.env,
      LITERATUREX_USER_DATA: userDataDir,
      LITERATUREX_WPS_ADDONS_DIR: path.join(userDataDir, 'jsaddons'),
      LITERATUREX_PLUGIN_HTTP_PORT: '0',
      LITERATUREX_PLUGIN_HTTPS_PORT: '0',
      LITERATUREX_OFFLINE: '1',
      NODE_ENV: 'production'
    }
  })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await expect(page.getByRole('heading', { name: '研究总览' })).toBeVisible({ timeout: 30_000 })
}

async function classificationJobs(): Promise<Array<{ id: string; status: string }>> {
  return page.evaluate(async () => {
    const jobs = await window.api.jobs.list()
    return jobs.filter((job) => job.type === 'classification').map((job) => ({ id: job.id, status: job.status }))
  })
}

async function visibleIds(): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-article-id]')]
      .map((node) => node.getAttribute('data-article-id'))
      .filter((id): id is string => Boolean(id))
  )
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  userDataDir = mkdtempSync(path.join(tmpdir(), 'literaturex-discover-'))
  await launch()

  const subscriptionId = await page.evaluate(async () => {
    const result = await window.api.subscriptions.add({
      feedUrl: 'https://example.org/paging.xml',
      feedTitle: 'Paging Journal',
      journalTitle: 'Paging Journal',
      syncNow: false
    })
    return result.subscription.id
  })

  await page.evaluate(async (id) => {
    for (let index = 0; index < 120; index += 1) {
      const published = new Date(Date.UTC(2026, 0, 31) - index * 86_400_000).toISOString().slice(0, 10)
      await window.api.articles.create({
        title: `Paper ${String(index).padStart(3, '0')}`,
        publicationDate: published,
        source: 'rss',
        subscriptionId: id,
        inLibrary: false
      })
    }
    await window.api.categories.create({
      name: 'ZetaCategory',
      keywords: [{ keyword: 'paper' }]
    })
    await window.api.settings.update({ ai: { autoClassify: true } })
  }, subscriptionId)
})

test.afterAll(async () => {
  await app?.close().catch(() => undefined)
  rmSync(userDataDir, { recursive: true, force: true })
})

test('discover shows 50 articles and classifies only the visible batch', async () => {
  await page.getByRole('button', { name: '发现', exact: true }).first().click()
  await expect.poll(async () => (await visibleIds()).length, { timeout: 20_000 }).toBe(50)

  // Classification starts in the background; tags stay hidden while the batch runs.
  await expect
    .poll(async () => (await classificationJobs()).some((job) => job.status === 'running'), { timeout: 20_000 })
    .toBe(true)
  await expect(page.locator('[data-testid="discover-list"]').getByText('ZetaCategory')).toHaveCount(0)

  await expect
    .poll(
      async () => {
        return page.evaluate(async () => {
          const displayed = [...document.querySelectorAll('[data-article-id]')]
            .map((node) => node.getAttribute('data-article-id'))
            .filter((id): id is string => Boolean(id))
          const all = await window.api.articles.list({ scope: 'discover', limit: 200, sort: 'smart', order: 'desc' })
          const byId = new Map(all.items.map((article) => [article.id, article]))
          return displayed.every((id) => Boolean(byId.get(id)?.lastClassifiedAt))
        })
      },
      { timeout: 90_000 }
    )
    .toBe(true)

  // The visible batch is tagged and refreshed; the 51st article is still untouched.
  await expect(page.locator('[data-testid="discover-list"]').getByText('ZetaCategory').first()).toBeVisible({
    timeout: 20_000
  })
  const firstBatch = await page.evaluate(async () => {
    const all = await window.api.articles.list({ scope: 'discover', limit: 200, sort: 'smart', order: 'desc' })
    return {
      total: all.total,
      classifiedTop: all.items.slice(0, 50).filter((article) => article.lastClassifiedAt).length,
      nextClassified: Boolean(all.items[50]?.lastClassifiedAt)
    }
  })
  expect(firstBatch.total).toBe(120)
  expect(firstBatch.classifiedTop).toBe(50)
  expect(firstBatch.nextClassified).toBe(false)

  // "View more" reveals the next 50 and classifies only those.
  await page.getByRole('button', { name: /查看更多/ }).click()
  await expect.poll(async () => (await visibleIds()).length, { timeout: 20_000 }).toBe(100)
  await expect
    .poll(
      async () => {
        return page.evaluate(async () => {
          const all = await window.api.articles.list({ scope: 'discover', limit: 200, sort: 'smart', order: 'desc' })
          return all.items.slice(0, 100).every((article) => Boolean(article.lastClassifiedAt))
        })
      },
      { timeout: 90_000 }
    )
    .toBe(true)
  const secondBatch = await page.evaluate(async () => {
    const all = await window.api.articles.list({ scope: 'discover', limit: 200, sort: 'smart', order: 'desc' })
    return {
      classifiedTop: all.items.slice(0, 100).filter((article) => article.lastClassifiedAt).length,
      nextClassified: Boolean(all.items[100]?.lastClassifiedAt)
    }
  })
  expect(secondBatch.classifiedTop).toBe(100)
  expect(secondBatch.nextClassified).toBe(false)
  expect((await classificationJobs()).length).toBeGreaterThanOrEqual(2)
})
