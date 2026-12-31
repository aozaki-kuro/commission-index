import type { AdminBootstrapData, AdminCommissionSearchRow, CharacterRow, CommissionRow } from '@commission-index/domain'
import type { Locator, Page } from '@playwright/test'
import type { MockAdminApiCapture } from './helpers'
import { expect, test } from '@playwright/test'
import { fixtureAliases, fixtureCommissions, fixtureSuggestion, mockAdminApi } from './helpers'

const baseCommissions: CommissionRow[] = [
  {
    ...fixtureCommissions[0]!,
    id: 1,
    characterId: 1,
    characterName: 'Character 1',
    commissionDate: '2026-09-29',
    creatorName: 'Artist',
    workGroupId: 'existing-group',
    partNumber: 2,
    keyword: 'studio, skeb',
    links: ['https://example.com/work'],
  },
  {
    ...fixtureCommissions[2]!,
    id: 2,
    characterId: 2,
    characterName: 'Character 2',
    commissionDate: '2026-09-29',
    creatorName: 'Artist',
    workGroupId: null,
    partNumber: null,
    keyword: 'studio, skeb',
    links: ['https://example.com/work'],
  },
]

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

async function mockApi(page: Page, firstCharacterCount = 1, options?: { archivedSecond?: boolean, secondName?: string }) {
  const rows: CommissionRow[] = [
    ...Array.from({ length: firstCharacterCount }, (_, index) => ({
      ...baseCommissions[0]!,
      id: index === 0
        ? 1
        : index + 2,
      publicId: index === 0
        ? baseCommissions[0]!.publicId
        : `00000000-0000-4000-8000-${String(index + 10).padStart(12, '0')}`,
    })),
    baseCommissions[1]!,
  ]
  let capture!: MockAdminApiCapture
  const control = {
    bootstrapGate: Promise.resolve(),
    suggestionGate: Promise.resolve(),
    aliasesGate: Promise.resolve(),
    archivedCharacter: options?.archivedSecond ?? false,
    secondCharacterName: options?.secondName ?? 'Character 2',
    get bootstrapRequests() { return capture.bootstrapRequests },
    get characterRequests() { return capture.characterRequests },
  }

  capture = await mockAdminApi(page, {
    aliases: {
      ...fixtureAliases,
      characterAliases: [
        {
          id: 1,
          name: 'Character 1',
          nameJa: null,
          nameZhTw: null,
          searchAliases: ['First'],
          status: 'active',
          sortOrder: 1,
          commissionCount: 1,
        },
      ],
    },
    aliasesGate: () => control.aliasesGate,
    bootstrap: (): AdminBootstrapData => {
      const characters: CharacterRow[] = baseCommissions.map(row => ({
        id: row.characterId,
        name: row.id === 2
          ? control.secondCharacterName
          : row.characterName,
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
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
      return { characters, commissionSearchRows, creatorAliases: [] }
    },
    bootstrapGate: () => control.bootstrapGate,
    buildInfoNow: true,
    suggestion: fixtureSuggestion,
    suggestionGate: () => control.suggestionGate,
    unexpectedMutationMessage: 'Fixture save rejected. '.repeat(12),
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
    await expect(page.getByLabel('Japanese name for Character 1', { exact: true })).toBeEnabled()
  if (path === '/featured') {
    await expect(page.getByRole('heading', { level: 2, name: 'Opening lead plate' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save suggestions' })).toBeEnabled()
  }
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).length), { timeout: 3000 }).toBe(0)
}

async function collectWorkspaceBoundaries(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main')!
    const content = main.querySelector(':scope > div')!
    const surface = [...content.children].find(el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))!
    const elements = {
      main,
      header: main.querySelector(':scope > header')!,
      heading: main.querySelector('h1')!,
      content,
      surface,
    }
    return Object.fromEntries(Object.entries(elements).map(([name, el]) => {
      const { left, right, width } = el.getBoundingClientRect()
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
      { path: '/featured', label: 'Featured' },
    ]
    const measurements: Array<Awaited<ReturnType<typeof collectWorkspaceBoundaries>>> = []
    for (const [index, route] of routes.entries()) {
      if (index > 0) {
        await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: route.label, exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`${route.path}$`))
      }
      await waitForMaintenanceReady(page, route.path)
      if (route.path === '/edit') {
        await expect(page.locator('[data-character-id="1"] [data-commission-id]')).toHaveCount(18)
      }
      const boundaries = await collectWorkspaceBoundaries(page)
      measurements.push(boundaries)
      expect(await page.evaluate(handle => handle === document, documentHandle)).toBe(true)
      expect(unloadCount).toBe(0)
      expect(await page.evaluate(() => devicePixelRatio)).toBe(2)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(2560)
      for (const name of Object.keys(boundaries) as Array<keyof typeof boundaries>) {
        expect(Math.abs(boundaries[name].left - measurements[0]![name].left)).toBeLessThanOrEqual(1)
        expect(Math.abs(boundaries[name].right - measurements[0]![name].right)).toBeLessThanOrEqual(1)
      }
      for (const name of ['heading', 'content', 'surface'] as const) {
        expect(Math.abs(boundaries[name].left - boundaries.header.left)).toBeLessThanOrEqual(1)
        expect(Math.abs(boundaries[name].right - boundaries.header.right)).toBeLessThanOrEqual(1)
      }
      if (route.path === '/edit') {
        const cards = await page.locator('[data-character-id="1"] [data-commission-id]').evaluateAll(els => els.map(el => el.getBoundingClientRect().top))
        expect(cards.filter(top => Math.abs(top - cards[0]!) < 1)).toHaveLength(5)
      }
    }
    await documentHandle.dispose()
  })
})

test('create/edit drawers align fields, float notices, layer Select over backdrop, and fit 320px', async ({ page }) => {
  await mockApi(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/create')
  await expect(page).toHaveURL(/\/edit$/)

  await page.locator('[data-character-section]').first().locator('[data-commission-id]').click()
  const editDialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')
  await page.evaluate(() => document.fonts.ready)

  await expect(editDialog.locator('[data-commission-public-id]')).toHaveText('#0000000')
  const character = editDialog.getByRole('combobox', { name: 'Character', exact: true })
  const links = editDialog.getByRole('textbox', { name: 'Links (optional, one per line)', exact: true })
  const creator = editDialog.getByRole('textbox', { name: 'Creator (optional)', exact: true })
  const keyword = editDialog.getByRole('textbox', { name: 'Keywords (optional, comma-separated, search-only)', exact: true })
  const boxes = await Promise.all([character, links, creator, keyword].map(relativeBox))
  expect(boxes[0].x).toBe(boxes[1].x)
  expect(boxes[1].x).toBe(boxes[3].x)
  expect(boxes[2].x + boxes[2].width).toBeCloseTo(boxes[1].x + boxes[1].width, 1)

  const save = editDialog.getByRole('button', { name: 'Save changes', exact: true })
  const saveBefore = await relativeBox(save)
  await save.click()
  await expect(editDialog.getByText('Unable to update commission.')).toBeVisible()
  expect(await relativeBox(save)).toEqual(saveBefore)
  await editDialog.getByRole('button', { name: 'Dismiss notification' }).click()

  // Outside press closes topmost Select listbox first; second backdrop click prompts dirty discard.
  await character.click()
  await page.getByRole('option', { name: 'Character 2', exact: true }).click()
  await character.click()
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.mouse.click(backdropClick.position.x, backdropClick.position.y)
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(editDialog).toBeVisible()
  await page.locator('[data-dialog-overlay="sheet"]').click(backdropClick)
  const confirmation = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })
  await expect(confirmation.getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(editDialog).toBeHidden()

  // Create drawer at 320px: duplicate warning floats without shifting Save button or overflowing horizontally.
  await page.setViewportSize({ width: 320, height: 844 })
  await page.getByRole('button', { name: 'Add entry for Character 2', exact: true }).click()
  const createDialog = page.getByRole('dialog', { name: 'New commission' })
  await createDialog.getByRole('textbox', { name: 'Delivery date', exact: true }).fill('2026-09-29')
  const createSave = createDialog.getByRole('button', { name: 'Save commission', exact: true })
  const createSaveBefore = await relativeBox(createSave)
  await createDialog.getByRole('textbox', { name: 'Creator (optional)', exact: true }).fill('Artist')
  await expect(createDialog.locator('[data-notice-viewport="dialog"] [data-slot="collapsible-trigger"]').filter({ hasText: 'possible duplicate' })).toBeVisible()
  expect(await relativeBox(createSave)).toEqual(createSaveBefore)
  expect(await createDialog.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(320)
})

test('cold character sections preserve skeleton-to-loaded geometry at 200% zoom with zero secondary fetches', async ({ page }) => {
  const control = await mockApi(page, 5)
  const gate = deferred()
  control.bootstrapGate = gate.promise
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.goto('/edit')
  await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  const skeleton = page.locator('[data-character-skeleton]').first()
  await expect(skeleton).toBeVisible()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})))
  })
  const skeletonBox = await skeleton.boundingBox()
  const skeletonHeaderBox = await skeleton.locator(':scope > div').first().boundingBox()
  gate.resolve()
  await waitForMaintenanceReady(page, '/edit')
  const first = page.locator('[data-character-id="1"]')
  const sectionBox = await first.boundingBox()
  const headerBox = await first.locator('header').boundingBox()
  expect(Math.abs(headerBox!.height - skeletonHeaderBox!.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(headerBox!.width - skeletonHeaderBox!.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(sectionBox!.height - skeletonBox!.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(sectionBox!.width - skeletonBox!.width)).toBeLessThanOrEqual(1)
  expect(control.characterRequests).toBe(0)
})

test('normal motion retains page and dialog animations', async ({ page }) => {
  await mockApi(page)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Collection summary' })).toHaveAttribute('aria-busy', 'false')
  await page.getByRole('link', { name: 'Create & Edit', exact: true }).click()
  await expect(page.locator('#admin-content > div')).toHaveCSS('animation-name', 'tabFade')
  const first = page.locator('[data-character-section]').first()
  await first.locator('[data-commission-id]').click()
  const editDialog = page.locator('[role="dialog"]:not([data-slot="toast-root"])')
  await expect(editDialog).toHaveCSS('transition-property', /opacity.*scale|scale.*opacity/)
  await expect(editDialog).toHaveCSS('transition-duration', '0.2s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(editDialog).toHaveCSS('transition-property', 'none')
})

test('reload restores a long-list anchor after delayed data without another scroll jump', async ({ page }) => {
  const control = await mockApi(page, 30)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/edit')
  const first = page.locator('[data-character-section]').first()
  await expect(first.locator('[data-commission-id]')).toHaveCount(30)
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => window.scrollTo(0, 1200))
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('admin-dashboard-scroll') ?? '{}').top)).toBe(1200)
  const anchor = await page.evaluate(() => JSON.parse(sessionStorage.getItem('admin-dashboard-scroll')!).anchor as { id: number, offset: number })

  const bootstrapBeforeReload = control.bootstrapRequests
  const gate = deferred()
  control.bootstrapGate = gate.promise
  await page.reload()
  await expect.poll(() => control.bootstrapRequests).toBeGreaterThan(bootstrapBeforeReload)
  gate.resolve()
  await expect(first.locator('[data-commission-id]')).toHaveCount(30)
  await expect.poll(() => page.locator(`[data-commission-id="${anchor.id}"]`).evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(anchor.offset, 0)
  expect(control.characterRequests).toBe(0)
  const restoredTop = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 100)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(restoredTop)
})

