import type { ReactNode } from 'react'
import { Button } from '@commission-index/ui/button'
import { useFormStatus } from 'react-dom'

interface SubmitButtonProps {
  children: ReactNode
  disabled?: boolean
}

export function SubmitButton({
  children,
  disabled = false,
}: SubmitButtonProps) {
  const { pending } = useFormStatus()

  return (
    <Button
      type="submit"
      disabled={pending || disabled}
      className="min-w-[150px] shrink-0 whitespace-nowrap"
    >
      {pending ? 'Saving…' : children}
    </Button>
  )
}
