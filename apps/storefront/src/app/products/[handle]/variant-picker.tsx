"use client"

import { useMemo, useState, useTransition } from "react"
import type { HttpTypes } from "@medusajs/types"
import { formatAmount } from "@/lib/money"

/**
 * Option → variant resolution happens here (pure UI state); the add-to-cart
 * mutation is a server action so cart truth stays server-side with Medusa.
 */
export interface VariantPickerLabels {
  addToCart: string
  adding: string
  added: string
  selectOptions: string
}

export function VariantPicker({
  product,
  addToCart,
  labels,
}: {
  product: HttpTypes.StoreProduct
  addToCart: (variantId: string) => Promise<void>
  /** Copy resolved server-side (the brand env is not exposed to the client). */
  labels: VariantPickerLabels
}) {
  const options = product.options ?? []
  const variants = product.variants ?? []

  const [selected, setSelected] = useState<Record<string, string>>(() => {
    // Preselect when an option has a single value (e.g. one-size products).
    const initial: Record<string, string> = {}
    for (const option of options) {
      const values = option.values ?? []
      if (values.length === 1 && values[0]) initial[option.id] = values[0].value
    }
    return initial
  })
  const [isPending, startTransition] = useTransition()
  const [added, setAdded] = useState(false)

  const matchedVariant = useMemo(() => {
    if (options.some((o) => !selected[o.id])) return undefined
    return variants.find((variant) =>
      (variant.options ?? []).every((vo) => vo.option_id && selected[vo.option_id] === vo.value),
    )
  }, [options, variants, selected])

  const price = matchedVariant?.calculated_price ?? variants[0]?.calculated_price

  return (
    <div>
      {price ? (
        <p className="text-lg">
          {formatAmount(price.calculated_amount ?? 0, price.currency_code ?? "usd")}
        </p>
      ) : null}

      {options.map((option) => (
        <fieldset key={option.id} className="mt-6">
          <legend className="text-sm font-medium">{option.title}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {(option.values ?? []).map((value) => {
              const isActive = selected[option.id] === value.value
              return (
                <button
                  key={value.id}
                  type="button"
                  onClick={() => {
                    setAdded(false)
                    setSelected((prev) => ({ ...prev, [option.id]: value.value }))
                  }}
                  className={`rounded-full border px-4 py-1.5 text-sm transition ${
                    isActive
                      ? "border-brand bg-brand text-white"
                      : "border-neutral-300 hover:border-brand"
                  }`}
                >
                  {value.value}
                </button>
              )
            })}
          </div>
        </fieldset>
      ))}

      <button
        type="button"
        disabled={!matchedVariant || isPending}
        onClick={() => {
          if (!matchedVariant) return
          startTransition(async () => {
            await addToCart(matchedVariant.id)
            setAdded(true)
          })
        }}
        className="mt-8 w-full rounded-full bg-brand px-6 py-3 text-sm font-medium text-white transition hover:bg-brand-accent disabled:cursor-not-allowed disabled:bg-neutral-300"
      >
        {isPending
          ? labels.adding
          : added
            ? labels.added
            : matchedVariant
              ? labels.addToCart
              : labels.selectOptions}
      </button>
    </div>
  )
}
