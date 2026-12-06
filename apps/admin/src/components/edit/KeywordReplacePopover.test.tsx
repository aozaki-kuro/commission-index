// @vitest-environment jsdom
import type { AdminCommissionSearchRow } from '@commission-index/domain'
import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KeywordReplacePopover } from './KeywordReplacePopover'

const rows: AdminCommissionSearchRow[] = [1, 2].map(id => ({
  id,
  publicId: `00000000-0000-4000-8000-00000000000${id}`,
  characterId: 1,
  characterName: 'Character',
  commissionDate: '2026-09-29',
  creatorName: 'Creator',
  fileName: `asset-${id}`,
  workGroupId: id === 1
    ? '00000000-0000-4000-8000-000000000099'
    : null,
  partNumber: id === 1
    ? 2
    : null,
  keyword: 'old',
  hidden: false,
  links: id === 1
    ? '["https://example.com/a","https://example.com/b"]'
    : '[]',
}))

function KeywordReplaceHarness({ commissionSearchRows, onComplete }: { commissionSearchRows: AdminCommissionSearchRow[], onComplete: () => void }) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  return (
    <>
      <button ref={triggerRef} type="button" aria-label="Replace keywords" onClick={() => setOpen(true)}>Replace keywords</button>
      <KeywordReplacePopover open={open} onOpenChange={setOpen} commissionSearchRows={commissionSearchRows} onComplete={onComplete} returnFocusRef={triggerRef} />
    </>
  )
}

describe('keyword replacement metadata contract', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const fetchMock = vi.fn()
  const onComplete = vi.fn()
  const buttons = () => [
    ...document.querySelectorAll<HTMLButtonElement>('button'),
  ]
  const setField = (id: string, value: string) => act(async () => {
    const input = document.getElementById(id)!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const replace = () => act(async () => buttons().find(b => b.textContent?.trim() === 'Replace all')!.click())

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify({ status: 'success' })))
    onComplete.mockReset()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(<KeywordReplaceHarness commissionSearchRows={rows} onComplete={onComplete} />))
    await act(async () => buttons().find(b => b.getAttribute('aria-label') === 'Replace keywords')!.click())
    await setField('keyword-replace-find', 'old')
    await setField('keyword-replace-with', '$&x$$tag')
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  it('preserves full metadata PATCH fields including workGroupId/partNumber and writes literal $ text', async () => {
    await replace()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    for (const [index, row] of rows.entries()) {
      expect(JSON.parse(fetchMock.mock.calls[index]![1].body)).toMatchObject({
        workGroupId: row.workGroupId,
        partNumber: row.partNumber,
        characterId: row.characterId,
        commissionDate: row.commissionDate,
        creatorName: row.creatorName,
        hidden: row.hidden,
        links: (JSON.parse(row.links) as string[]).join('\n'),
        keyword: '$&x$$tag',
      })
    }
    expect(onComplete).toHaveBeenCalledTimes(1)
  })

  it('refreshes partial success, retains error feedback, and retries only unfinished rows', async () => {
    fetchMock
      .mockImplementationOnce(async () => new Response(JSON.stringify({ status: 'success' })))
      .mockImplementationOnce(async () => new Response(JSON.stringify({ status: 'error', message: 'Offline' }), { status: 503 }))
    await replace()
    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toContain('Offline')
    expect(document.body.textContent).toContain('1 commission matched')

    const refreshed = rows.map(r => (r.id === 1
      ? { ...r, keyword: '$&x$$tag' }
      : r))
    await act(async () => root.render(<KeywordReplaceHarness commissionSearchRows={refreshed} onComplete={onComplete} />))
    await replace()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[2]![0]).toContain('/commissions/2')
    expect(onComplete).toHaveBeenCalledTimes(2)
  })

  it('locks close while saving, renders errors in DialogNoticeSlot, and restores focus on cancel', async () => {
    let finish!: (response: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      finish = resolve
    }))
    await replace()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(buttons().find(b => b.getAttribute('aria-label') === 'Close')!.disabled).toBe(true)
    expect(buttons().find(b => b.textContent === 'Cancel')!.disabled).toBe(true)
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.querySelector('[role="dialog"]')).toBe(dialog)

    await act(async () => finish(new Response(JSON.stringify({ status: 'error', message: 'Offline' }), { status: 503 })))
    expect(dialog.querySelector('[data-notice-viewport="dialog"]')?.textContent).toContain('Offline')
    await act(async () => buttons().find(b => b.getAttribute('aria-label') === 'Dismiss notification')!.click())
    expect(dialog.textContent).not.toContain('Offline')
    await act(async () => buttons().find(b => b.textContent === 'Cancel')!.click())
    await act(async () => new Promise(resolve => setTimeout(resolve, 0)))
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Replace keywords')
  })
})
