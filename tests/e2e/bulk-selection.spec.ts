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
let libraryIds: string[] = []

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

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  userDataDir = mkdtempSync(path.join(tmpdir(), 'literaturex-bulk-'))
  await launch()

  const subscriptionId = await page.evaluate(async () => {
    const result = await window.api.subscriptions.add({
      feedUrl: 'https://example.org/bulk.xml',
      feedTitle: 'Bulk Journal',
      journalTitle: 'Bulk Journal',
      syncNow: false
    })
    return result.subscription.id
  })

  await page.evaluate(async (id) => {
    for (let index = 0; index < 1000; index += 1) {
      const published = new Date(Date.UTC(2026, 0, 31) - index * 86_400_000).toISOString().slice(0, 10)
      await window.api.articles.create({
        title: `Bulk Paper ${String(index).padStart(4, '0')}`,
        publicationDate: published,
        source: 'rss',
        subscriptionId: id,
        inLibrary: false
      })
    }
  }, subscriptionId)

  libraryIds = await page.evaluate(async () => {
    const ids: string[] = []
    for (let index = 0; index < 10; index += 1) {
      const published = new Date(Date.UTC(2026, 1, 1) - index * 86_400_000).toISOString().slice(0, 10)
      const article = await window.api.articles.create({
        title: `Library Paper ${index}`,
        publicationDate: published,
        source: 'manual',
        inLibrary: true
      })
      ids.push(article.id)
    }
    return ids
  })
})

test.afterAll(async () => {
  await app?.close().catch(() => undefined)
  rmSync(userDataDir, { recursive: true, force: true })
})

test('bulk mark-all-read stays responsive and supports shift multi-select', async () => {
  await page.getByRole('button', { name: '发现', exact: true }).first().click()
  await expect.poll(async () => page.locator('[data-testid="discover-list"] [data-article-id]').count(), { timeout: 20_000 }).toBe(
    50
  )

  // 1,000 articles are marked read through one bulk call instead of 1,000 IPC round trips.
  const started = Date.now()
  await page.getByRole('button', { name: '全部标为已读' }).click()
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          const result = await window.api.articles.list({ scope: 'discover', unreadOnly: true, limit: 1 })
          return result.total
        }),
      { timeout: 15_000 }
    )
    .toBe(0)
  expect(Date.now() - started).toBeLessThan(5000)
  const total = await page.evaluate(async () => {
    const result = await window.api.articles.list({ scope: 'discover', limit: 1 })
    return result.total
  })
  expect(total).toBe(1000)

  // Plain click sets the anchor, shift-click selects the range, right-click offers batch actions.
  const rows = page.locator('[data-testid="discover-list"] [data-article-id]')
  await rows.first().click()
  await page.keyboard.down('Shift')
  await rows.nth(4).click()
  await page.keyboard.up('Shift')
  await expect(page.getByText('已选择 5 篇')).toBeVisible({ timeout: 10_000 })
  // Close the detail panel so its auto-read effect does not touch the batch we are about to change.
  await page.keyboard.press('Escape')

  const selectedIds = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="discover-list"] [data-article-id]')]
      .slice(0, 5)
      .map((node) => node.getAttribute('data-article-id'))
      .filter((id): id is string => Boolean(id))
  )
  expect(selectedIds).toHaveLength(5)

  await rows.nth(2).click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: '标为未读' })).toBeVisible()
  const batchStarted = Date.now()
  await page.getByRole('menuitem', { name: '标为未读' }).click()
  await expect
    .poll(
      async () =>
        page.evaluate(async (ids) => {
          const result = await window.api.articles.list({ scope: 'discover', ids, limit: 10 })
          return result.items.every((article) => article.readStatus === 'unread')
        }, selectedIds),
      { timeout: 10_000 }
    )
    .toBe(true)
  expect(Date.now() - batchStarted).toBeLessThan(5000)
})

test('library supports shift multi-select and right-click batch actions', async () => {
  await page.getByRole('button', { name: '我的文库', exact: true }).click()
  const first = page.locator('[title="Library Paper 0"]')
  await expect(first).toBeVisible({ timeout: 20_000 })
  await first.click()
  await page.keyboard.down('Shift')
  await page.locator('[title="Library Paper 4"]').click()
  await page.keyboard.up('Shift')
  await expect(page.getByText('已选择 5 篇')).toBeVisible({ timeout: 10_000 })
  await page.keyboard.press('Escape')

  await page.locator('[title="Library Paper 2"]').click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: '标为已读' })).toBeVisible()
  await page.getByRole('menuitem', { name: '标为已读' }).click()
  await expect
    .poll(
      async () =>
        page.evaluate(async (ids) => {
          const result = await window.api.articles.list({ scope: 'library', ids, limit: 20 })
          return result.items.every((article) => article.readStatus === 'read')
        }, libraryIds.slice(0, 5)),
      { timeout: 10_000 }
    )
    .toBe(true)
})
