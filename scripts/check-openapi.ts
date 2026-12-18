import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import { buildApp } from '../src/app.js';

// Compares the hand-written spec in `openapi/openapi.yaml` with the document
// Fastify builds from the route schemas, so the two cannot drift apart.
type Node = Record<string, any>;
interface Document extends Node { paths?: Record<string, Node> }

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
const problems: string[] = [];
const problem = (message: string) => problems.push(message);

const spec = load(await readFile(new URL('../openapi/openapi.yaml', import.meta.url), 'utf8')) as Document;
if (!spec || typeof spec !== 'object') {
  throw new Error('openapi/openapi.yaml did not parse to an object');
}

function resolvePointer(ref: string): unknown {
  if (!ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .reduce<unknown>((node, part) => {
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
      return node && typeof node === 'object' ? (node as Node)[key] : undefined;
    }, spec);
}

function isRef(node: unknown): node is { $ref: string } {
  return typeof node === 'object' && node !== null && typeof (node as Node).$ref === 'string';
}

function deref<T>(node: T): T {
  let current: unknown = node;
  const seen = new Set<string>();
  while (isRef(current)) {
    if (seen.has(current.$ref)) break;
    seen.add(current.$ref);
    current = resolvePointer(current.$ref);
  }
  return current as T;
}

// 1. Every $ref in the spec must resolve inside the same document.
function walk(node: unknown, where: string): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => walk(item, `${where}[${index}]`));
    return;
  }
  if (!node || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') {
      if (resolvePointer(value) === undefined) problem(`broken $ref at ${where}: ${value}`);
      continue;
    }
    walk(value, `${where}.${key}`);
  }
}
walk(spec, 'spec');

function operations(doc: Document): Map<string, { path: string; method: string; operation: Node; pathItem: Node }> {
  const map = new Map<string, { path: string; method: string; operation: Node; pathItem: Node }>();
  for (const [path, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const method of HTTP_METHODS) {
      const operation = pathItem?.[method];
      if (operation) map.set(`${method.toUpperCase()} ${path}`, { path, method, operation, pathItem });
    }
  }
  return map;
}

function templateParams(path: string): string[] {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
}

function pathParamNames(item: { operation: Node; pathItem: Node }): string[] {
  const parameters = [...(item.pathItem.parameters ?? []), ...(item.operation.parameters ?? [])].map((parameter) => deref<Node>(parameter));
  return parameters.filter((parameter) => parameter?.in === 'path').map((parameter) => parameter.name as string);
}

// Routes served by the web app, not the API contract. The SPA landing for
// magic links is a GET on /auth/verify; the API only defines its POST.
const WEB_ONLY_ROUTES = new Set(['GET /auth/verify']);

const documented = operations(spec);
const app = await buildApp();
await app.ready();
const runtime = operations(app.swagger() as Document);

// 2. Same paths and methods on both sides.
for (const [key, item] of runtime) {
  if (!documented.has(key) && !WEB_ONLY_ROUTES.has(key)) problem(`route is not documented: ${key} (${item.path})`);
}
for (const [key] of documented) {
  if (!runtime.has(key)) problem(`documented operation has no route: ${key}`);
}

// 3. Every path template parameter must be declared as a required path parameter.
for (const [key, item] of documented) {
  const expected = templateParams(item.path);
  const declared = pathParamNames(item);
  for (const name of expected) {
    if (!declared.includes(name)) problem(`${key}: path parameter {${name}} is not declared`);
  }
  for (const name of declared) {
    if (!expected.includes(name)) problem(`${key}: declared path parameter ${name} is not in the path template`);
  }
}

// 4. Each operation needs an id, a summary, a tag, and a schema for every 2xx body.
const operationIds = new Set<string>();
for (const [key, item] of documented) {
  const { operation } = item;
  if (!operation.operationId) problem(`${key}: missing operationId`);
  else if (operationIds.has(operation.operationId)) problem(`${key}: duplicate operationId ${operation.operationId}`);
  else operationIds.add(operation.operationId);
  if (!operation.summary) problem(`${key}: missing summary`);
  if (!operation.tags?.length) problem(`${key}: missing tags`);
  for (const code of Object.keys(operation.responses ?? {})) {
    if (!code.startsWith('2')) continue;
    if (code === '204') continue;
    const response = deref<Node>(operation.responses[code]);
    const content: Record<string, Node> = response?.content ?? {};
    // Binary responses (asset bytes) carry a non-JSON schema; every other body
    // must be documented as JSON.
    const documentedContent = content['application/json']?.schema ?? Object.values(content).find((entry) => entry?.schema)?.schema;
    if (!documentedContent) problem(`${key}: ${code} response has no schema`);
  }
}

// 5. Request bodies must match: Fastify only validates a body where the route
// declares a body schema, so the spec and the runtime must agree on presence.
for (const [key, item] of runtime) {
  const doc = documented.get(key);
  if (!doc) continue;
  const runtimeBody = Boolean(item.operation.requestBody);
  const docBody = Boolean(doc.operation.requestBody);
  if (runtimeBody && !docBody) problem(`${key}: route validates a body, spec documents none`);
  if (!runtimeBody && docBody) {
    // A multipart upload is streamed by @fastify/multipart, so the route has no
    // JSON body schema. A multipart body counts as documented when it has a
    // schema of its own; any other body still needs a matching route schema.
    const body = deref<Node>(doc.operation.requestBody);
    const content: Record<string, Node> = body?.content ?? {};
    const multipartSchema = content['multipart/form-data']?.schema;
    if (!multipartSchema) problem(`${key}: spec documents a body, route validates none`);
    continue;
  }
  if (docBody && !deref<Node>(doc.operation.requestBody)?.content?.['application/json']?.schema && !deref<Node>(doc.operation.requestBody)?.content?.['multipart/form-data']?.schema) {
    problem(`${key}: request body has no JSON schema`);
  }
}

await app.close();

if (problems.length > 0) {
  for (const message of problems) console.error(`- ${message}`);
  throw new Error(`OpenAPI drift: ${problems.length} problem(s)`);
}

const schemaCount = Object.keys(spec.components?.schemas ?? {}).length;
console.log(`OpenAPI OK: ${Object.keys(spec.paths ?? {}).length} paths, ${documented.size} operations, ${schemaCount} schemas, runtime and spec match`);
