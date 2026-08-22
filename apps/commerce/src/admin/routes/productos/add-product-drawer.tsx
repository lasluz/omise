import { Button, Drawer, Input, Text, toast } from "@medusajs/ui"
import { useState } from "react"

import {
  CATEGORY_LABELS,
  PRODUCE_CATEGORIES,
  UNIT_LABELS,
  UNITS_OF_SALE,
  type ProduceCategory,
  type UnitOfSale,
} from "../../../utils/cabys-catalog"
import { parseColonesInput } from "../../lib/format"
import type { CatalogPayload } from "./types"

/**
 * Add a product the accountant's spreadsheet never had.
 *
 * A drawer rather than a row in the table, because this is the rare action —
 * the owner adds a product every few weeks, not every few minutes — and it
 * needs fields the table has no column for.
 *
 * The CABYS code is optional. He knows he sells a thing before the accountant
 * has classified it; the product is simply unpublishable until the code
 * arrives, which the table already says out loud.
 */
export function AddProductDrawer({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (payload: CatalogPayload) => void
}) {
  const [name, setName] = useState("")
  const [cabysCode, setCabysCode] = useState("")
  const [cabysName, setCabysName] = useState("")
  const [category, setCategory] = useState<ProduceCategory>("frutas")
  const [unit, setUnit] = useState<UnitOfSale>("kilo")
  const [price, setPrice] = useState("")
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Escriba el nombre del producto.")
      return
    }
    if (cabysCode.trim() && !/^\d{13}$/.test(cabysCode.trim())) {
      toast.error("El código CABYS son 13 dígitos, tal como viene del contador.")
      return
    }
    let priceCentimos: number | undefined
    if (price.trim()) {
      const parsed = parseColonesInput(price)
      if (parsed === null) {
        toast.error("Precio inválido. Escríbalo en colones, por ejemplo 1,200 o 1200.50.")
        return
      }
      priceCentimos = parsed
    }

    setSaving(true)
    try {
      const res = await fetch("/admin/produce-catalog", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          cabys_code: cabysCode.trim() || null,
          cabys_name: cabysName.trim() || null,
          category,
          unit_of_sale: unit,
          ...(priceCentimos !== undefined ? { price_centimos: priceCentimos } : {}),
        }),
      })
      const data = (await res.json()) as CatalogPayload & {
        message?: string
        issues?: string[]
      }
      if (!res.ok) {
        toast.error(data.message ?? "No se pudo crear el producto.")
        return
      }
      toast.success(
        cabysCode.trim()
          ? `${name.trim()} agregado como borrador.`
          : `${name.trim()} agregado. Sin código CABYS no se puede publicar todavía.`,
      )
      onCreated(data)
    } catch {
      toast.error("Error de conexión — intente de nuevo.")
    } finally {
      setSaving(false)
    }
  }

  const field = "bg-ui-bg-field border-ui-border-base txt-compact-small w-full rounded-md border px-3 py-1.5"

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>Agregar producto</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-4 overflow-y-auto">
          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Nombre
            </Text>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Tomate cherry"
              autoFocus
            />
          </label>

          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Código CABYS (opcional)
            </Text>
            <Input
              value={cabysCode}
              onChange={(e) => setCabysCode(e.target.value)}
              placeholder="0123400029900"
              inputMode="numeric"
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              13 dígitos, tal como lo da el contador. Sin él el producto queda
              guardado pero no se puede publicar.
            </Text>
          </label>

          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Nombre oficial CABYS (opcional)
            </Text>
            <Input
              value={cabysName}
              onChange={(e) => setCabysName(e.target.value)}
              placeholder="Tomates frescos o refrigerados"
            />
          </label>

          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Categoría
            </Text>
            <select
              className={field}
              value={category}
              onChange={(e) => setCategory(e.target.value as ProduceCategory)}
            >
              {PRODUCE_CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {CATEGORY_LABELS[option]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Unidad de venta
            </Text>
            <select
              className={field}
              value={unit}
              onChange={(e) => setUnit(e.target.value as UnitOfSale)}
            >
              {UNITS_OF_SALE.map((option) => (
                <option key={option} value={option}>
                  {UNIT_LABELS[option]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <Text size="small" weight="plus">
              Precio de casas (opcional)
            </Text>
            <Input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="1,200"
              inputMode="decimal"
            />
            <Text size="xsmall" className="text-ui-fg-subtle">
              El precio que ve el público. Los de Clientes y Crédito se ponen
              después, en la tabla.
            </Text>
          </label>

          <Text size="xsmall" className="text-ui-fg-muted">
            El IVA lo determina el código CABYS, no se elige aquí.
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={submit} isLoading={saving}>
            Agregar
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
