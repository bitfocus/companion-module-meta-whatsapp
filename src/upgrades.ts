import type { CompanionStaticUpgradeScript } from '@companion-module/base'
import type { ModuleConfig } from './config.js'

// Nothing to migrate yet. Append rather than edit or remove: Companion tracks how
// many scripts a connection has already seen.
export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = []
