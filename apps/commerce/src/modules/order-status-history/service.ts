import { MedusaService } from "@medusajs/framework/utils"
import { OrderStatusChange } from "./models/order-status-change"

export class OrderStatusHistoryModuleService extends MedusaService({
  OrderStatusChange,
}) {}
