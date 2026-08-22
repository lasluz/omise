import { MedusaService } from "@medusajs/framework/utils"

import { ProduceClassification } from "./models/produce-classification"
import { ProducePresentation } from "./models/produce-presentation"

/** Auto-generated CRUD for both models (list/retrieve/create/update/delete). */
export class ProduceCatalogModuleService extends MedusaService({
  ProduceClassification,
  ProducePresentation,
}) {}
