import type { AdminAliasesData } from '@commission-index/domain'
import { expect, test } from '@playwright/test'
import { mockAdminApi } from './helpers'

async function measureDocumentBox(locator: ReturnType<import('@playwright/test').Page['locator']>) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return {
      x: Math.round(rect.x * 10) / 10,
      y: Math.round((rect.y + window.scrollY) * 10) / 10,
      width: Math.round(rect.width * 10) / 10,
      height: Math.round(rect.height * 10) / 10,
    }
  })
}

test('alias sections preserve drafts, float errors without shifting controls, and recover on retry at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.emulateMedia({ colorScheme: 'light' })
  let failSave = true
  let savedRows: unknown
  const payload: AdminAliasesData = {
    characterAliases: [
      {
        characterName: 'Lucia',
        aliases: ['Luci'],
        commissionCount: 3,
      },
    ],
    creatorAliases: [
      {
        creatorName: '七市',
        aliases: ['Nanashi', 'Nana'],
        commissionCount: 2,
      },
    ],
    keywordAliases: [
      {
        baseKeyword: 'Full body',
        aliases: ['Standing'],
        commissionCount: 2,
      },
      {
        baseKeyword: 'A-very-long-base-keyword-that-must-wrap-without-expanding-the-page',
        aliases: ['Another alias'],
        commissionCount: 1,
      },
    ],
  }

  await mockAdminApi(page, {
    aliases: () => payload,
    onRoute: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/keyword-aliases/batch')) {
        savedRows = route.request().postDataJSON().rows
        if (failSave) {
          await route.fulfill({
            status: 400,
            json: {
              status: 'error',
              message: 'Fixture alias save rejected. '.repeat(25),
            },
          })
          return true
        }
        payload.keywordAliases[0].aliases = ['Changed alias']
        await route.fulfill({
          json: { status: 'success', message: 'Saved.' },
        })
        return true
      }
      return false
    },
  })

  await page.goto('/aliases')
  await page.getByLabel('Lucia aliases', { exact: true }).fill('Unsaved character draft')
  await page.getByRole('tab', { name: 'Keyword' }).click()
  const field = page.getByLabel('Full body aliases', { exact: true })
  await field.fill('Changed alias')
  await page.getByRole('tab', { name: 'Creator' }).click()
  await expect(page.getByLabel('七市 aliases', { exact: true })).toHaveValue('Nanashi, Nana')
  await page.getByRole('tab', { name: 'Character' }).click()
  await expect(page.getByLabel('Lucia aliases', { exact: true })).toHaveValue('Unsaved character draft')
  await page.getByRole('tab', { name: 'Keyword' }).click()
  await expect(field).toHaveValue('Changed alias')

  const form = page.locator('#aliases-panel-keyword form')
  const save = page.getByRole('button', { name: 'Save keyword aliases', exact: true })
  const geometry = () => form.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    const saveRect = element.querySelector('button[type="submit"]')!.getBoundingClientRect()
    return {
      width: rect.width,
      height: rect.height,
      saveX: saveRect.x - rect.x,
      saveY: saveRect.y - rect.y,
    }
  })

  const before = await geometry()
  await save.click()
  await expect(page.getByText('Unable to save keyword aliases.', { exact: false })).toBeVisible()
  expect(await geometry()).toEqual(before)
  expect(savedRows).toEqual([
    { baseKeyword: 'Full body', aliases: 'Changed alias' },
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)

  await page.getByRole('button', { name: 'Dismiss notification' }).click()
  failSave = false
  await save.click()
  await expect(save).toBeDisabled()
  await expect(field).toHaveValue('Changed alias')
  await page.getByRole('tab', { name: 'Character' }).click()
  await expect(page.getByLabel('Lucia aliases', { exact: true })).toHaveValue('Unsaved character draft')
})

