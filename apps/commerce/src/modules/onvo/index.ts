import { Module } from "@medusajs/framework/utils"
import { OnvoModuleService } from "./service"

export const ONVO_MODULE = "onvo"

export default Module(ONVO_MODULE, {
  service: OnvoModuleService,
})
