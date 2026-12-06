import { describe, expect, it, vi } from 'vitest'
import {
  addCharacterAction,
  addCommissionAction,
  replaceCommissionSourceImageAction,
  saveHomeFeaturedKeywordsAction,
  saveKeywordAliasesBatchAction,
  updateCommissionAction,
} from './adminActions'
import { triggerRebuildDeploy } from './adminApi'

function successResponse() {
  return new Response(JSON.stringify({ status: 'success', message: 'Saved.' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('commission admin actions and API boundary', () => {
  it('posts date and creator metadata without fileName', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => successResponse())
    vi.stubGlobal('fetch', fetchMock)
    const formData = new FormData()
    formData.set('characterId', '3')
    formData.set('commissionDate', '2025-03-02')
    formData.set('creatorName', 'Artist')
    formData.set('workGroupId', 'new')
    formData.set('partNumber', '1')
    formData.set('fileName', '20250302_Artist')
    formData.set('sourceImage', new File(['image'], 'image.png', { type: 'image/png' }))

    expect((await addCommissionAction({ status: 'idle' }, formData)).status).toBe('success')
    expect(fetchMock).toHaveBeenCalledOnce()
    const body = fetchMock.mock.calls[0]![1]!.body as FormData
    expect(body.get('commissionDate')).toBe('2025-03-02')
    expect(body.get('creatorName')).toBe('Artist')
    expect(body.get('workGroupId')).toBe('new')
    expect(body.get('partNumber')).toBe('1')
    expect(body.has('fileName')).toBe(false)
  })

  it('patches nullable creator without renaming and replaces source image using only id and file', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => successResponse())
    vi.stubGlobal('fetch', fetchMock)

    const patchForm = new FormData()
    patchForm.set('id', '15')
    patchForm.set('characterId', '3')
    patchForm.set('commissionDate', '2025-03-02')
    patchForm.set('creatorName', '  ')
    patchForm.set('workGroupId', 'new')
    patchForm.set('partNumber', '2')
    expect((await updateCommissionAction({ status: 'idle' }, patchForm)).status).toBe('success')
    const patchBody = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))
    expect(patchBody).toMatchObject({
      characterId: 3,
      commissionDate: '2025-03-02',
      creatorName: null,
      workGroupId: 'new',
      partNumber: 2,
    })
    expect(patchBody).not.toHaveProperty('fileName')

    const replaceForm = new FormData()
    replaceForm.set('id', '15')
    replaceForm.set('commissionFileName', '20250302_Artist')
    replaceForm.set('sourceImage', new File(['image'], 'image.png', { type: 'image/png' }))
    expect((await replaceCommissionSourceImageAction(replaceForm)).status).toBe('success')
    const replaceBody = fetchMock.mock.calls[1]![1]!.body as FormData
    expect(replaceBody.get('id')).toBe('15')
    expect(replaceBody.get('sourceImage')).toBeInstanceOf(File)
    expect(replaceBody.has('commissionFileName')).toBe(false)
  })

  it.each([addCharacterAction, saveKeywordAliasesBatchAction, saveHomeFeaturedKeywordsAction])(
    'keeps network failures inside the single-attempt form error boundary',
    async (action) => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('Connection interrupted'))
      vi.stubGlobal('fetch', fetchMock)
      const formData = new FormData()
      formData.set('keywordsJson', JSON.stringify(['Summer']))
      await expect(action({ status: 'idle' }, formData)).resolves.toEqual({ status: 'error', message: 'Connection interrupted' })
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it('triggers rebuild deploy and surfaces JSON or HTTP error statuses', async () => {
    const payload = { status: 'success', message: 'Queued', dispatchedAt: '2026-10-09T10:00:00.000Z' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(payload))))
    await expect(triggerRebuildDeploy()).resolves.toEqual(payload)

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Workflow dispatch refused' }), { status: 502 })))
    await expect(triggerRebuildDeploy()).rejects.toThrow('Workflow dispatch refused')

    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })))
    await expect(triggerRebuildDeploy()).rejects.toThrow('Rebuild request failed (HTTP 502).')
  })
})