test('alias suggestions, Missing filter, and multi-column layout fit cleanly at 1280px dark', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const payload: AdminAliasesData = {
    characterAliases: [
      {
        characterName: 'Lucia',
        aliases: ['Luci'],
        commissionCount: 3,
      },
    ],
    creatorAliases: [
      {
        creatorName: '七市',
        aliases: ['Nanashi'],
        commissionCount: 2,
      },
      { creatorName: '温野りょく', aliases: [], commissionCount: 1 },
      { creatorName: '月', aliases: [], commissionCount: 3 },
    ],
    keywordAliases: [
      { baseKeyword: 'Hoshimachi Suisei', aliases: [], commissionCount: 4 },
      { baseKeyword: 'isj', aliases: [], commissionCount: 6 },
      {
        baseKeyword: 'Tokino Sora',
        aliases: ['ときのそら'],
        commissionCount: 5,
      },
    ],
  }

  await mockAdminApi(page, {
    aliases: () => payload,
    onRoute: async (route, pathname, method) => {
      if (pathname.endsWith('/aliases/suggest') && method === 'POST') {
        const body = route.request().postDataJSON() as { kind: 'creator' | 'keyword', items: string[] }
        if (body.kind === 'creator') {
          await route.fulfill({
            json: {
              kind: 'creator',
              mode: 'llm_web_search',
              webSearchFallback: false,
              notice: null,
              suggestions: body.items.map(term => ({
                term,
                aliases: term === '温野りょく'
                  ? ['UnoRyoku']
                  : ['Tsuki'],
                source: 'web_search',
                reason: 'Official Pixiv romanization',
              })),
            },
          })
          return true
        }
        await route.fulfill({
          json: {
            kind: 'keyword',
            mode: 'llm',
            webSearchFallback: false,
            notice: null,
            suggestions: body.items.map(term => term === 'isj'
              ? {
                  term,
                  aliases: [],
                  source: 'none',
                  reason: 'Personal abbreviation',
                }
              : term === 'Tokino Sora'
                ? {
                    term,
                    aliases: ['ときのそら'],
                    source: 'llm',
                    reason: 'Japanese name',
                  }
                : {
                    term,
                    aliases: ['星街すいせい'],
                    source: 'llm',
                    reason: 'Japanese name',
                  }),
          },
        })
        return true
      }
      if (pathname.endsWith('/aliases/batch') && method === 'POST') {
        payload.creatorAliases[1]!.aliases = ['UnoRyoku']
        await route.fulfill({
          json: { status: 'success', message: 'Creator aliases saved.' },
        })
        return true
      }
      return false
    },
  })

  await page.goto('/aliases')
  await expect(page.getByRole('button', { name: /Suggest/ })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Creator' }).click()
  const measureCreatorGeometry = async () => ({
    form: await measureDocumentBox(page.locator('#aliases-panel-creator form')),
    row1: await measureDocumentBox(page.getByLabel('七市 aliases', { exact: true })),
    row2: await measureDocumentBox(page.getByLabel('温野りょく aliases', { exact: true })),
    row3: await measureDocumentBox(page.getByLabel('月 aliases', { exact: true })),
    save: await measureDocumentBox(page.locator('#aliases-panel-creator button[type="submit"]')),
  })

  const creatorBefore = await measureCreatorGeometry()
  await page.getByRole('button', { name: 'Suggest alias for 温野りょく', exact: true }).click()
  await expect(page.getByText('Web search · Official Pixiv romanization')).toBeVisible()
  expect(await measureCreatorGeometry()).toEqual(creatorBefore)

  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await expect(page.getByLabel('温野りょく aliases', { exact: true })).toHaveValue('UnoRyoku')
  expect(await measureCreatorGeometry()).toEqual(creatorBefore)

  await page.getByRole('button', { name: 'Missing (2)', exact: true }).click()
  await expect(page.getByLabel('七市 aliases', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('温野りょく aliases', { exact: true })).toBeVisible()
  await expect(page.getByLabel('月 aliases', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Save creator aliases', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Save creator aliases', exact: true })).toBeDisabled()

  await page.getByRole('tab', { name: 'Keyword' }).click()
  const keywordPanel = page.locator('#aliases-panel-keyword')
  const measureKeywordGeometry = async () => ({
    form: await measureDocumentBox(keywordPanel.locator('form')),
    row1: await measureDocumentBox(keywordPanel.locator('input[type="text"]').nth(0)),
    row2: await measureDocumentBox(keywordPanel.locator('input[type="text"]').nth(1)),
    row3: await measureDocumentBox(keywordPanel.locator('input[type="text"]').nth(2)),
    save: await measureDocumentBox(keywordPanel.locator('button[type="submit"]')),
  })

  const keywordBefore = await measureKeywordGeometry()
  await page.getByRole('button', { name: 'Suggest alias for Tokino Sora', exact: true }).click()
  await expect(page.getByText('Tokino Sora already includes ときのそら.')).toBeVisible()
  await expect(page.locator('[role="dialog"]:not([data-slot="toast-root"])')).toHaveCount(0)
  expect(await measureKeywordGeometry()).toEqual(keywordBefore)

  await page.getByRole('button', { name: 'Suggest missing (2)', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Suggest missing keyword aliases' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('星街すいせい')).toBeVisible()
  await expect(dialog.getByText('No alias suggested · Personal abbreviation')).toBeVisible()
  expect(await measureKeywordGeometry()).toEqual(keywordBefore)

  await dialog.getByRole('button', { name: 'Apply 1 suggestion', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel('Hoshimachi Suisei aliases', { exact: true })).toHaveValue('星街すいせい')
  await expect(page.getByLabel('isj aliases', { exact: true })).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Suggest missing (1)', exact: true })).toBeVisible()
  expect(await measureKeywordGeometry()).toEqual(keywordBefore)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280)
})

async function expectToolbarLayoutHealthy(
  page: import('@playwright/test').Page,
  panelId: string,
  viewportWidth: number,
  expectFullWidthSearch: boolean,
) {
  const result = await page.locator(`#${panelId} form > div`).first().evaluate((toolbar, { expectFullWidth }) => {
    const toolbarRect = toolbar.getBoundingClientRect()
    const style = window.getComputedStyle(toolbar)
    const innerWidth = toolbarRect.width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)

    const search = toolbar.querySelector<HTMLInputElement>('input[type="search"]')!
    const segmented = toolbar.querySelector<HTMLElement>('[role="group"][aria-label="Filter entries"]')!
    const count = toolbar.querySelector<HTMLElement>('[aria-live="polite"]')!
    const actionButtons = [
      ...toolbar.querySelectorAll<HTMLButtonElement>('button'),
    ].filter(button => !segmented.contains(button))
    const segmentedButtons = [
      ...segmented.querySelectorAll<HTMLButtonElement>('button'),
    ]

    const items = [
      { name: 'search', el: search },
      { name: 'segmented', el: segmented },
      { name: 'count', el: count },
      ...actionButtons.map(el => ({ name: el.textContent?.trim() || 'button', el })),
    ].map(({ name, el }) => {
      const r = el.getBoundingClientRect()
      return {
        name,
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      }
    })

    const overlaps: string[] = []
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i]!
        const b = items[j]!
        const separated = a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1
        if (!separated) {
          overlaps.push(`${a.name} overlaps ${b.name}`)
        }
      }
    }

    const outOfBounds = items
      .filter(item => item.left < toolbarRect.left - 1 || item.right > toolbarRect.right + 1 || item.top < toolbarRect.top - 1 || item.bottom > toolbarRect.bottom + 1)
      .map(item => item.name)

    const segmentedRect = segmented.getBoundingClientRect()
    const segmentedOutOfBounds = segmentedButtons
      .filter((button) => {
        const r = button.getBoundingClientRect()
        return r.left < segmentedRect.left - 1 || r.right > segmentedRect.right + 1 || r.top < segmentedRect.top - 1 || r.bottom > segmentedRect.bottom + 1
      })
      .map(button => button.textContent?.trim() || 'button')

    const clippedButtons = [
      ...segmentedButtons,
      ...actionButtons,
    ]
      .filter(button => button.scrollWidth > button.clientWidth + 1)
      .map(button => button.textContent?.trim() || 'button')

    const searchWidth = search.getBoundingClientRect().width
    return {
      clippedButtons,
      expectFullWidth,
      innerWidth: Math.round(innerWidth * 10) / 10,
      outOfBounds,
      overlaps,
      searchWidth: Math.round(searchWidth * 10) / 10,
      segmentedOutOfBounds,
    }
  }, { expectFullWidth: expectFullWidthSearch })

  expect(result.overlaps).toEqual([])
  expect(result.outOfBounds).toEqual([])
  expect(result.segmentedOutOfBounds).toEqual([])
  expect(result.clippedButtons).toEqual([])
  if (expectFullWidthSearch) {
    expect(result.searchWidth).toBeGreaterThanOrEqual(result.innerWidth - 2)
  }
  else {
    expect(result.searchWidth).toBeGreaterThanOrEqual(200)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewportWidth)
}

