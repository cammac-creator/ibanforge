/**
 * Les lectures lourdes de `stats.sqlite`, par nom (30.12.2026).
 *
 * Une seule table pour les deux chemins : le fil de lecture (`stats-worker.ts`)
 * et le repli sur le fil principal (`stats-offload.ts`) appellent la même
 * fonction, donc rendent la même réponse.
 *
 * 🚨 N'ajouter ici qu'une fonction qui LIT `stats.sqlite` et rien d'autre : le fil
 * ouvre la base en lecture seule et refuse la base BIC (`useStatsReaderConnection`,
 * db.ts) ; aucune lecture d'ici ne touche la base de conformité. `getTrafficTrend` n'y est pas
 * parce qu'elle écrit : elle range les jours clos.
 */
import {
  getBotProfiles,
  getBusinessFunnel,
  getClientProfiles,
  getCohortFootprint,
  getErrorStats,
  getHourlyStats,
  getMcpSourceFamilies,
  getMcpToolStats,
  getPatternStats,
  getSourceStats,
  getStats,
  getStatsHistory,
  getStatusByPath,
} from './stats.js';
import { getActivation } from './activation.js';
import { readBusinessSummary } from '../routes/admin-business.js';
import { readScannerBreakdown, readScanners } from '../routes/admin-scanners.js';

export const STATS_READERS = {
  getActivation,
  getBotProfiles,
  getBusinessFunnel,
  getClientProfiles,
  getCohortFootprint,
  getErrorStats,
  getHourlyStats,
  getMcpSourceFamilies,
  getMcpToolStats,
  getPatternStats,
  getSourceStats,
  getStats,
  getStatsHistory,
  getStatusByPath,
  readBusinessSummary,
  readScannerBreakdown,
  readScanners,
} as const;

export type StatsReaders = typeof STATS_READERS;
export type StatsReaderName = keyof StatsReaders;
