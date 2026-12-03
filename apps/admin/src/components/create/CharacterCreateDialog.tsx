import type { RefObject } from 'react'
import { useCallback, useState } from 'react'
import { Dialog, DialogCloseButton, DialogContent, DialogHeader, DialogTitle } from '../ui/dialog'
import { AddCharacterForm } from './AddCharacterForm'

interface CharacterCreateDialogProps {
  onOpenChange: (open: boolean) => void
  onSaved: () => void
  open: boolean
  returnFocusRef?: RefObject<HTMLElement | null>
}

export function CharacterCreateDialog({
  onOpenChange,
  onSaved,
  open,
  returnFocusRef,
}: CharacterCreateDialogProps) {
  const [isSavingCharacter, setIsSavingCharacter] = useState(false)

  const handleSaved = useCallback(() => {
    onOpenChange(false)
    onSaved()
  }, [onOpenChange, onSaved])

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isSavingCharacter) {
          onOpenChange(nextOpen)
        }
      }}
    >
      <DialogContent
        className="w-[calc(100%-2rem)]"
        aria-describedby={undefined}
        onEscapeKeyDown={(event) => {
          if (isSavingCharacter) {
            event.preventDefault()
          }
        }}
        onPointerDownOutside={(event) => {
          if (isSavingCharacter) {
            event.preventDefault()
          }
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef?.current) {
            event.preventDefault()
            returnFocusRef.current.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-gray-800 dark:text-gray-100">New character</DialogTitle>
          <DialogCloseButton disabled={isSavingCharacter} />
        </DialogHeader>
        <AddCharacterForm
          onCancel={() => onOpenChange(false)}
          onPendingChange={setIsSavingCharacter}
          onSaved={handleSaved}
        />
      </DialogContent>
    </Dialog>
  )
}
