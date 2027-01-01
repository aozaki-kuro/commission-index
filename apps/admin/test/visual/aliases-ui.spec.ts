import type { AdminAliasesData } from '@commission-index/domain'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { mockAdminApi } from './helpers'

function makeAliasesFixture(): AdminAliasesData {
  return {
    characterAliases: [
      {
        id: 1,
        name: 'Ak*shi Myu',
        nameJa: null,
        nameZhTw: null,
        searchAliases: ['明石繆', 'Myuu'],
        status: 'active',
        sortOrder: 0,
        commissionCount: 3,
      },
      {
        id: 2,
        name: 'Hanabasami Kyo',
        nameJa: '花鋏キョウ',
        nameZhTw: '花鋏鏡',
        searchAliases: ['きょう'],
        status: 'active',
        sortOrder: 1,
        commissionCount: 14,
      },
      {
        id: 3,
        name: 'AZKi',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'archived',
        sortOrder: 2,
        commissionCount: 2,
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
      {
        baseKeyword: 'A-very-long-base-keyword-that-must-wrap-without-expanding-the-page',
        aliases: ['Standing'],
        commissionCount: 2,
      },
      {
        baseKeyword: 'Tokino Sora',
        aliases: ['ときのそら'],
        commissionCount: 5,
      },
    ],
  }
}

async function measureDocumentBox(locator: Locator) {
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

async function expectToolbarLayoutHealthy(
  page: Page,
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
    const zhTwToggleLabel = toolbar.querySelector<HTMLElement>('label:has([role="switch"])')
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
      ...(zhTwToggleLabel
        ? [
            { name: 'switch', el: zhTwToggleLabel },
          ]
        : []),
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
      }
    })

    const overlaps: string[] = []
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i]!
        const b = items[j]!
        if (!(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1)) {
          overlaps.push(`${a.name} overlaps ${b.name}`)
        }
      }
    }

    const outOfBounds = items
      .filter(i => i.left < toolbarRect.left - 1 || i.right > toolbarRect.right + 1 || i.top < toolbarRect.top - 1 || i.bottom > toolbarRect.bottom + 1)
      .map(i => i.name)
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

    return {
      clippedButtons,
      expectFullWidth,
      innerWidth: Math.round(innerWidth * 10) / 10,
      outOfBounds,
      overlaps,
      searchWidth: Math.round(search.getBoundingClientRect().width * 10) / 10,
      segmentedOutOfBounds,
    }
  }, { expectFullWidth: expectFullWidthSearch })

  expect(result.overlaps).toEqual([])
  expect(result.outOfBounds).toEqual([])
  expect(result.segmentedOutOfBounds).toEqual([])
  expect(result.clippedButtons).toEqual([])
  expect(result.searchWidth).toBeGreaterThanOrEqual(expectFullWidthSearch
    ? result.innerWidth - 2
    : 200)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewportWidth)
}

test('alias errors float without shifting 320px form geometry and Popover/Dialog suggestions keep zero CLS at 1280px dark', async ({ page }) => {
  const payload = makeAliasesFixture()
  await mockAdminApi(page, {
    aliases: () => payload,
    onRoute: async (route, pathname, method) => {
      if (method === 'POST' && pathname.endsWith('/keyword-aliases/batch')) {
        await route.fulfill({
          status: 400,
          json: {
            status: 'error',
            message: 'Fixture alias save rejected. '.repeat(20),
          },
        })
        return true
      }
      if (method === 'POST' && pathname.endsWith('/aliases/suggest')) {
        const body = route.request().postDataJSON() as { kind: 'character' | 'creator' | 'keyword', items: string[] }
        await route.fulfill({
          json: {
            kind: body.kind,
            mode: 'llm_web_search',
            webSearchFallback: false,
            notice: null,
            suggestions: body.items.map(term => ({
              term,
              aliases: body.kind === 'character'
                ? ['明石繆']
                : body.kind === 'creator'
                  ? ['UnoRyoku']
                  : ['星街すいせい'],
              source: 'web_search',
              reason: body.kind === 'character'
                ? 'Official Japanese name'
                : 'Official romanization',
            })),
          },
        })
        return true
      }
      return false
    },
  })

  // 320px light: floating error notice must not shift form or Save button geometry.
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.goto('/aliases')
  await page.getByRole('tab', { name: 'Keyword' }).click()
  await page.getByLabel('Hoshimachi Suisei aliases', { exact: true }).fill('Changed alias')

  const form = page.locator('#aliases-panel-keyword form')
  const measureForm = () => form.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const s = el.querySelector('button[type="submit"]')!.getBoundingClientRect()
    return {
      width: r.width,
      height: r.height,
      saveX: s.x - r.x,
      saveY: s.y - r.y,
    }
  })
  const beforeError = await measureForm()
  await page.getByRole('button', { name: 'Save keyword aliases', exact: true }).click()
  await expect(page.getByText('Unable to save keyword aliases.', { exact: false })).toBeVisible()
  expect(await measureForm()).toEqual(beforeError)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: 'Dismiss notification' }).click()

  // 1280px dark: single-row Popover & batch Dialog produce zero CLS on row/form geometry.
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.getByRole('tab', { name: 'Creator' }).click()
  const measureCreator = async () => ({
    form: await measureDocumentBox(page.locator('#aliases-panel-creator form')),
    row1: await measureDocumentBox(page.getByLabel('七市 aliases', { exact: true })),
    row2: await measureDocumentBox(page.getByLabel('温野りょく aliases', { exact: true })),
    row3: await measureDocumentBox(page.getByLabel('月 aliases', { exact: true })),
    save: await measureDocumentBox(page.locator('#aliases-panel-creator button[type="submit"]')),
  })
  const beforePopover = await measureCreator()
  await page.getByRole('button', { name: 'Suggest alias for 温野りょく', exact: true }).click()
  await expect(page.getByText('Web search · Official romanization')).toBeVisible()
  expect(await measureCreator()).toEqual(beforePopover)

  await page.getByRole('button', { name: 'Accept', exact: true }).click()
  await expect(page.getByLabel('温野りょく aliases', { exact: true })).toHaveValue('UnoRyoku')
  expect(await measureCreator()).toEqual(beforePopover)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280)
})

test.describe('alias toolbar layout across mobile touch (390/320px) and narrow desktop (1024px)', () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })

  test('keeps toolbar controls non-overlapping and unclipped across all tabs and breakpoints', async ({ page }) => {
    const payload = makeAliasesFixture()
    await mockAdminApi(page, {
      aliases: () => payload,
    })
    await page.goto('/aliases')
    await expect(page.getByLabel('Ak*shi Myu Japanese name', { exact: true })).toBeVisible()

    for (const [width, height, fullWidth] of [
      [390, 844, true],
      [320, 844, true],
      [1024, 900, false],
    ] as const) {
      await page.setViewportSize({ width, height })
      for (const [tabName, panelId] of [
        ['Character', 'aliases-panel-character'],
        ['Creator', 'aliases-panel-creator'],
        ['Keyword', 'aliases-panel-keyword'],
      ] as const) {
        await page.getByRole('tab', { name: tabName }).click()
        await expectToolbarLayoutHealthy(page, panelId, width, fullWidth)
      }
    }
  })

  test('supports CharacterNamesPanel promote, Traditional Chinese switch, dirty PATCH save, and 390×844 zero overflow', async ({ page }) => {
    const payload = makeAliasesFixture()
    const savedBodies: unknown[] = []
    await mockAdminApi(page, {
      aliases: () => payload,
      onRoute: async (route, pathname, method) => {
        if (method === 'PATCH' && pathname.endsWith('/characters/names')) {
          savedBodies.push(route.request().postDataJSON())
          await route.fulfill({
            json: { status: 'success', message: 'Character names saved.' },
          })
          return true
        }
        return false
      },
    })

    await page.goto('/aliases')
    const panel = page.locator('#aliases-panel-character')
    await expect(panel.getByLabel('Ak*shi Myu Japanese name', { exact: true })).toBeVisible()
    await expect(panel.getByLabel('Search aliases', { exact: false })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    // Traditional Chinese defaults off; row with existing nameZhTw auto-shows while row without stays hidden.
    const zhTwSwitch = panel.getByRole('switch', { name: 'Traditional Chinese', exact: true })
    await expect(zhTwSwitch).toHaveAttribute('aria-checked', 'false')
    await expect(panel.getByLabel('Traditional Chinese name for Hanabasami Kyo', { exact: true })).toHaveValue('花鋏鏡')
    await expect(panel.getByLabel('Traditional Chinese name for Ak*shi Myu', { exact: true })).toHaveCount(0)

    await zhTwSwitch.click()
    await expect(zhTwSwitch).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByLabel('Traditional Chinese name for Ak*shi Myu', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.localStorage.getItem('admin:character-names:show-zh-tw'))).toBe('true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

    // Missing (2) filters strictly by !baseline.nameJa.
    await panel.getByRole('button', { name: 'Missing (2)', exact: true }).click()
    await expect(panel.locator('[data-character-name-row]')).toHaveCount(2)
    await panel.getByRole('button', { name: 'All', exact: true }).click()
    await expect(panel.locator('[data-character-name-row]')).toHaveCount(3)

    // Promote first alias into Japanese name and save dirty-only row (Search aliases input is removed).
    const promoteButton = panel.getByRole('button', { name: 'Use "明石繆"', exact: true })
    await expect(promoteButton).toBeVisible()
    await promoteButton.click()
    await expect(promoteButton).toHaveCount(0)
    await expect(panel.getByLabel('Ak*shi Myu Japanese name', { exact: true })).toHaveValue('明石繆')

    const saveButton = panel.getByRole('button', { name: 'Save character names', exact: true })
    await expect(saveButton).toBeEnabled()
    await saveButton.click()
    await expect.poll(() => savedBodies.length).toBe(1)
    expect(savedBodies[0]).toEqual({
      rows: [
        {
          id: 1,
          nameJa: '明石繆',
          searchAliases: ['Myuu'],
        },
      ],
    })
  })
})
