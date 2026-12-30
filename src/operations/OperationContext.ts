import type { EventInput, LibreDrawEventMap } from '../types/events';
import type { Action, CoordinateRounder, LibreDrawFeature } from '../types/features';
import type { AreaMeasure } from '../utils/area';

/**
 * The smallest set of dependencies an editing operation needs: read and
 * write the store, record one history step, emit events, round coordinates
 * to the instance's precision, and measure areas.
 *
 * Rendering is deliberately absent. An operation changes the store and
 * reports what it did; the caller (facade or mode) redraws and re-syncs
 * any selection afterwards. `ModeContext` satisfies this structurally, so
 * a mode can hand over its own context.
 */
export interface OperationContext {
  store: {
    add(feature: LibreDrawFeature): LibreDrawFeature;
    update(id: string, feature: LibreDrawFeature): void;
    remove(id: string): LibreDrawFeature | undefined;
    getById(id: string): LibreDrawFeature | undefined;
  };
  history: {
    push(action: Action): void;
  };
  events: {
    emit<K extends keyof LibreDrawEventMap>(type: K, payload: EventInput<K>): void;
  };
  /** Rounds a shape before it is validated and stored. */
  round: CoordinateRounder;
  /** Computes areas as `getArea()` does. */
  measureArea: AreaMeasure;
}
