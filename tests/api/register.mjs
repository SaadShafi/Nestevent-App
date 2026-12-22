/**
 * Node loader for the API contract tests: runs the app's real src/api modules (TypeScript, type-stripped by
 * Node) against a backend. Resolves the `@/` alias and extensionless imports, and swaps React Native / Expo
 * modules for the tiny shims in ./shims.
 */
import { existsSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Target backend: API_TEST_URL (default: a local backend on :3000). These tests create data, so a non-local
// server needs API_TEST_ALLOW_REMOTE=1 on purpose.
const target = (process.env.API_TEST_URL ?? 'http://localhost:3000/api/v1').replace(/\/+$/, '');
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(target) && process.env.API_TEST_ALLOW_REMOTE !== '1') {
  throw new Error(`Refusing to run API tests against ${target} (set API_TEST_ALLOW_REMOTE=1 to allow).`);
}
process.env.EXPO_PUBLIC_API_URL = target;

const here = dirname(fileURLToPath(import.meta.url));
const src = resolvePath(here, '../../src');
const SHIMS = {
  'react-native': 'react-native.mjs',
  'expo-constants': 'expo-constants.mjs',
  'expo-device': 'expo-device.mjs',
  'expo-secure-store': 'expo-secure-store.mjs',
  'expo-location': 'expo-location.mjs',
  '@react-native-async-storage/async-storage': 'async-storage.mjs',
};

function withExtension(base) {
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    if (SHIMS[specifier]) return { url: pathToFileURL(resolvePath(here, 'shims', SHIMS[specifier])).href, shortCircuit: true };
    if (specifier.startsWith('@/')) {
      const file = withExtension(resolvePath(src, specifier.slice(2)));
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const file = withExtension(resolvePath(dirname(fileURLToPath(context.parentURL)), specifier));
      if (file && file !== resolvePath(dirname(fileURLToPath(context.parentURL)), specifier)) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
