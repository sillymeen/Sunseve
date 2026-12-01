import { buildApp } from '../src/app.js';
const app = await buildApp();
await app.ready();
const document = app.swagger();
const paths = Object.keys(document.paths ?? {});
if (paths.length < 10) throw new Error(`expected at least 10 OpenAPI paths, got ${paths.length}`);
console.log(`OpenAPI OK: ${paths.length} paths`);
await app.close();
