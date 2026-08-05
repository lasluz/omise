"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { clearCartId } from "@/lib/cart"
import {
  completeCart,
  selectShippingOption,
  setCheckoutDetails,
  submitReviewOrder,
} from "@/lib/checkout"
import { getPabloConfig } from "@/lib/pablo-config"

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

/** Pablo review-first flow: single screen → PENDING_REVIEW order. */
export async function submitPabloOrderAction(formData: FormData): Promise<void> {
  const value = (name: string): string =>
    typeof formData.get(name) === "string" ? (formData.get(name) as string).trim() : ""

  const fullName = value("fullName")
  const phone = value("phone")
  const email = value("email")
  const provinceCode = value("province")
  const address = value("address")
  const directions = value("directions")
  const notes = value("notes")

  const fail = (message: string): never =>
    redirect(`/checkout?error=${encodeURIComponent(message)}`)

  if (!fullName || !phone || !email || !provinceCode || !address) {
    fail("Completa nombre, teléfono, correo, provincia y dirección.")
  }

  // Defense in depth: the backend guard re-validates on completion.
  const config = await getPabloConfig()
  const provinceName = config?.provinces[provinceCode]
  if (!provinceName) {
    fail("Por ahora solo entregamos en San José, Alajuela, Cartago y Heredia.")
  }

  const result = await submitReviewOrder({
    fullName,
    phone,
    email,
    provinceCode,
    provinceName: provinceName!,
    address,
    directions: directions || undefined,
    notes: notes || undefined,
    countryCode: "cr",
  })
  if (result.status === "error") {
    fail(result.message)
  }
  await clearCartId()
  redirect(`/checkout/confirmed?order=${encodeURIComponent((result as { display: string }).display)}&review=1`)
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
