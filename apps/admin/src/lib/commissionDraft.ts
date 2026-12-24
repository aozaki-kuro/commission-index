// Normalised like the commission submit payload so a saved draft compares equal to its baseline.
export function buildCommissionDraftSnapshot(draft: {
  characterId: number | null
  hidden: boolean
  commissionDate: string
  creatorName: string
  workGroupId: string
  partNumber: string
  links: string
  design: string
  description: string
  keyword: string
}) {
  const trim = (value: string) => value.trim()
  return JSON.stringify([
    draft.characterId,
    draft.hidden,
    trim(draft.commissionDate),
    trim(draft.creatorName),
    trim(draft.workGroupId),
    // Number input keeps "01"/"1.0" as typed; normalise so it matches the saved numeric baseline.
    trim(draft.partNumber) === ''
      ? ''
      : String(Number(draft.partNumber)),
    draft.links.split('\n').map(trim).filter(Boolean),
    trim(draft.design),
    trim(draft.description),
    trim(draft.keyword),
  ])
}

export const previewActionButtonStyles = `
  inline-flex size-11 items-center justify-center rounded-full border
  border-white/20 bg-black/55 text-white transition-colors hover:bg-black/70
  focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white
  disabled:cursor-not-allowed disabled:opacity-50
`

// React 19 calls form.reset() after a form action settles; Radix Select listens to the native
// `reset` event on its associated form and reverts controlled values back to initialValueRef.
export function preventNativeFormReset(form: HTMLFormElement | null) {
  if (!form) {
    return
  }

  const stopReset = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  form.addEventListener('reset', stopReset, { capture: true })
  return () => form.removeEventListener('reset', stopReset, { capture: true })
}
