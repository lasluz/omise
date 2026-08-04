"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { clearCartId } from "@/lib/cart"
import {
  completeCart,
  selectShippingOption,
  setCheckoutDetails,
} from "@/lib/checkout"

export async function setDetailsAction(formData: FormData): Promise<void> {
  const value = (name: string): string => {
    const v = formData.get(name)
    if (typeof v !== "string" || !v.trim()) throw new Error(`Missing ${name}`)
    return v.trim()
  }
  await setCheckoutDetails({
    email: value("email"),
    firstName: value("firstName"),
    lastName: value("lastName"),
    address: value("address"),
    city: value("city"),
    postalCode: value("postalCode"),
    countryCode: value("countryCode"),
  })
  revalidatePath("/checkout")
}

export async function selectShippingAction(formData: FormData): Promise<void> {
  const optionId = formData.get("optionId")
  if (typeof optionId !== "string" || !optionId) throw new Error("Missing shipping option")
  await selectShippingOption(optionId)
  revalidatePath("/checkout")
}

/** Dev-only path: complete immediately with the system payment provider. */
export async function placeTestOrderAction(): Promise<void> {
  const result = await completeCart()
  if (result.status === "order") {
    await clearCartId()
    redirect(`/checkout/confirmed?order=${encodeURIComponent(result.display)}`)
  }
  redirect(`/checkout/confirmed`)
}