test('character manager menu z-index, doubled 320px text, and 320×568 short viewport stay usable', async ({ page }) => {
  const width = 320
  const longArchivedName = 'A very long archived character name '.repeat(5)
  await mockApi(page, 1, { archivedSecond: true, secondName: longArchivedName })
  await page.setViewportSize({ width, height: 1000 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/edit')
  await waitForMaintenanceReady(page, '/edit')
  await page.addStyleTag({ content: 'html { font-size: 200%; }' })
  await page.evaluate(() => document.fonts.ready)

  const secondCharacter = page.locator('[data-character-id="2"]')
  await secondCharacter.locator('[data-character-status-icon]').scrollIntoViewIfNeeded()
  const mainLayout = await secondCharacter.evaluate((el) => {
    const bounds = el.getBoundingClientRect()
    const icon = el.querySelector<SVGSVGElement>('[data-character-status-icon]')!.getBoundingClientRect()
    return { documentWidth: document.documentElement.scrollWidth, iconInside: icon.left >= bounds.left && icon.right <= bounds.right }
  })
  expect(mainLayout.documentWidth).toBeLessThanOrEqual(width)
  expect(mainLayout.iconInside).toBe(true)

  const mainClipped = await page.locator('main button, main a').evaluateAll(els =>
    els.filter(el => el instanceof HTMLElement && el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent?.trim()),
  )
  expect(mainClipped).toEqual([])

  // Row dropdown menu hits on top of sheet dialog; 320×568 short viewport keeps body scrollable and Done reachable.
  await page.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Characters', exact: true }).click()
  const managerDialog = page.getByRole('dialog', { name: 'Manage characters' })
  await expect(managerDialog).toBeVisible()

  await managerDialog.getByRole('button', { name: 'More actions for Character 1', exact: true }).click()
  const renameItem = page.getByRole('menuitem', { name: 'Rename', exact: true })
  await expect(renameItem).toBeVisible()
  expect(await renameItem.evaluate((el) => {
    const b = el.getBoundingClientRect()
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)
    return Boolean(hit && (hit === el || el.contains(hit)))
  })).toBe(true)
  await page.keyboard.press('Escape')

  await page.setViewportSize({ width, height: 568 })
  const scrollBodyHeight = await managerDialog.locator('.overflow-y-auto:not([data-notice-viewport])').evaluate(el => el.clientHeight)
  expect(scrollBodyHeight).toBeGreaterThanOrEqual(100)
  const secondRow = managerDialog.locator('[data-character-manage-id="2"]')
  const lastRowActions = secondRow.getByRole('button', { name: /^More actions for / })
  await lastRowActions.scrollIntoViewIfNeeded()
  await expect(lastRowActions).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await managerDialog.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(managerDialog).toBeHidden()
})

test('overview publish card and featured suggestions keep skeleton-to-loaded geometry stable at 320px/390px', async ({ page }) => {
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

  const suggestionGate = deferred()
  control.suggestionGate = suggestionGate.promise
  await page.goto('/featured')
  const save = page.getByRole('button', { name: 'Save suggestions', exact: true })
  await expect(save).toBeDisabled()
  await page.evaluate(() => document.fonts.ready)
  const saveBefore = await relativeBox(save)
  suggestionGate.resolve()
  await expect(save).toBeEnabled()
  expect(await relativeBox(save)).toEqual(saveBefore)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('mobile 320px, doubled 200% desktop text, and short viewport skip link stay usable across all SPA routes', async ({ page }) => {
  await mockApi(page, 6)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 1000 })
  await page.goto('/')

  const routes = [
    { path: '/', label: 'Overview' },
    { path: '/edit', label: 'Create & Edit' },
    { path: '/aliases', label: 'Aliases' },
    { path: '/featured', label: 'Featured' },
  ]
  for (const [index, route] of routes.entries()) {
    await page.setViewportSize({ width: 320, height: 1000 })
    if (index > 0) {
      await page.getByRole('navigation', { name: 'Admin sections' }).getByRole('link', { name: route.label, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`${route.path}$`))
    }
    await waitForMaintenanceReady(page, route.path)
    await expect(page.getByRole('navigation', { name: 'Admin sections' }).locator('[aria-current="page"]')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.addStyleTag({ content: 'html { font-size: 200%; }' })
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280)
    const clipped = await page.locator('main button, main a').evaluateAll(els =>
      els.filter(el => el instanceof HTMLElement && el.offsetWidth > 0 && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent?.trim()),
    )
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

test.describe('touch Select trigger toggle close', () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  })

  test('tapping an open Select trigger a second time closes it instead of reopening', async ({ page }) => {
    await mockApi(page)
    await page.goto('/edit')
    await waitForMaintenanceReady(page, '/edit')

    const tapTrigger = async (locator: Locator) => {
      const box = (await locator.boundingBox())!
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    }
    const filterTrigger = page.getByRole('combobox', { name: 'Filter by character', exact: true })
    await tapTrigger(filterTrigger)
    await expect(page.getByRole('listbox')).toBeVisible()
    await tapTrigger(filterTrigger)
    await expect(page.getByRole('listbox')).toHaveCount(0)

    await page.getByRole('button', { name: 'More actions', exact: true }).tap()
    await page.getByRole('menuitem', { name: 'Characters', exact: true }).tap()
    const statusTrigger = page.getByRole('combobox', { name: 'New character status', exact: true })
    await expect(statusTrigger).toBeVisible()
    await tapTrigger(statusTrigger)
    await expect(page.getByRole('listbox')).toBeVisible()
    await tapTrigger(statusTrigger)
    await expect(page.getByRole('listbox')).toHaveCount(0)
  })
})
