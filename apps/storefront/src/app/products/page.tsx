import Link from "next/link"
import Image from "next/image"
import { listProducts } from "@/lib/products"
import { formatAmount } from "@/lib/money"
import { getCopy } from "@/lib/copy"

export const dynamic = "force-dynamic"

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  const { q } = await searchParams
  const copy = getCopy()
  const products = await listProducts(q)

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.all_products}</h1>
        <form method="GET" action="/products" className="flex gap-2">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder={copy.search_placeholder}
            className="w-64 rounded-full border border-neutral-300 px-4 py-2 text-sm"
          />
          <button className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-accent">
            →
          </button>
        </form>
      </div>
      <ul className="mt-8 grid grid-cols-2 gap-8 md:grid-cols-3">
        {products.map((product) => {
          const price = product.variants?.[0]?.calculated_price
          return (
            <li key={product.id}>
              <Link href={`/products/${product.handle}`} className="group block">
                <div className="aspect-square overflow-hidden rounded-lg bg-neutral-100">
                  {product.thumbnail ? (
                    <Image
                      src={product.thumbnail}
                      alt={product.title}
                      width={480}
                      height={480}
                      className="h-full w-full object-cover transition group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-neutral-400">
                      {copy.no_image}
                    </div>
                  )}
                </div>
                <h2 className="mt-3 text-sm font-medium">{product.title}</h2>
                {price ? (
                  <p className="text-sm text-neutral-600">
                    {formatAmount(price.calculated_amount ?? 0, price.currency_code ?? "usd")}
                  </p>
                ) : null}
              </Link>
            </li>
          )
        })}
      </ul>
      {products.length === 0 ? (
        <p className="mt-8 text-neutral-500">{q ? copy.search_none : copy.no_products}</p>
      ) : null}
    </section>
  )
}
