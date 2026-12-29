import { performance } from 'node:perf_hooks';
import { clearTimeout, setTimeout } from 'node:timers';
import type { Clock } from './coordinator.js';

const epoch = Date.now() - performance.now();

export const systemClock: Clock = {
  now: () => Math.floor(epoch + performance.now()),
  schedule(delayMs, callback) {
    const handle = setTimeout(callback, delayMs);
    handle.unref();
    return () => clearTimeout(handle);
  },
};
