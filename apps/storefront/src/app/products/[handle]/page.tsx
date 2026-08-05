import Image from "next/image"
import { notFound } from "next/navigation"
import { getProductByHandle } from "@/lib/products"
import { getCopy } from "@/lib/copy"
import { addToCartAction } from "@/app/actions"
import { VariantPicker } from "./variant-picker"

export const dynamic = "force-dynamic"

export default async function ProductPage({
  params,
}: {
  params: Promise<{ handle: string }>
}) {
  const { handle } = await params
  const copy = getCopy()
  const product = await getProductByHandle(handle)
  if (!product) notFound()

  return (
    <article className="grid gap-10 md:grid-cols-2">
      <div className="aspect-square overflow-hidden rounded-lg bg-neutral-100">
        {product.thumbnail ? (
          <Image
            src={product.thumbnail}
            alt={product.title}
            width={800}
            height={800}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-neutral-400">{copy.no_image}</div>
        )}
      </div>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">{product.title}</h1>
        {product.description ? (
          <p className="mt-4 text-sm leading-6 text-neutral-600">{product.description}</p>
        ) : null}
        <div className="mt-6">
          <VariantPicker
            product={product}
            addToCart={addToCartAction}
            labels={{
              addToCart: copy.add_to_cart,
              adding: copy.adding,
              added: copy.added,
              selectOptions: copy.select_options,
            }}
          />
        </div>
      </div>
    </article>
  )
}
