import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"

import ProduceCatalogModule from "../modules/produce-catalog"

/** Joins a variant to its unit of sale and pack equivalence (ADR-0009). */
export default defineLink(
  ProductModule.linkable.productVariant,
  ProduceCatalogModule.linkable.producePresentation,
)
