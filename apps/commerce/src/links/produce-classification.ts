import { defineLink } from "@medusajs/framework/utils"
import ProductModule from "@medusajs/medusa/product"

import ProduceCatalogModule from "../modules/produce-catalog"

/** Joins a product to its CABYS/fiscal classification without touching core. */
export default defineLink(
  ProductModule.linkable.product,
  ProduceCatalogModule.linkable.produceClassification,
)
