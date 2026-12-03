import { expect, test } from '@playwright/test'

for (const width of [320, 390, 1280]) {
  test(`alias sections preserve drafts and stable controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({
      colorScheme: width === 390
        ? 'dark'
        : 'light',
    })
    let failSave = true
    let savedRows: unknown
    const payload = {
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
    await page.route('**/api/admin/**', async (route) => {
      const request = route.request()
      if (new URL(request.url()).pathname.endsWith('/aliases/bootstrap')) {
        await route.fulfill({ json: payload })
        return
      }
      if (request.method() === 'POST' && request.url().endsWith('/keyword-aliases/batch')) {
        savedRows = request.postDataJSON().rows
        if (failSave) {
          await route.fulfill({
            status: 400,
            json: {
              status: 'error',
              message: 'Fixture alias save rejected. '.repeat(25),
            },
          })
          return
        }
        payload.keywordAliases[0].aliases = ['Changed alias']
        await route.fulfill({
          json: { status: 'success', message: 'Saved.' },
        })
        return
      }
      await route.fulfill({
        status: 404,
        json: { message: 'Unexpected fixture request' },
      })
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
    await page.getByText('Unable to save keyword aliases.', { exact: false }).click()
    expect(await geometry()).toEqual(before)
    expect(savedRows).toEqual([
      { baseKeyword: 'Full body', aliases: 'Changed alias' },
    ])
    await expect(field).toHaveValue('Changed alias')
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Dismiss notification' }).click()
    failSave = false
    await save.click()
    await expect(save).toBeDisabled()
    await expect(field).toHaveValue('Changed alias')
    await page.getByRole('tab', { name: 'Character' }).click()
    await expect(page.getByLabel('Lucia aliases', { exact: true })).toHaveValue('Unsaved character draft')
  })
}

for (const width of [320, 390, 1280]) {
  test(`alias suggestions, Missing filter, and multi-column layout fit cleanly at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({
      colorScheme: width === 390
        ? 'dark'
        : 'light',
    })
    const payload = {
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
      ],
      keywordAliases: [
        { baseKeyword: 'Hoshimachi Suisei', aliases: [], commissionCount: 4 },
        { baseKeyword: 'isj', aliases: [], commissionCount: 6 },
      ],
    }

    await page.route('**/api/admin/**', async (route) => {
      const request = route.request()
      const pathname = new URL(request.url()).pathname
      if (pathname.endsWith('/aliases/bootstrap')) {
        await route.fulfill({ json: payload })
        return
      }
      if (pathname.endsWith('/aliases/suggest') && request.method() === 'POST') {
        const body = request.postDataJSON() as { kind: 'creator' | 'keyword', items: string[] }
        if (body.kind === 'creator') {
          await route.fulfill({
            json: {
              kind: 'creator',
              mode: 'llm_web_search',
              webSearchFallback: false,
              notice: null,
              suggestions: body.items.map(term => ({
                term,
                aliases: ['UnoRyoku'],
                source: 'web_search',
                reason: 'Official Pixiv romanization',
              })),
            },
          })
          return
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
              : {
                  term,
                  aliases: ['星街すいせい'],
                  source: 'llm',
                  reason: 'Japanese name',
                }),
          },
        })
        return
      }
      if (pathname.endsWith('/aliases/batch') && request.method() === 'POST') {
        payload.creatorAliases[1]!.aliases = ['UnoRyoku']
        await route.fulfill({
          json: { status: 'success', message: 'Creator aliases saved.' },
        })
        return
      }
      await route.fulfill({
        status: 404,
        json: { message: 'Unexpected fixture request' },
      })
    })

    await page.goto('/aliases')
    await expect(page.getByRole('button', { name: /Suggest/ })).toHaveCount(0)

    await page.getByRole('tab', { name: 'Creator' }).click()
    await page.getByRole('button', { name: 'Missing (1)', exact: true }).click()
    await expect(page.getByLabel('七市 aliases', { exact: true })).toHaveCount(0)
    await expect(page.getByLabel('温野りょく aliases', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Suggest alias for 温野りょく', exact: true }).click()
    await expect(page.getByText('Web search · Official Pixiv romanization')).toBeVisible()
    await page.getByRole('button', { name: 'Accept', exact: true }).click()
    await expect(page.getByLabel('温野りょく aliases', { exact: true })).toHaveValue('UnoRyoku')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    await page.getByRole('button', { name: 'Save creator aliases', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Save creator aliases', exact: true })).toBeDisabled()

    await page.getByRole('tab', { name: 'Keyword' }).click()
    await page.getByRole('button', { name: 'Suggest missing (2)', exact: true }).click()
    await expect(page.getByText('1 suggestion ready to review')).toBeVisible()
    await page.getByRole('button', { name: 'Accept all', exact: true }).click()
    await expect(page.getByLabel('Hoshimachi Suisei aliases', { exact: true })).toHaveValue('星街すいせい')
    await expect(page.getByText('No alias suggested · Personal abbreviation')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}
