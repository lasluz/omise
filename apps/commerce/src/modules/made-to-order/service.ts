import { MedusaService } from "@medusajs/framework/utils"
import { ProductLeadTime } from "./models/product-lead-time"

/** Auto-generates CRUD (list/retrieve/create/update/delete ProductLeadTimes). */
export class MadeToOrderModuleService extends MedusaService({
  ProductLeadTime,
}) {}
