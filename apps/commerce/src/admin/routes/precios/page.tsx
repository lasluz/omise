import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CurrencyDollar } from "@medusajs/icons"
import {
  Button,
  Container,
  Drawer,
  Heading,
  Input,
  Table,
  Text,
  toast,
} from "@medusajs/ui"
import { useCallback, useEffect, useMemo, useState } from "react"

/**
 * "Precios" — Pablo's single-surface price screen: every presentación with
 * its three CRC tier prices together, inline edit, per-variant history.
 * Presentation layer ONLY: reads/writes go through /admin/produce-prices,
 * which resolves ids server-side and drives native Medusa pricing.
 *
 * Tier labels ("Precio hogar/cliente/especial") are PROVISIONAL copy until
 * Pablo confirms the commercial names.
 */

type Row = {
  variant_id: string
  product_title: string
  variant_title: string
  sku: string | null
  household: number | null
  regular: number | null
  special: number | null
  last_change: { at: string; tier: string; by: string | null } | null
}

type HistoryEntry = {
  id: string
  tier: string
  previous_amount: number | null
  new_amount: number | null
  changed_by: string | null
  source: string
  created_at: string
}

const TIER_LABELS: Record<string, string> = {
  HOUSEHOLD: "Precio hogar",
  REGULAR: "Precio cliente",
  SPECIAL: "Precio especial",
}

