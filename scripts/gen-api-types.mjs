#!/usr/bin/env node
/**
 * Regenerates src/api/openapi.d.ts from the backend's Swagger JSON (admin paths removed).
 *   npm run api:types                          # uses EXPO_PUBLIC_API_URL's host
 *   API_SPEC=http://localhost:3100/api/docs-json npm run api:types
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'https://nest-event-api.deployment.cc/api/v1';
const spec = process.env.API_SPEC ?? `${new URL(apiUrl).origin}/api/docs-json`;
const out = new URL('../src/api/openapi.d.ts', import.meta.url).pathname;

const res = await fetch(spec);
if (!res.ok) throw new Error(`GET ${spec} → ${res.status}`);
const doc = await res.json();
doc.paths = Object.fromEntries(Object.entries(doc.paths).filter(([p]) => !p.includes('/admin')));

const dir = mkdtempSync(join(tmpdir(), 'nest-openapi-'));
const tmp = join(dir, 'openapi.json');
writeFileSync(tmp, JSON.stringify(doc));
execFileSync('npx', ['-y', 'openapi-typescript@7', tmp, '-o', out], { stdio: 'inherit' });
const header = '/* Generated from the backend OpenAPI spec (admin paths removed). Regenerate: `npm run api:types`. Do not edit by hand. */\n';
writeFileSync(out, header + readFileSync(out, 'utf8'));
console.log(`${Object.keys(doc.paths).length} paths → ${out}`);
