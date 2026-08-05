import Link from "next/link"
import { getBrand } from "@/brand"
import { getCopy } from "@/lib/copy"

export default function HomePage() {
  const brand = getBrand()
  const copy = getCopy()
  return (
    <section className="py-16 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">{brand.brand.name}</h1>
      <p className="mt-4 text-lg text-neutral-600">{brand.brand.tagline}</p>
      <Link
        href="/products"
        className="mt-8 inline-block rounded-full bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-accent"
      >
        {copy.browse}
      </Link>
      {copy.coverage_note ? (
        <p className="mt-6 text-sm text-neutral-500">{copy.coverage_note}</p>
      ) : null}
    </section>
  )
}
