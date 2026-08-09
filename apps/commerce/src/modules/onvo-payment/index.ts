import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import OnvoPaymentProviderService from "./service"

/**
 * Registers ONVO as a Medusa payment provider (ADR-0006). The resulting
 * provider id is `pp_onvo_<id>` using the `id` given in medusa-config.ts.
 */
export default ModuleProvider(Modules.PAYMENT, {
  services: [OnvoPaymentProviderService],
})
