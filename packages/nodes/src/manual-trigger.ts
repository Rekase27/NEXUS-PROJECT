/** Manual Trigger, version 1 (workflow spec §6.1). */
import type { NodeImplementation } from '@nexus/engine';
import { asJson } from './json.js';

export const manualTrigger: NodeImplementation = {
  type: 'core.manual-trigger',
  typeVersion: 1,
  // The run's input, or sampleInput when the user gave none. A JSON null counts as none.
  execute(_ctx, input, config) {
    return Promise.resolve({
      port: 'main',
      value: input !== null ? input : asJson(config['sampleInput'] ?? {}),
    });
  },
};