const crc = new Intl.NumberFormat("es-CR", {
  style: "currency",
  currency: "CRC",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

const formatCrc = (n: number | null) => (n === null ? "—" : crc.format(n))

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("es-CR", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  )

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

function EditDrawer({
  row,
  onClose,
  onSaved,
}: {
  row: Row
  onClose: () => void
  onSaved: (row: Row) => void
}) {
  const [values, setValues] = useState({
    household: row.household?.toString() ?? "",
    regular: row.regular?.toString() ?? "",
    special: row.special?.toString() ?? "",
  })
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const parsed = {
      household: Number(values.household),
      regular: Number(values.regular),
      special: Number(values.special),
    }
    for (const [key, label] of [
      ["household", "Precio hogar"],
      ["regular", "Precio cliente"],
      ["special", "Precio especial"],
    ] as const) {
      const n = parsed[key]
      if (!Number.isFinite(n) || n <= 0) {
        toast.error(`${label}: ingrese un monto válido en colones.`)
        return
      }
    }
    setSaving(true)
    try {
      const res = await fetch(`/admin/produce-prices/${row.variant_id}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      })
      const data = (await res.json()) as { row?: Row; changed?: number; message?: string }
      if (!res.ok) {
        toast.error(data.message ?? "No se pudo guardar.")
        return
      }
      toast.success(
        data.changed
          ? `Precios guardados (${data.changed} cambio${data.changed === 1 ? "" : "s"}).`
          : "Sin cambios: los precios ya tenían esos valores.",
      )
      if (data.row) onSaved(data.row)
      onClose()
    } catch {
      toast.error("Error de conexión — intente de nuevo.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            {row.product_title} — {row.variant_title}
          </Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-4">
          {(
            [
              ["household", "Precio hogar"],
              ["regular", "Precio cliente"],
              ["special", "Precio especial"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              <Text size="small" weight="plus">
                {label} (₡)
              </Text>
              <Input
                type="number"
                min={1}
                step={0.01}
                value={values[key]}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
              />
            </label>
          ))}
          <Text size="xsmall" className="text-ui-fg-subtle">
            Solo colones (CRC). Los nombres de los niveles son provisionales.
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={save} isLoading={saving}>
            Guardar
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

function HistoryDrawer({ row, onClose }: { row: Row; onClose: () => void }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch(`/admin/produce-prices/${row.variant_id}/history`, { credentials: "include" })
      .then((res) => res.json())
      .then((data: { changes: HistoryEntry[] }) => {
        if (!cancelled) setEntries(data.changes)
      })
      .catch(() => !cancelled && setError(true))
    return () => {
      cancelled = true
    }
  }, [row.variant_id])

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>
            Historial — {row.product_title} ({row.variant_title})
          </Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="overflow-y-auto">
          {error ? (
            <Text className="text-ui-fg-error">No se pudo cargar el historial.</Text>
          ) : entries === null ? (
            <Text className="text-ui-fg-subtle">Cargando…</Text>
          ) : entries.length === 0 ? (
            <Text className="text-ui-fg-subtle">
              Todavía no hay cambios registrados para esta presentación.
            </Text>
          ) : (
            <ul className="flex flex-col gap-3">
              {entries.map((entry) => (
                <li key={entry.id} className="border-ui-border-base border-b pb-2">
                  <Text size="small" weight="plus">
                    {TIER_LABELS[entry.tier] ?? entry.tier}:{" "}
                    {entry.previous_amount === null
                      ? `creado en ${formatCrc(entry.new_amount)}`
                      : entry.new_amount === null
                        ? `eliminado (era ${formatCrc(entry.previous_amount)})`
                        : `${formatCrc(entry.previous_amount)} → ${formatCrc(entry.new_amount)}`}
                  </Text>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {formatDate(entry.created_at)}
                    {entry.changed_by ? ` · ${entry.changed_by}` : ""} · {entry.source}
                  </Text>
                </li>
              ))}
            </ul>
          )}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer>
  )
}

function PreciosPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<Row | null>(null)
  const [viewingHistory, setViewingHistory] = useState<Row | null>(null)

  const load = useCallback(() => {
    setLoadError(false)
    fetch("/admin/produce-prices", { credentials: "include" })
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status))
        return res.json()
      })
      .then((data: { rows: Row[] }) => setRows(data.rows))
      .catch(() => setLoadError(true))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    if (!rows) return []
    const q = normalize(search.trim())
    if (!q) return rows
    return rows.filter((row) =>
      normalize(`${row.product_title} ${row.variant_title} ${row.sku ?? ""}`).includes(q),
    )
  }, [rows, search])

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between gap-4 px-6 py-4">
        <div>
          <Heading level="h1">Precios de productos</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Los tres precios en colones de cada presentación, en un solo lugar.
          </Text>
        </div>
        <Input
          placeholder="Buscar producto, presentación o SKU…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
      </div>

      {loadError ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-error">No se pudieron cargar los precios.</Text>
          <Button variant="secondary" size="small" className="mt-3" onClick={load}>
            Reintentar
          </Button>
        </div>
      ) : rows === null ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-subtle">Cargando precios…</Text>
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <Text className="text-ui-fg-subtle">
            {rows.length === 0
              ? "No hay productos con precios todavía."
              : "Ninguna presentación coincide con la búsqueda."}
          </Text>
        </div>
      ) : (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Producto</Table.HeaderCell>
              <Table.HeaderCell>Presentación</Table.HeaderCell>
              <Table.HeaderCell>SKU</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Precio hogar</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Precio cliente</Table.HeaderCell>
              <Table.HeaderCell className="text-right">Precio especial</Table.HeaderCell>
              <Table.HeaderCell>Última actualización</Table.HeaderCell>
              <Table.HeaderCell />
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {filtered.map((row) => (
              <Table.Row key={row.variant_id}>
                <Table.Cell>{row.product_title}</Table.Cell>
                <Table.Cell>{row.variant_title}</Table.Cell>
                <Table.Cell className="text-ui-fg-subtle">{row.sku ?? "—"}</Table.Cell>
                <Table.Cell className="text-right">{formatCrc(row.household)}</Table.Cell>
                <Table.Cell className="text-right">{formatCrc(row.regular)}</Table.Cell>
                <Table.Cell className="text-right">{formatCrc(row.special)}</Table.Cell>
                <Table.Cell className="text-ui-fg-subtle">
                  {row.last_change ? formatDate(row.last_change.at) : "—"}
                </Table.Cell>
                <Table.Cell>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="small"
                      variant="secondary"
                      onClick={() => setViewingHistory(row)}
                    >
                      Historial
                    </Button>
                    <Button size="small" onClick={() => setEditing(row)}>
                      Editar
                    </Button>
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}

      {editing ? (
        <EditDrawer
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={(fresh) =>
            setRows((prev) =>
              prev
                ? prev.map((r) => (r.variant_id === fresh.variant_id ? fresh : r))
                : prev,
            )
          }
        />
      ) : null}
      {viewingHistory ? (
        <HistoryDrawer row={viewingHistory} onClose={() => setViewingHistory(null)} />
      ) : null}
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "Precios",
  icon: CurrencyDollar,
})

export default PreciosPage
