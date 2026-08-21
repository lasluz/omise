import { Module } from "@medusajs/framework/utils"

import { ProduceCatalogModuleService } from "./service"

export const PRODUCE_CATALOG_MODULE = "produce_catalog"

export default Module(PRODUCE_CATALOG_MODULE, {
  service: ProduceCatalogModuleService,
})