test.describe('alias toolbar layout on touch mobile and narrow desktop', () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })

  test('keeps filter input full-width and controls non-overlapping across all tabs at 390px and 320px', async ({ page }) => {
    const payload: AdminAliasesData = {
      characterAliases: [
        {
          characterName: 'Ak*shi Myu',
          aliases: ['明石繆'],
          commissionCount: 3,
        },
        { characterName: 'AZKi', aliases: [], commissionCount: 14 },
      ],
      creatorAliases: [
        {
          creatorName: 'U枝Z狼',
          aliases: ['Uedazirou'],
          commissionCount: 1,
        },
        { creatorName: '七市', aliases: [], commissionCount: 2 },
      ],
      keywordAliases: [
        {
          baseKeyword: 'Aitsuki Nakuru',
          aliases: ['藍月なくる'],
          commissionCount: 3,
        },
        { baseKeyword: 'Hoshimachi Suisei', aliases: [], commissionCount: 4 },
      ],
    }

    await mockAdminApi(page, {
      aliases: () => payload,
    })
    await page.goto('/aliases')
    await expect(page.getByLabel('Ak*shi Myu aliases', { exact: true })).toBeVisible()

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await page.getByRole('tab', { name: 'Character' }).click()
      await expectToolbarLayoutHealthy(page, 'aliases-panel-character', width, true)

      await page.getByRole('tab', { name: 'Creator' }).click()
      await expectToolbarLayoutHealthy(page, 'aliases-panel-creator', width, true)

      await page.getByRole('tab', { name: 'Keyword' }).click()
      await expectToolbarLayoutHealthy(page, 'aliases-panel-keyword', width, true)
    }
  })
})

test('alias toolbar stays uncrushed at narrow desktop width (1024px) across all tabs', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 })
  const payload: AdminAliasesData = {
    characterAliases: [
      {
        characterName: 'Ak*shi Myu',
        aliases: ['明石繆'],
        commissionCount: 3,
      },
    ],
    creatorAliases: [
      {
        creatorName: 'U枝Z狼',
        aliases: ['Uedazirou'],
        commissionCount: 1,
      },
    ],
    keywordAliases: [
      {
        baseKeyword: 'Aitsuki Nakuru',
        aliases: ['藍月なくる'],
        commissionCount: 3,
      },
    ],
  }

  await mockAdminApi(page, {
    aliases: () => payload,
  })
  await page.goto('/aliases')
  await expect(page.getByLabel('Ak*shi Myu aliases', { exact: true })).toBeVisible()

  await expectToolbarLayoutHealthy(page, 'aliases-panel-character', 1024, false)
  await page.getByRole('tab', { name: 'Creator' }).click()
  await expectToolbarLayoutHealthy(page, 'aliases-panel-creator', 1024, false)
  await page.getByRole('tab', { name: 'Keyword' }).click()
  await expectToolbarLayoutHealthy(page, 'aliases-panel-keyword', 1024, false)
})
