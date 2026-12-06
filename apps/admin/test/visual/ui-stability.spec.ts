import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow, CommissionRow } from '@commission-index/domain'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const commissions: CommissionRow[] = [1, 2].map(id => ({
  id,
  publicId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  characterId: id,
  characterName: `Character ${id}`,
  commissionDate: '2026-09-29',
  creatorName: 'Artist',
  workGroupId: id === 1
    ? 'existing-group'
    : null,
  partNumber: id === 1
    ? 2
    : null,
  fileName: `asset-${id}`,
  design: 'https://example.com/design',
  description: null,
  keyword: 'studio, skeb',
  links: ['https://example.com/work'],
  hidden: false,
}))

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function mockApi(page: Page, firstCharacterCount = 1) {
  const rows: CommissionRow[] = [
    ...Array.from({ length: firstCharacterCount }, (_, index) => ({
      ...commissions[0],
      id: index === 0
        ? 1
        : index + 2,
      publicId: `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
    })),
    commissions[1],
  ]
  if (rows[0]?.id === 1)
    rows[0].publicId = commissions[0].publicId
  const control = {
    bootstrapGate: Promise.resolve(),
    characterGate: Promise.resolve(),
    suggestionGate: Promise.resolve(),
    aliasesGate: Promise.resolve(),
    rebuildGate: Promise.resolve(),
    rebuildRequests: 0,
    mutations: [] as Array<{ path: string, body: unknown }>,
    bootstrapRequests: 0,
    characterRequests: 0,
    archivedCharacter: false,
    secondCharacterName: 'Character 2',
  }

  await page.route('**/build-info.json', async (route) => {
    const now = new Date().toISOString()
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: {
        dataRevision: 'fixture',
        dataExportedAt: now,
        codeSha: null,
        builtAt: now,
      },
    })
  })

  await page.route('**/api/admin/**', async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (pathname.endsWith('/health')) {
      await route.fulfill({
        json: { status: 'ok', message: 'Fixture connection ready.' },
      })
      return
    }
    if (pathname.endsWith('/aliases/bootstrap')) {
      await control.aliasesGate
      await route.fulfill({
        json: {
          characterAliases: [
            {
              characterName: 'Character 1',
              commissionCount: 1,
              aliases: ['First'],
            },
          ],
          creatorAliases: [
            {
              creatorName: '七市',
              commissionCount: 2,
              aliases: ['Nanashi', 'Nana'],
            },
          ],
          keywordAliases: [
            {
              baseKeyword: 'studio',
              commissionCount: 2,
              aliases: ['workshop'],
            },
          ],
        },
      })
      return
    }
    if (pathname.endsWith('/suggestion')) {
      await control.suggestionGate
      if (request.method() === 'GET') {
        await route.fulfill({
          json: {
            featuredKeywords: ['Summer', 'Winter'],
            keywordOptions: [
              'Summer',
              'Winter',
              'Spring',
              'Autumn',
              'Rain',
              'Snow',
            ],
          },
        })
      }
      else {
        control.mutations.push({
          path: pathname,
          body: request.postDataJSON(),
        })
        await route.fulfill({
          json: { status: 'success', message: 'Suggestions saved.' },
        })
      }
      return
    }
    if (pathname.endsWith('/rebuild')) {
      control.rebuildRequests++
      await control.rebuildGate
      await route.fulfill({
        json: {
          status: 'success',
          message: 'Queued.',
          dispatchedAt: new Date().toISOString(),
        },
      })
      return
    }
    if (pathname.endsWith('/bootstrap')) {
      control.bootstrapRequests++
      await control.bootstrapGate
      const characters: CharacterRow[] = commissions.map(row => ({
        id: row.characterId,
        name: row.id === 2
          ? control.secondCharacterName
          : row.characterName,
        status: row.id === 2 && control.archivedCharacter
          ? 'archived'
          : 'active',
        sortOrder: row.id,
        commissionCount: row.id === 1
          ? firstCharacterCount
          : 1,
      }))
      const commissionSearchRows: AdminCommissionSearchRow[] = rows.map(row => ({
        ...row,
        links: JSON.stringify(row.links),
      }))
      const bootstrap: AdminBootstrapData = {
        characters,
        commissionSearchRows,
        creatorAliases: [],
      }
      await route.fulfill({ json: bootstrap })
      return
    }
    if (/characters\/\d+\/commissions$/.test(pathname)) {
      control.characterRequests++
      await control.characterGate
      await route.fulfill({
        json: {
          commissions: rows.filter(row => pathname.includes(`/characters/${row.characterId}/`)),
        },
      })
      return
    }
    if (pathname.endsWith('/source-image')) {
      await route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="525"><rect width="1280" height="525" fill="#d7dce0"/></svg>',
      })
      return
    }
    if (request.method() !== 'GET') {
      await route.fulfill({
        status: 400,
        json: {
          status: 'error',
          message: 'Fixture save rejected. '.repeat(12),
        },
      })
      return
    }
    await route.fulfill({
      status: 404,
      json: { message: 'Unexpected fixture API' },
    })
  })
  return control
}

async function relativeBox(locator: Locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const form = element.closest('form')?.getBoundingClientRect()
    return {
      x: box.x,
      y: box.y - (form?.y ?? 0),
      width: box.width,
      height: box.height,
    }
  })
}

async function waitForMaintenanceReady(page: Page, path: string) {
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  if (path === '/')
    await expect(page.getByRole('region', { name: 'Collection summary' })).toHaveAttribute('aria-busy', 'false')
  if (path === '/edit')
    await expect(page.getByRole('button', { name: 'Add entry for Character 1', exact: true })).toBeVisible()
  if (path === '/aliases')
    await expect(page.getByLabel('Character 1 aliases', { exact: true })).toBeEnabled()
  if (path === '/suggestion')
    await expect(page.getByRole('button', { name: 'Save suggestions' })).toBeEnabled()
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).length), { timeout: 3000 }).toBe(0)
}

async function collectWorkspaceBoundaries(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main')!
    const content = main.querySelector(':scope > div')!
    const surface = [...content.children].find(element => element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))!
    const elements = {
      main,
      header: main.querySelector(':scope > header')!,
      heading: main.querySelector('h1')!,
      content,
      surface,
    }
    return Object.fromEntries(Object.entries(elements).map(([name, element]) => {
      const { left, right, width } = element.getBoundingClientRect()
      return [
        name,
        { left, right, width },
      ]
    })) as Record<keyof typeof elements, { left: number, right: number, width: number }>
  })
}

const backdropClick = {
  position: { x: 10, y: 10 },
}

test.describe('HiDPI 2560x1440 DPR2 light', () => {
  test.use({
    viewport: { width: 2560, height: 1440 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
  })

  test('continuous SPA navigation keeps shared workspace boundaries', async ({ page }) => {
    await mockApi(page, 18)
    let unloadCount = 0
    await page.exposeFunction('recordWorkspaceUnload', () => {
      unloadCount++
    })
    await page.goto('/')
    await page.evaluate(() => {
      addEventListener('beforeunload', () => {
        void (window as unknown as { recordWorkspaceUnload: () => Promise<void> }).recordWorkspaceUnload()
      })
    })
    const documentHandle = await page.evaluateHandle(() => document)
    const routes = [
      { path: '/', label: 'Overview' },
      { path: '/edit', label: 'Create & Edit' },
      { path: '/aliases', label: 'Aliases' },
      { path: '/suggestion', label: 'Suggestion' },
    ]
    const measurements: Array<{ path: string, boundaries: Awaited<ReturnType<typeof collectWorkspaceBoundaries>> }> = []
    for (const [index, route] of routes.entries()) {
      if (index > 0) {
        await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: route.label, exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`${route.path}$`))
      }
      await waitForMaintenanceReady(page, route.path)
      if (route.path === '/edit') {
        await page.locator('[data-character-section]').first().locator('button[aria-controls$="-panel"]').click()
        await expect(page.locator('[data-commission-id]')).toHaveCount(18)
      }
      const boundaries = await collectWorkspaceBoundaries(page)
      measurements.push({ path: route.path, boundaries })
      expect(await page.evaluate(handle => handle === document, documentHandle)).toBe(true)
      expect(unloadCount).toBe(0)
      expect(await page.evaluate(() => devicePixelRatio)).toBe(2)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(2560)
      const baseline = measurements[0].boundaries
      for (const name of Object.keys(boundaries) as Array<keyof typeof boundaries>) {
        expect(Math.abs(boundaries[name].left - baseline[name].left)).toBeLessThanOrEqual(1)
        expect(Math.abs(boundaries[name].right - baseline[name].right)).toBeLessThanOrEqual(1)
      }
      for (const name of ['heading', 'content', 'surface'] as const) {
        expect(Math.abs(boundaries[name].left - boundaries.header.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(boundaries[name].right - boundaries.header.right)).toBeLessThanOrEqual(1)
      }
      if (route.path === '/edit') {
        const cards = await page.locator('[data-commission-id]').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top))
        expect(cards.filter(top => Math.abs(top - cards[0]) < 1)).toHaveLength(5)
      }
    }
    await documentHandle.dispose()
  })
})

test('legacy /create redirect and create/edit drawers align fields, float notices, and guard dirty drafts with Character menu open', async ({ page }) => {
  await mockApi(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/create')
  await expect(page).toHaveURL(/\/edit$/)

  // Open Edit drawer: verify short ID placement, alignment, part toggle, floating error, and backdrop discard with menu open.
  const firstSection = page.locator('[data-character-section]').first()
  await firstSection.locator('button[aria-controls$="-panel"]').click()
  await firstSection.locator('[data-commission-id]').click()
  const editDialog = page.getByRole('dialog')
  await page.evaluate(() => document.fonts.ready)

  const identity = editDialog.locator('[data-commission-public-id]')
  await expect(identity).toHaveText('#0000000')
  const character = editDialog.getByRole('combobox', { name: 'Character', exact: true })
  const links = editDialog.getByRole('textbox', { name: 'Links (optional, one per line)', exact: true })
  const creator = editDialog.getByRole('textbox', { name: 'Creator (optional)', exact: true })
  const keyword = editDialog.getByRole('textbox', { name: 'Keywords (optional, comma-separated, search-only)', exact: true })
  const boxes = await Promise.all([character, links, creator, keyword].map(relativeBox))
  expect(boxes[0].x).toBe(boxes[1].x)
  expect(boxes[1].x).toBe(boxes[3].x)
  expect(boxes[2].x + boxes[2].width).toBeCloseTo(boxes[1].x + boxes[1].width, 1)

  const checkbox = editDialog.getByRole('checkbox', { name: 'Part of a multi-part work' })
  await expect(checkbox).toBeChecked()
  await checkbox.uncheck()
  await expect(editDialog.getByRole('spinbutton', { name: 'Part number' })).toHaveCount(0)
  await checkbox.check()
  await expect(editDialog.getByRole('spinbutton', { name: 'Part number' })).toHaveValue('2')

  const save = editDialog.getByRole('button', { name: 'Save changes', exact: true })
  const saveBefore = await relativeBox(save)
  await save.click()
  await expect(editDialog.getByText('Unable to update commission.')).toBeVisible()
  expect(await relativeBox(save)).toEqual(saveBefore)
  await editDialog.getByRole('button', { name: 'Dismiss notification' }).click()

  // Dirty edit + open Character menu + backdrop click prompts discard confirmation.
  await character.click()
  await page.getByRole('option', { name: 'Character 2', exact: true }).click()
  await character.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.locator('[data-dialog-overlay="sheet"]').click(backdropClick)
  const confirmation = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
  await expect(confirmation.getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await confirmation.getByRole('button', { name: 'Keep editing' }).click()
  await expect(character).toHaveText('Character 2')
  await page.locator('[data-dialog-overlay="sheet"]').click(backdropClick)
  await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(editDialog).toBeHidden()

  // Create drawer at desktop width: pre-selected clean close via backdrop, then check 320px layout & duplicate warning.
  await page.getByRole('button', { name: 'Add entry for Character 2', exact: true }).click()
  const createDialog = page.getByRole('dialog', { name: 'New commission' })
  await expect(createDialog.getByRole('combobox', { name: 'Character', exact: true })).toHaveText('Character 2')
  await page.locator('[data-dialog-overlay="sheet"]').click(backdropClick)
  await expect(page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toHaveCount(0)
  await expect(createDialog).toBeHidden()

  await page.setViewportSize({ width: 320, height: 844 })
  await page.getByRole('button', { name: 'Add entry for Character 2', exact: true }).click()
  await createDialog.getByRole('textbox', { name: 'Delivery date', exact: true }).fill('2026-09-29')
  const createSave = createDialog.getByRole('button', { name: 'Save commission', exact: true })
  const createSaveBefore = await relativeBox(createSave)
  await createDialog.getByRole('textbox', { name: 'Creator (optional)', exact: true }).fill('Artist')
  await expect(createDialog.locator('[data-notice-viewport="dialog"] summary').filter({ hasText: 'possible duplicate' })).toBeVisible()
  expect(await relativeBox(createSave)).toEqual(createSaveBefore)
  expect(await createDialog.evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(320)
  await createDialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Discard', exact: true }).click()
})

test('cold character headers, expanded grid, and lazy search preserve geometry', async ({ page }) => {
  const control = await mockApi(page, 7)
  const gate = deferred()
  control.bootstrapGate = gate.promise
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.goto('/edit')
  await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  const skeleton = page.locator('[data-character-skeleton]').first()
  await expect(skeleton).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})))
  })
  const skeletonBox = await skeleton.boundingBox()
  gate.resolve()
  await waitForMaintenanceReady(page, '/edit')
  const first = page.locator('[data-character-id="1"]')
  const headerBox = await first.boundingBox()
  expect(Math.abs(headerBox!.height - skeletonBox!.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(headerBox!.width - skeletonBox!.width)).toBeLessThanOrEqual(1)

  // Expanded character grid keeps the following section y stable; search stays lazy until clicking a result.
  await page.setViewportSize({ width: 768, height: 1000 })
  await page.addStyleTag({ content: 'html { font-size: 100%; }' })
  const charGate = deferred()
  control.characterGate = charGate.promise
  const following = page.locator('[data-character-section]').nth(1)
  await first.locator('button[aria-controls$="-panel"]').click()
  await expect.poll(() => control.characterRequests).toBe(1)
  const yBefore = await following.evaluate(element => element.getBoundingClientRect().y + window.scrollY)
  charGate.resolve()
  await expect(first.locator('[data-commission-id]')).toHaveCount(7)
  expect(await following.evaluate(element => element.getBoundingClientRect().y + window.scrollY)).toBeCloseTo(yBefore, 1)

  const requests = control.characterRequests
  await page.getByRole('searchbox', { name: 'Search commissions' }).fill('Character 2')
  const matchButton = page.getByRole('button').filter({ hasText: 'Character 2 ·' })
  await expect(matchButton).toBeVisible()
  expect(control.characterRequests).toBe(requests)
  await matchButton.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(control.characterRequests).toBe(requests + 1)
})

test('normal motion retains page, disclosure and dialog animations', async ({ page }) => {
  await mockApi(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Collection summary' })).toHaveAttribute('aria-busy', 'false')
  await page.getByRole('link', { name: 'Create & Edit', exact: true }).click()
  await expect(page.locator('#admin-content > div')).toHaveCSS('animation-name', 'tabFade')
  const first = page.locator('[data-character-section]').first()
  await first.locator('button[aria-controls$="-panel"]').click()
  await expect(first.locator('[id$="-panel"]')).toHaveCSS('transition-duration', '0.2s')
  await first.locator('[data-commission-id]').click()
  await expect(page.getByRole('dialog')).toHaveCSS('animation-name', 'dialog-content-in')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.getByRole('dialog')).toHaveCSS('animation-name', 'none')
})

test('reload restores a long-list anchor after delayed data without another scroll jump', async ({ page }) => {
  const control = await mockApi(page, 30)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/edit')
  const first = page.locator('[data-character-section]').first()
  await first.locator('button[aria-controls$="-panel"]').click()
  await expect(first.locator('[data-commission-id]')).toHaveCount(30)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo(0, 1200))
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('admin-dashboard-scroll') ?? '{}').top)).toBe(1200)
  const anchor = await page.evaluate(() => JSON.parse(sessionStorage.getItem('admin-dashboard-scroll')!).anchor as { id: number, offset: number })
  const gate = deferred()
  control.characterGate = gate.promise
  await page.reload()
  await expect.poll(() => control.characterRequests).toBe(2)
  gate.resolve()
  await expect(first.locator('[data-commission-id]')).toHaveCount(30)
  await expect.poll(() => page.locator(`[data-commission-id="${anchor.id}"]`).evaluate(element => element.getBoundingClientRect().top)).toBeCloseTo(anchor.offset, 0)
  const restoredTop = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 100)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(restoredTop)
})

test('character rename cancel, archive reorder roundtrip, and doubled mobile text keep archived status icon visible', async ({ page }) => {
  const width = 320
  const control = await mockApi(page)
  await page.route('**/api/admin/characters/order', async (route) => {
    const body = route.request().postDataJSON() as { active: number[], archived: number[] }
    control.mutations.push({ path: '/characters/order', body })
    control.archivedCharacter = body.archived.includes(2)
    await route.fulfill({
      json: { status: 'success', message: 'Order saved.' },
    })
  })
  await page.setViewportSize({ width, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/edit')

  // Rename cancel leaves mutations untouched.
  await page.getByRole('button', { name: 'More actions for Character 1', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Name for Character 1', exact: true })
  await input.fill('Cancelled name')
  await page.getByRole('button', { name: 'Cancel renaming Character 1', exact: true }).click()
  await expect(input).toHaveCount(0)
  expect(control.mutations).toHaveLength(0)

  // Archive Character 2 and verify long archived name with 200% text has no clipping/overflow.
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Reorder characters', exact: true }).click()
  await page.getByRole('button', { name: 'Move Character 2 down', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => control.bootstrapRequests).toBe(2)

  const secondCharacter = page.locator('[data-character-id="2"]')
  await expect(secondCharacter).toHaveAttribute('data-character-status', 'archived')
  await expect(secondCharacter.locator('[data-character-status-icon]')).toBeVisible()
  await expect(page.locator('[data-stale-divider]')).toHaveText('Archived (1)')

  // Restore Character 2, then verify doubled-text long archived layout independently.
  await page.getByRole('button', { name: 'Move Character 2 up', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => control.bootstrapRequests).toBe(3)
  await expect(secondCharacter).toHaveAttribute('data-character-status', 'active')

  control.archivedCharacter = true
  control.secondCharacterName = 'A very long archived character name '.repeat(5)
  await page.reload()
  await waitForMaintenanceReady(page, '/edit')
  await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  await page.evaluate(() => document.fonts.ready)
  await secondCharacter.locator('[data-character-status-icon]').scrollIntoViewIfNeeded()
  const layout = await secondCharacter.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const icon = element.querySelector<SVGSVGElement>('[data-character-status-icon]')!.getBoundingClientRect()
    return {
      documentWidth: document.documentElement.scrollWidth,
      iconInside: icon.left >= bounds.left && icon.right <= bounds.right,
    }
  })
  expect(layout.documentWidth).toBe(width)
  expect(layout.iconInside).toBe(true)
})

test('overview keeps publish card stable at 390px and 320px and queues publishing once', async ({ page }) => {
  const control = await mockApi(page)
  for (const width of [390, 320]) {
    const gate = deferred()
    control.bootstrapGate = gate.promise
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    const rebuild = page.getByRole('button', { name: 'Rebuild website', exact: true })
    await expect(rebuild).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const before = await rebuild.boundingBox()
    gate.resolve()
    await expect(page.getByRole('region', { name: 'Collection summary' })).toHaveAttribute('aria-busy', 'false')
    expect(await rebuild.boundingBox()).toEqual(before)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }

  const publishing = deferred()
  control.rebuildGate = publishing.promise
  await page.getByRole('button', { name: 'Rebuild website', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Queueing…' })).toBeDisabled()
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Create & Edit', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Checking…' })).toBeDisabled()
  await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Overview', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Queueing…' })).toBeDisabled()
  expect(control.rebuildRequests).toBe(1)
  publishing.resolve()
  await expect(page.getByRole('region', { name: 'Publish website' }).getByRole('status')).toHaveText('Website updated and confirmed live.')
})

test('suggestion preserves editor geometry, reorder, drag, and manual additions', async ({ page }) => {
  const control = await mockApi(page)
  await page.goto('/suggestion')
  const list = page.getByRole('list', { name: 'Featured keyword order' })
  await page.getByRole('button', { name: 'Drag Winter', exact: true }).dragTo(page.getByRole('button', { name: 'Drag Summer', exact: true }))
  await expect(list.getByRole('listitem').first()).toContainText('Winter')

  const gate = deferred()
  control.suggestionGate = gate.promise
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto('/suggestion')
  const save = page.getByRole('button', { name: 'Save suggestions', exact: true })
  await expect(save).toBeDisabled()
  await page.evaluate(() => document.fonts.ready)
  const before = await relativeBox(save)
  gate.resolve()
  await expect(save).toBeEnabled()
  expect(await relativeBox(save)).toEqual(before)
  await page.getByRole('button', { name: 'Move Winter up', exact: true }).click()
  await page.getByRole('textbox', { name: 'Add a keyword', exact: true }).fill('Custom keyword')
  await page.getByRole('textbox', { name: 'Add a keyword', exact: true }).press('Enter')
  expect(control.mutations).toHaveLength(0)
  await expect(page.getByRole('button', { name: 'Remove Custom keyword' })).toBeVisible()
  expect(await relativeBox(save)).toEqual(before)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await save.click()
  await expect.poll(() => control.mutations.length).toBe(1)
  expect(control.mutations[0].body).toEqual({
    keywords: ['Winter', 'Summer', 'Custom keyword'],
  })
})

test('mobile workspace, doubled desktop text, and short viewport skip link stay usable', async ({ page }) => {
  await mockApi(page, 6)
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of [
    '/',
    '/edit',
    '/aliases',
    '/suggestion',
  ]) {
    await page.setViewportSize({ width: 320, height: 1000 })
    await page.goto(path)
    await waitForMaintenanceReady(page, path)
    const nav = page.getByRole('navigation', { name: 'Admin sections' })
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.addStyleTag({ content: 'html { font-size: 200%; }' })
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280)
    const clipped = await page.locator('main button, main a').evaluateAll(elements => elements.filter(element => element instanceof HTMLElement && element.offsetWidth > 0 && element.scrollWidth > element.clientWidth + 1).map(element => element.textContent?.trim()))
    expect(clipped).toEqual([])
    await page.addStyleTag({ content: 'html { font-size: 100%; }' })
  }

  await page.setViewportSize({ width: 1280, height: 300 })
  await page.goto('/edit')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  const publicLink = page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: 'Public Site' }).filter({ visible: true })
  await publicLink.focus()
  await expect(publicLink).toBeInViewport()
})
