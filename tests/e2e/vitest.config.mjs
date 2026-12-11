// The work order owns tests/e2e; keep the unit suite in the combined acceptance run.
import { mergeConfig } from 'vitest/config';
import base from '../../vite.config';

export default mergeConfig(base, { test: { include: ['tests/e2e/*.test.mjs'] } });
