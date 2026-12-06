import type { Provenance } from '@/types';
import { getDataService } from '@/services/dataService';

/**
 * Data honesty: "Measured" may only be shown when the active data service is a real API.
 * With the mock adapter every meter and grid reading is simulated, so it is labelled Simulated.
 */
export function effectiveProvenance(provenance: Provenance): Provenance {
  if (provenance !== 'measured') return provenance;
  return getDataService().kind === 'api' ? 'measured' : 'simulated';
}
