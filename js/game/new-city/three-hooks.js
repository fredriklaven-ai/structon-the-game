/** Låter tester i Node läsa moduler som importerar 'three'. */
import { register } from 'node:module';

const url = new URL('../../vendor/three.module.js', import.meta.url).href;
const hook = `export async function resolve(s, c, next) { return s === 'three' ? { url: ${JSON.stringify(url)}, shortCircuit: true } : next(s, c); }`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);
