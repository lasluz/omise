import { Module } from "@medusajs/framework/utils"
import { OrderStatusHistoryModuleService } from "./service"

export const ORDER_STATUS_HISTORY_MODULE = "order_status_history"

export default Module(ORDER_STATUS_HISTORY_MODULE, {
  service: OrderStatusHistoryModuleService,
})
