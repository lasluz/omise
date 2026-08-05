import { MedusaService } from "@medusajs/framework/utils"
import { OnvoPayment } from "./models/onvo-payment"
import { OnvoEvent } from "./models/onvo-event"

export class OnvoModuleService extends MedusaService({
  OnvoPayment,
  OnvoEvent,
}) {}
