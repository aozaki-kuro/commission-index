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

// React 19 calls form.reset() after a form action settles; Base UI controls and native inputs
// listening to the form's `reset` event would otherwise revert controlled values on submit.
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
