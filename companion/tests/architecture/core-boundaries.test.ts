import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const coreDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/core');

const forbidden = [
  /from\s+['"]node:/,
  /from\s+['"][^'"]*(google|bridge|mcp|extension)\//,
  /from\s+['"]react(-dom)?(['"/])/,
  /from\s+['"]fastify['"]/,
  /from\s+['"]@modelcontextprotocol\//,
];

describe('companion core boundaries', () => {
  it('has no forbidden runtime, Google, or UI imports in src/core', () => {
    if (!existsSync(coreDir)) return;
    for (const file of readdirSync(coreDir).filter((f) => f.endsWith('.ts'))) {
      const source = readFileSync(join(coreDir, file), 'utf8');
      for (const pattern of forbidden) {
        expect(source, `${file} matched forbidden import ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
