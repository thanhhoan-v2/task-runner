import { type ReactNode, useEffect, useRef } from 'react'

type Props = { titleId: string; onClose: () => void; onEscape?: () => boolean; children: (close: () => void) => ReactNode }

export function Panel({ titleId, onClose, onEscape, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="panel"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => onEscape?.() && e.preventDefault()}
      onClick={(e) => e.target === dialog.current && close()}
    >
      {children(close)}
    </dialog>
  )
}
