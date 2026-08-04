import type { Metadata } from "next"
import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { Inter, Fraunces } from "next/font/google"
import { getBrand } from "@/brand"
import { getCart } from "@/lib/cart"
import "./globals.css"

const inter = Inter({ subsets: ["latin"], variable: "--font-active" })
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-active" })

export async function generateMetadata(): Promise<Metadata> {
  const brand = getBrand()
  return {
    title: brand.brand.name,
    description: brand.brand.tagline,
  }
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = getBrand()
  const cart = await getCart()
  const itemCount = cart?.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0
  const font = brand.brand.font === "serif" ? fraunces : inter

  const brandVars = {
    "--brand-primary": brand.brand.colors.primary,
    "--brand-accent": brand.brand.colors.accent,
  } as CSSProperties

  return (
    <html lang={brand.locales[0] ?? "en"} style={brandVars} className={font.variable}>
      <body className="min-h-screen bg-white text-brand [font-family:var(--font-active)]">
        <header className="border-b border-neutral-200">
          <div className="mx-auto flex max-w-5xl items-baseline justify-between px-6 py-5">
            <Link href="/" className="text-xl font-semibold tracking-tight">
              {brand.brand.name}
            </Link>
            <nav className="flex items-baseline gap-6 text-sm">
              <Link href="/products" className="hover:text-brand-accent">
                Shop
              </Link>
              <Link href="/cart" className="hover:text-brand-accent">
                Cart{itemCount > 0 ? ` (${itemCount})` : ""}
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
        <footer className="border-t border-neutral-200">
          <div className="mx-auto max-w-5xl px-6 py-6 text-xs text-neutral-500">
            {brand.brand.name} — {brand.brand.tagline}
          </div>
        </footer>
      </body>
    </html>
  )
}
