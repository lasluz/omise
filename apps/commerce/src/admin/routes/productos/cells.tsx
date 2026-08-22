import { clx, Text } from "@medusajs/ui"
import { useEffect, useRef, useState } from "react"

import { UNIT_LABELS, UNITS_OF_SALE, type UnitOfSale } from "../../../utils/cabys-catalog"
import { formatColonesDisplay, formatColonesEditing, parseColonesInput } from "../../lib/format"

/**
 * The two editable cells.
 *
 * Both are plain form controls rather than Medusa UI's Input/Select, and that
 * is the keyboard requirement talking: the owner has 176 products to price,
 * and a native control is the one that lets Tab, Enter and the arrow keys
 * behave the way his fingers already expect. The Medusa token classes keep
 * them looking like the rest of the Admin.
 */

export interface CellNavProps {
  /** `${rowIndex}:${columnKey}` — the address the grid navigates by. */
  cellId: string
  registerCell: (cellId: string, el: HTMLElement | null) => void
  onNavigate: (cellId: string, direction: 1 | -1) => void
}

/**
 * A price in céntimos, typed in colones.
 *
 * Shows the grouped value at rest and swaps to an ungrouped one on focus, so
 * the caret never fights a separator being inserted under it mid-keystroke.
 */
export function PriceCell({
  value,
  stored,
  onCommit,
  disabled,
  cellId,
  registerCell,
  onNavigate,
}: CellNavProps & {
  /** Effective céntimos: the draft if edited, otherwise what is stored. */
  value: number | null
  /** What the database holds, for Escape and for the dirty indicator. */
  stored: number | null
  onCommit: (centimos: number | null) => void
  disabled?: boolean
}) {
  const ref = useRef<HTMLInputElement | null>(null)
  const [focused, setFocused] = useState(false)
  const [text, setText] = useState("")
  const [invalid, setInvalid] = useState(false)

  const dirty = value !== stored

  // While the owner is typing, `text` is the truth. The rest of the time the
  // cell renders from props, so a save or a discard is reflected immediately.
  const shown = focused ? text : formatColonesDisplay(value)

  useEffect(() => {
    if (!focused) setInvalid(false)
  }, [focused])

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    if (trimmed === "") {
      // Empty means "I did not touch this", never "delete the price". Removing
      // a price is a different, rarer act and it does not belong on a cell the
      // owner tabs through 176 times.
      setInvalid(false)
      return
    }
    const parsed = parseColonesInput(trimmed)
    if (parsed === null) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    onCommit(parsed)
  }

  return (
    <input
      ref={(el) => {
        ref.current = el
        registerCell(cellId, el)
      }}
      inputMode="decimal"
      disabled={disabled}
      value={shown}
      aria-invalid={invalid}
      className={clx(
        "bg-ui-bg-field border-ui-border-base txt-compact-small w-full rounded-md border px-2 py-1 text-right outline-none transition-colors",
        "focus:border-ui-border-interactive focus:shadow-borders-interactive-with-focus",
        "disabled:bg-ui-bg-disabled disabled:text-ui-fg-disabled",
        dirty && !invalid && "border-ui-tag-orange-border bg-ui-tag-orange-bg",
        invalid && "border-ui-border-error bg-ui-bg-field-hover",
      )}
      onFocus={() => {
        setFocused(true)
        setText(formatColonesEditing(value))
        // Selecting on focus means typing replaces the old price instead of
        // appending to it — the difference between ₡1,200 and ₡1,2001,300.
        requestAnimationFrame(() => ref.current?.select())
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        commit(text)
        setFocused(false)
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          commit(text)
          onNavigate(cellId, e.shiftKey ? -1 : 1)
          return
        }
        if (e.key === "Escape") {
          e.preventDefault()
          setInvalid(false)
          setText(formatColonesEditing(stored))
          onCommit(stored)
          ref.current?.blur()
        }
      }}
    />
  )
}

/** The unit of sale (ADR-0009). Native select: Tab and arrows just work. */
export function UnitCell({
  value,
  stored,
  needsReview,
  onCommit,
  disabled,
  cellId,
  registerCell,
  onNavigate,
}: CellNavProps & {
  value: UnitOfSale | null
  stored: UnitOfSale | null
  needsReview: boolean
  onCommit: (unit: UnitOfSale) => void
  disabled?: boolean
}) {
  const dirty = value !== stored

  return (
    <div className="flex items-center gap-1">
      <select
        ref={(el) => registerCell(cellId, el)}
        disabled={disabled}
        value={value ?? ""}
        className={clx(
          "bg-ui-bg-field border-ui-border-base txt-compact-small w-full rounded-md border px-2 py-1 outline-none transition-colors",
          "focus:border-ui-border-interactive focus:shadow-borders-interactive-with-focus",
          "disabled:bg-ui-bg-disabled disabled:text-ui-fg-disabled",
          dirty && "border-ui-tag-orange-border bg-ui-tag-orange-bg",
        )}
        onChange={(e) => onCommit(e.target.value as UnitOfSale)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            onNavigate(cellId, e.shiftKey ? -1 : 1)
          }
        }}
      >
        <option value="" disabled>
          Elegir…
        </option>
        {UNITS_OF_SALE.map((unit) => (
          <option key={unit} value={unit}>
            {UNIT_LABELS[unit]}
          </option>
        ))}
      </select>
      {needsReview && !dirty ? (
        <Text
          size="xsmall"
          className="text-ui-fg-muted shrink-0"
          title="La propusimos nosotros al importar el catálogo. Confirmela o cámbiela."
        >
          ?
        </Text>
      ) : null}
    </div>
  )
}
