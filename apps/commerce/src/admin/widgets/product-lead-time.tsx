import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { DetailWidgetProps, AdminProduct } from "@medusajs/framework/types"
import { Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

/**
 * Admin widget (spike proof 10): shows and edits the made-to-order lead time
 * on the product detail page, talking to the custom
 * /admin/products/:id/lead-time route. Rendered in the product page sidebar.
 */

type LeadTime = { id: string; lead_time_days: number; note: string | null }

function ProductLeadTimeWidget({ data }: DetailWidgetProps<AdminProduct>) {
  const [leadTime, setLeadTime] = useState<LeadTime | null>(null)
  const [days, setDays] = useState<string>("")
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch(`/admin/products/${data.id}/lead-time`, { credentials: "include" })
      .then((res) => res.json())
      .then((json: { lead_time: LeadTime | null }) => {
        if (cancelled) return
        setLeadTime(json.lead_time)
        setDays(json.lead_time ? String(json.lead_time.lead_time_days) : "")
      })
      .catch(() => toast.error("Failed to load lead time"))
    return () => {
      cancelled = true
    }
  }, [data.id])

  const save = async () => {
    const parsed = Number(days)
    if (!Number.isInteger(parsed) || parsed < 0) {
      toast.error("Lead time must be a non-negative whole number of days")
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/admin/products/${data.id}/lead-time`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_time_days: parsed }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = (await res.json()) as { lead_time: LeadTime }
      setLeadTime(json.lead_time)
      toast.success("Lead time saved")
    } catch {
      toast.error("Failed to save lead time")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Made to order</Heading>
        <Text size="small" className="text-ui-fg-subtle mt-1">
          {leadTime
            ? `Current production lead time: ${leadTime.lead_time_days} days`
            : "No lead time set — product ships from stock."}
        </Text>
        <div className="mt-3 flex items-center gap-2">
          <Input
            type="number"
            min={0}
            placeholder="Days"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <Button size="small" onClick={save} isLoading={saving}>
            Save
          </Button>
        </div>
      </div>
    </Container>
  )
}

export const config = defineWidgetConfig({
  zone: "product.details.side.after",
})

export default ProductLeadTimeWidget
