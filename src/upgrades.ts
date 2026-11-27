import type { CompanionStaticUpgradeScript } from '@companion-module/base'
import type { ModuleConfig } from './config.js'

/**
 * Migrations for configurations saved by earlier versions of this module.
 *
 * Nothing to migrate yet: 0.1.0 is the first release. Scripts added here are kept
 * forever, because Companion replays them for every connection that has not seen
 * them, so append rather than edit.
 */
export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = []
