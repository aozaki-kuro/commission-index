import type { FormState } from '../../lib/formState'
import { useActionState, useEffect, useState } from 'react'
import { buttonStyles, fieldLabelStyles, formControlStyles } from '../../app/ui'
import { useToast } from '../../hooks/useToast'
import { addCharacterAction } from '../../lib/adminActions'
import { notifyDataUpdate } from '../../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../../lib/formState'
import { markPendingRebuild } from '../../lib/pendingRebuildSignal'
import { DialogNoticeSlot } from '../FloatingNotice'
import { FormStatusIndicator } from '../FormStatusIndicator'
import { SubmitButton } from '../SubmitButton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'

type StatusValue = 'active' | 'archived'

const statusOptions: Array<{ value: StatusValue, label: string }> = [
  {
    label: 'Active',
    value: 'active',
  },
  {
    label: 'Archived',
    value: 'archived',
  },
]

export function AddCharacterForm({
  onCancel,
  onPendingChange,
  onSaved,
}: {
  onCancel?: () => void
  onPendingChange: (pending: boolean) => void
  onSaved: () => void
}) {
  const toast = useToast()
  const [status, setStatus] = useState<StatusValue>('active')

  async function saveCharacter(previous: FormState, formData: FormData): Promise<FormState> {
    const result = await addCharacterAction(previous, formData)
    if (result.status !== 'success') {
      return result
    }

    notifyDataUpdate()
    markPendingRebuild()
    toast.push({
      id: 'form-success:Character saved',
      tone: 'success',
      message: result.message || 'Character saved',
    })
    onSaved()
    return result
  }

  const [state, formAction, isPending] = useActionState(saveCharacter, INITIAL_FORM_STATE)

  useEffect(() => onPendingChange(isPending), [isPending, onPendingChange])

  return (
    <form
      action={formAction}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">
        <div className="
          grid gap-4
          sm:grid-cols-[minmax(0,1fr)_14rem]
        "
        >
          <div className="space-y-1">
            <label
              htmlFor="add-character-name"
              className={fieldLabelStyles}
            >
              Name
            </label>
            <input
              id="add-character-name"
              type="text"
              name="name"
              placeholder="Character name"
              required
              className={formControlStyles}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="add-character-status"
              className={fieldLabelStyles}
            >
              Status
            </label>
            <Select
              value={status}
              onValueChange={value => setStatus(value as StatusValue)}
              name="status"
            >
              <SelectTrigger id="add-character-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="
              text-xs text-gray-500
              dark:text-gray-400
            "
            >
              This controls where the character appears on the public roster.
            </p>
          </div>
        </div>
      </div>

      <DialogNoticeSlot />

      <FormStatusIndicator
        status={state.status === 'error'
          ? 'error'
          : 'idle'}
        message={state.message}
        errorFallback="Unable to save character."
      />

      <footer className="
        flex shrink-0 flex-wrap items-center justify-end gap-2 sm:gap-3 border-t
        border-gray-200 px-5 py-4 dark:border-gray-800
      "
      >
        {onCancel
          ? (
              <button
                type="button"
                onClick={onCancel}
                disabled={isPending}
                className={`${buttonStyles.secondary} min-w-20 shrink-0`}
              >
                Cancel
              </button>
            )
          : null}
        <SubmitButton>Save character</SubmitButton>
      </footer>
    </form>
  )
}
