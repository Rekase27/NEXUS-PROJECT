/**
 * @nexus/nodes: the five first-release node implementations (workflow spec §6),
 * behind the connector contract (connector spec §7). Platform-neutral.
 */
import type { NodeImplementation } from '@nexus/engine';
import type { PackageInfo } from '@nexus/schema';
import { condition } from './condition.js';
import { httpRequest } from './http-request.js';
import { manualTrigger } from './manual-trigger.js';
import { saveFile } from './save-file.js';
import { transformJson } from './transform-json.js';

export const packageInfo: PackageInfo = {
  name: '@nexus/nodes',
  phase: 3,
  purpose: 'The five first-release node implementations',
  platformNeutral: true,
};

export const coreNodes: readonly NodeImplementation[] = [
  manualTrigger,
  httpRequest,
  condition,
  transformJson,
  saveFile,
];

export { fromBase64, toBase64 } from './bytes.js';
export { condition, evaluateRule } from './condition.js';
export { httpRequest } from './http-request.js';
export { manualTrigger } from './manual-trigger.js';
export { checkFilename, mimeTypeFor, saveFile } from './save-file.js';
export { transformJson } from './transform-json.js';
