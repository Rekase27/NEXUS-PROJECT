/** Transform/JSON, version 1 (workflow spec §6.4). */
import { nexusError, type NodeImplementation } from '@nexus/engine';
import { asJson, typeOf } from './json.js';

export const transformJson: NodeImplementation = {
  type: 'core.transform-json',
  typeVersion: 1,
  execute(_ctx, _input, config) {
    const source = config['source'];
    switch (config['operation']) {
      case 'build':
        // Every template in it was filled in by the engine.
        return Promise.resolve({ port: 'main', value: asJson(config['template'] ?? null) });
      case 'parse':
        if (typeof source !== 'string') {
          return Promise.resolve({
            error: nexusError(
              'TYPE_MISMATCH',
              `"parse" needs text; it got ${typeOf(source)}.`,
              'data',
              {
                hint: 'Point "source" at a text value.',
              },
            ),
          });
        }
        try {
          return Promise.resolve({ port: 'main', value: JSON.parse(source) as never });
        } catch {
          return Promise.resolve({
            error: nexusError('INVALID_JSON', 'The text isn’t valid JSON.', 'data', {
              hint: 'Check the source text.',
            }),
          });
        }
      case 'stringify':
        return Promise.resolve({
          port: 'main',
          value: JSON.stringify(source ?? null, null, config['pretty'] === true ? 2 : undefined),
        });
      default:
        throw new Error(`Unknown operation ${String(config['operation'])}.`); // validation refuses it first
    }
  },
};
