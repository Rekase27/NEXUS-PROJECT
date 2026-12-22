/** Opens the runtime to the browser tests. Never part of the app. */
import { runDeviceCheck } from './check/device-check.js';
import { download } from './runtime/files.js';
import { browserHttp } from './runtime/http.js';
import { openAppRuntime } from './runtime/runtime.js';
import { openIndexedDbStore } from '@nexus/storage/browser';

Object.assign(window, {
  nexusTest: { browserHttp, openAppRuntime, openIndexedDbStore, runDeviceCheck, download },
});
