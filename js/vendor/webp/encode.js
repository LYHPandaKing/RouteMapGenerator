import { createEncode } from './encode.core.js';
const core = createEncode(async () => ({
  factory: (await import('./codec/enc/webp_enc.js')).default
}));
export const init = core.init;
export default core.encode;
