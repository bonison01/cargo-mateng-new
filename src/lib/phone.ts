// /home/claude/cargoflow/src/lib/phone.ts
// 10-digit phone numbers everywhere: digits only, no more than 10.
import type React from 'react'

/** Keep digits only; drop a pasted +91 / leading 0, cap at 10 digits. */
export function cleanPhone(v: string | null | undefined): string {
  let d = (v ?? '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return d.slice(0, 10)
}

/** Attributes for any phone <input>: numeric keypad, must be exactly 10 digits when filled.
 *  (No maxLength, so a pasted "+91 98765 43210" isn't cut short before cleanPhone sees it.) */
export const phoneAttrs = {
  type: 'tel',
  inputMode: 'numeric' as const,
  pattern: '[0-9]{10}',
  title: 'Enter a 10-digit phone number',
  autoComplete: 'tel-national',
}

/** Wrap an existing onChange so the field only ever holds up to 10 digits. */
export function onPhone<E extends React.ChangeEvent<HTMLInputElement>>(handler: (e: E) => void) {
  return (e: E) => {
    e.target.value = cleanPhone(e.target.value)
    handler(e)
  }
}