import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Tag } from "@medusajs/icons"
import {
  Badge,
  Button,
  Container,
  Heading,
  Input,
  StatusBadge,
  Switch,
  Table,
  Text,
  toast,
} from "@medusajs/ui"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  CATEGORY_LABELS,
  PRODUCE_CATEGORIES,
  type ProduceCategory,
  type UnitOfSale,
} from "../../../utils/cabys-catalog"
import { formatCentimosCrc, normalize } from "../../lib/format"
import { AddProductDrawer } from "./add-product-drawer"
import { PriceCell, UnitCell } from "./cells"
import {
  BLOCKER_LABELS,
  PRICE_TIERS,
  STATUS_FILTER_LABELS,
  TIER_HINTS,
  TIER_LABELS,
  type CatalogPayload,
  type Counts,
  type Draft,
  type PriceTier,
  type Row,
  type StatusFilter,
} from "./types"

/**
 * "Productos" — where the owner completes and runs the catalog.
 *
 * Two jobs, deliberately weighted differently. The rare one is the initial
 * load: 176 products seeded with no price and no confirmed unit, which is why
 * every editable value is a cell in the table and Enter walks down a column
 * instead of opening anything. The frequent one is Tuesday morning — change a
 * few prices, mark two things agotado — which is why availability saves on the
 * click and prices wait for one Guardar.
 *
 * Money is integer céntimos everywhere in this file. Colones exist only as
 * text the owner reads or types (see `utils/money.ts`).
 */

const NAV_COLUMNS = ["unit", ...PRICE_TIERS] as const
type NavColumn = (typeof NAV_COLUMNS)[number]

const cellId = (rowIndex: number, column: NavColumn) => `${rowIndex}:${column}`

function statusLabel(row: Row): { label: string; color: "green" | "grey" | "orange" } {
  if (row.is_archived) return { label: "Archivado", color: "grey" }
  if (row.status === "published") return { label: "Publicado", color: "green" }
  return { label: "Borrador", color: "orange" }
}

function ProductosPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [counts, setCounts] = useState<Counts | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [saving, setSaving] = useState(false)
  const [busyProduct, setBusyProduct] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState<ProduceCategory | "todas">("todas")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("todos")

  const cellRefs = useRef(new Map<string, HTMLElement>())
  const registerCell = useCallback((id: string, el: HTMLElement | null) => {
    if (el) cellRefs.current.set(id, el)
    else cellRefs.current.delete(id)
  }, [])

  const apply = useCallback((payload: CatalogPayload) => {
    setRows(payload.rows)
    setCounts(payload.counts)
  }, [])

  const load = useCallback(() => {
    setLoadError(false)
    fetch("/admin/produce-catalog", { credentials: "include" })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status))
        return res.json()
      })
      .then((payload: CatalogPayload) => apply(payload))
      .catch(() => setLoadError(true))
  }, [apply])

  useEffect(() => {
    load()
  }, [load])

  const dirtyCount = useMemo(
    () =>
      Object.values(drafts).reduce(
        (total, draft) =>
          total +
          (draft.unit_of_sale ? 1 : 0) +
          Object.keys(draft.prices ?? {}).length,
        0,
      ),
    [drafts],
  )

  const filtered = useMemo(() => {
    if (!rows) return []
    const q = normalize(search.trim())
    return rows.filter((row) => {
      // Archived rows are hidden unless asked for: they are retired stock and
      // would otherwise pad every screen the owner works on.
      if (statusFilter === "archivados") {
        if (!row.is_archived) return false
      } else if (row.is_archived) {
        return false
      }

      if (statusFilter === "completos" && row.blockers.length > 0) return false
      if (statusFilter === "sin_precio" && row.prices.HOUSEHOLD !== null) return false
      if (statusFilter === "sin_unidad" && row.unit_of_sale) return false
      if (categoryFilter !== "todas" && row.category !== categoryFilter) return false
      if (q && !normalize(`${row.title} ${row.sku ?? ""} ${row.cabys_code ?? ""}`).includes(q)) {
        return false
      }
      return true
    })
  }, [rows, search, categoryFilter, statusFilter])

  /** Enter walks down the column — how 176 prices get typed without a mouse. */
  const navigate = useCallback(
    (from: string, direction: 1 | -1) => {
      const [indexText, column] = from.split(":")
      const nextIndex = Number(indexText) + direction
      if (nextIndex < 0 || nextIndex >= filtered.length) return
      const target = cellRefs.current.get(cellId(nextIndex, column as NavColumn))
      target?.focus()
    },
    [filtered.length],
  )

  const editPrice = useCallback((row: Row, tier: PriceTier, centimos: number | null) => {
    setDrafts((prev) => {
      const draft: Draft = { ...prev[row.variant_id] }
      const prices = { ...(draft.prices ?? {}) }
      if (centimos === null || centimos === row.prices[tier]) delete prices[tier]
      else prices[tier] = centimos
      if (Object.keys(prices).length > 0) draft.prices = prices
      else delete draft.prices
      const next = { ...prev }
      if (draft.prices || draft.unit_of_sale) next[row.variant_id] = draft
      else delete next[row.variant_id]
      return next
    })
  }, [])

  const editUnit = useCallback((row: Row, unit: UnitOfSale) => {
    setDrafts((prev) => {
      const draft: Draft = { ...prev[row.variant_id] }
      if (unit === row.unit_of_sale) delete draft.unit_of_sale
      else draft.unit_of_sale = unit
      const next = { ...prev }
      if (draft.prices || draft.unit_of_sale) next[row.variant_id] = draft
      else delete next[row.variant_id]
      return next
    })
  }, [])

  const save = useCallback(async () => {
    const changes = Object.entries(drafts).map(([variant_id, draft]) => ({
      variant_id,
      ...(draft.prices ? { prices: draft.prices } : {}),
      ...(draft.unit_of_sale ? { unit_of_sale: draft.unit_of_sale } : {}),
    }))
    if (changes.length === 0) return

    setSaving(true)
    try {
      const res = await fetch("/admin/produce-catalog/batch", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changes }),
      })
      const data = (await res.json()) as CatalogPayload & {
        message?: string
        saved?: { prices: number; units: number }
        audit_warning?: string
        rejected?: { variant_id: string; message: string }[]
      }
      if (!res.ok) {
        toast.error(data.message ?? "No se pudo guardar.")
        return
      }
      apply(data)
      setDrafts({})
      const saved = data.saved ?? { prices: 0, units: 0 }
      const parts = [
        saved.prices > 0
          ? `${saved.prices} precio${saved.prices === 1 ? "" : "s"}`
          : null,
        saved.units > 0 ? `${saved.units} unidad${saved.units === 1 ? "" : "es"}` : null,
      ].filter(Boolean)
      toast.success(
        parts.length > 0 ? `Guardado: ${parts.join(" y ")}.` : "Sin cambios que guardar.",
      )
      if (data.audit_warning) toast.warning(data.audit_warning)
    } catch {
      toast.error("Error de conexión — intente de nuevo.")
    } finally {
      setSaving(false)
    }
  }, [drafts, apply])

  // Cmd/Ctrl+S saves, because the owner's hands are already on the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault()
        if (dirtyCount > 0 && !saving) void save()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [dirtyCount, saving, save])

  const act = useCallback(
    async (row: Row, body: Record<string, boolean>, successMessage: string) => {
      setBusyProduct(row.product_id)
      try {
        const res = await fetch(`/admin/produce-catalog/${row.product_id}`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        const data = (await res.json()) as CatalogPayload & { message?: string }
        if (!res.ok) {
          toast.error(data.message ?? "No se pudo aplicar el cambio.")
          return
        }
        apply(data)
        toast.success(successMessage)
      } catch {
        toast.error("Error de conexión — intente de nuevo.")
      } finally {
        setBusyProduct(null)
      }
    },
    [apply],
  )

  const effectivePrice = (row: Row, tier: PriceTier): number | null =>
    drafts[row.variant_id]?.prices?.[tier] ?? row.prices[tier]
  const effectiveUnit = (row: Row): UnitOfSale | null =>
    drafts[row.variant_id]?.unit_of_sale ?? row.unit_of_sale

  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-4">
        <div>
          <Heading level="h1">Productos</Heading>
          {counts ? (
            <Text size="small" className="text-ui-fg-subtle">
              {counts.products} productos
              {counts.total !== counts.products
                ? ` (${counts.total} presentaciones)`
                : null}{" "}
              · {counts.published} publicadas
              {counts.incomplete > 0 ? (
                <>
                  {" · "}
                  <span className="text-ui-tag-orange-text font-medium">
                    {counts.incomplete} sin completar
                  </span>
                </>
              ) : null}
              {counts.without_cabys > 0
                ? ` · ${counts.without_cabys} sin código CABYS`
                : null}
              {counts.archived > 0 ? ` · ${counts.archived} archivados` : null}
            </Text>
          ) : null}
        </div>
        <Button variant="secondary" onClick={() => setAdding(true)}>
          Agregar producto
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-ui-border-base px-6 pb-4">
        <Input
          placeholder="Buscar producto…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <select
          className="bg-ui-bg-field border-ui-border-base txt-compact-small rounded-md border px-3 py-1.5"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as ProduceCategory | "todas")}
        >
          <option value="todas">Todas las categorías</option>
          {PRODUCE_CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {CATEGORY_LABELS[category]}
            </option>
          ))}
        </select>
        <select
          className="bg-ui-bg-field border-ui-border-base txt-compact-small rounded-md border px-3 py-1.5"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          {(Object.keys(STATUS_FILTER_LABELS) as StatusFilter[]).map((filter) => (
            <option key={filter} value={filter}>
              {STATUS_FILTER_LABELS[filter]}
            </option>
          ))}
        </select>

        <div className="ml-auto flex items-center gap-2">
          {dirtyCount > 0 ? (
            <>
              <Badge color="orange" size="small">
                {dirtyCount} sin guardar
              </Badge>
              <Button
                variant="secondary"
                size="small"
                disabled={saving}
                onClick={() => setDrafts({})}
              >
                Descartar
              </Button>
            </>
          ) : null}
          <Button size="small" disabled={dirtyCount === 0} isLoading={saving} onClick={save}>
            Guardar
          </Button>
        </div>
      </div>

      {loadError ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-error">No se pudo cargar el catálogo.</Text>
          <Button variant="secondary" size="small" className="mt-3" onClick={load}>
            Reintentar
          </Button>
        </div>
      ) : rows === null ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-subtle">Cargando productos…</Text>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-subtle">
            {rows.length === 0
              ? "Todavía no hay productos en el catálogo."
              : "Ningún producto coincide con los filtros."}
          </Text>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Producto</Table.HeaderCell>
                <Table.HeaderCell>Categoría</Table.HeaderCell>
                <Table.HeaderCell className="w-36">Unidad</Table.HeaderCell>
                {PRICE_TIERS.map((tier) => (
                  <Table.HeaderCell key={tier} className="w-28 text-right">
                    <span title={TIER_HINTS[tier]}>{TIER_LABELS[tier]}</span>
                  </Table.HeaderCell>
                ))}
                <Table.HeaderCell className="text-right">IVA</Table.HeaderCell>
                <Table.HeaderCell>Disponible</Table.HeaderCell>
                <Table.HeaderCell>Estado</Table.HeaderCell>
                <Table.HeaderCell />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {filtered.map((row, rowIndex) => {
                const status = statusLabel(row)
                const busy = busyProduct === row.product_id
                const blocked = row.blockers.length > 0
                return (
                  <Table.Row key={row.variant_id}>
                    <Table.Cell>
                      <div className="flex flex-col">
                        <span className="flex items-center gap-1.5">
                          {row.cabys_code ? null : (
                            <span
                              className="text-ui-tag-orange-text"
                              title="Sin código CABYS — no se puede publicar hasta que el contador lo asigne."
                            >
                              ⚠
                            </span>
                          )}
                          {row.title}
                        </span>
                        {blocked ? (
                          <Text size="xsmall" className="text-ui-fg-muted">
                            {row.blockers.map((b) => BLOCKER_LABELS[b]).join(" · ")}
                          </Text>
                        ) : null}
                      </div>
                    </Table.Cell>
                    <Table.Cell className="text-ui-fg-subtle">{row.category_label}</Table.Cell>
                    <Table.Cell>
                      <UnitCell
                        cellId={cellId(rowIndex, "unit")}
                        registerCell={registerCell}
                        onNavigate={navigate}
                        value={effectiveUnit(row)}
                        stored={row.unit_of_sale}
                        needsReview={row.needs_unit_review}
                        disabled={row.is_archived}
                        onCommit={(unit) => editUnit(row, unit)}
                      />
                    </Table.Cell>
                    {PRICE_TIERS.map((tier) => (
                      <Table.Cell key={tier}>
                        <PriceCell
                          cellId={cellId(rowIndex, tier)}
                          registerCell={registerCell}
                          onNavigate={navigate}
                          value={effectivePrice(row, tier)}
                          stored={row.prices[tier]}
                          disabled={row.is_archived}
                          onCommit={(centimos) => editPrice(row, tier, centimos)}
                        />
                      </Table.Cell>
                    ))}
                    <Table.Cell className="text-ui-fg-muted text-right">
                      <span
                        title={
                          "Lo determina el código CABYS del producto. Cambiarlo es " +
                          "decisión del contador, así que no se edita aquí."
                        }
                        className="cursor-help border-b border-dotted border-ui-border-base"
                      >
                        {row.tax_rate}%
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      {row.is_archived ? (
                        <Text size="small" className="text-ui-fg-muted">
                          —
                        </Text>
                      ) : (
                        <Switch
                          checked={row.is_available}
                          disabled={busy}
                          onCheckedChange={(checked) =>
                            act(
                              row,
                              { is_available: checked },
                              checked
                                ? `${row.title} disponible.`
                                : `${row.title} marcado agotado.`,
                            )
                          }
                        />
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      <StatusBadge color={status.color}>{status.label}</StatusBadge>
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex justify-end gap-2">
                        {row.is_archived ? (
                          <Button
                            size="small"
                            variant="secondary"
                            disabled={busy}
                            onClick={() =>
                              act(row, { is_archived: false }, `${row.title} desarchivado.`)
                            }
                          >
                            Desarchivar
                          </Button>
                        ) : (
                          <>
                            {row.status === "published" ? (
                              <Button
                                size="small"
                                variant="secondary"
                                disabled={busy}
                                onClick={() =>
                                  act(row, { publish: false }, `${row.title} despublicado.`)
                                }
                              >
                                Despublicar
                              </Button>
                            ) : (
                              <Button
                                size="small"
                                variant="secondary"
                                disabled={busy || blocked}
                                title={
                                  blocked
                                    ? `No se puede publicar: ${row.blockers
                                        .map((b) => BLOCKER_LABELS[b])
                                        .join(", ")}.`
                                    : undefined
                                }
                                onClick={() =>
                                  act(row, { publish: true }, `${row.title} publicado.`)
                                }
                              >
                                Publicar
                              </Button>
                            )}
                            <Button
                              size="small"
                              variant="transparent"
                              disabled={busy}
                              onClick={() =>
                                act(row, { is_archived: true }, `${row.title} archivado.`)
                              }
                            >
                              Archivar
                            </Button>
                          </>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                )
              })}
            </Table.Body>
          </Table>
        </div>
      )}

      {rows !== null && filtered.length > 0 ? (
        <div className="border-t border-ui-border-base px-6 py-3">
          <Text size="xsmall" className="text-ui-fg-muted">
            Enter baja por la misma columna · Shift+Enter sube · Esc deshace la celda ·{" "}
            {navigator.platform.includes("Mac") ? "⌘" : "Ctrl+"}S guarda. Los precios se
            escriben en colones ({formatCentimosCrc(2_532_450)} se teclea 25324.50).
          </Text>
        </div>
      ) : null}

      {adding ? (
        <AddProductDrawer
          onClose={() => setAdding(false)}
          onCreated={(payload) => {
            apply(payload)
            setAdding(false)
          }}
        />
      ) : null}
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "Productos",
  icon: Tag,
})

export default ProductosPage
