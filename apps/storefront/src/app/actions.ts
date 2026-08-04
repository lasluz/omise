"use server"

import { revalidatePath } from "next/cache"
import * as cartLib from "@/lib/cart"

export async function addToCartAction(variantId: string): Promise<void> {
  await cartLib.addToCart(variantId, 1)
  revalidatePath("/cart")
  revalidatePath("/", "layout")
}

export async function updateLineItemAction(lineId: string, quantity: number): Promise<void> {
  await cartLib.updateLineItem(lineId, quantity)
  revalidatePath("/cart")
  revalidatePath("/", "layout")
}
