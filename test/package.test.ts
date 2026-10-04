import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'mocha';
import ts from 'typescript';

describe('published package', () => {

  it('resolves declarations and runs in ESM and CommonJS consumers', () => {
    const root = path.resolve(__dirname, '..');
    const consumer = mkdtempSync(path.join(tmpdir(), 'get-value-consumer-'));
    const npm = process.env.npm_execpath;
    assert.ok(npm, 'run the packaging test with npm test');

    const runNpm = (args: string[], cwd: string) => execFileSync(process.execPath, [npm, ...args], { cwd });

    try {
      runNpm(['run', 'tsup'], root);
      const [packed] = JSON.parse(runNpm(['pack', '--json', '--pack-destination', consumer], root).toString());
      writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ private: true }));
      runNpm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', path.join(consumer, packed.filename)], consumer);

      const installed = path.join(consumer, 'node_modules/get-value');
      const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8'));
      for (const declaration of [manifest.types, manifest.exports['.'].types, manifest.exports['.'].import.types, manifest.exports['.'].require.types].filter(Boolean)) {
        assert.ok(existsSync(path.join(installed, declaration)), `missing declaration: ${declaration}`);
      }

      const source = [
        'import get from "get-value";',
        'const original = { nested: { value: "ok" } };',
        'const identity: typeof original = get(original);',
        'if (identity !== original || get(original, "nested.value") !== "ok") throw new Error("unexpected value");'
      ].join('\n');
      const files = ['consumer.mts', 'consumer.cts'].map(name => path.join(consumer, name));
      for (const file of files) writeFileSync(file, source);

      const program = ts.createProgram(files, {
        module: ts.ModuleKind.NodeNext,
        moduleResolution: ts.ModuleResolutionKind.NodeNext,
        target: ts.ScriptTarget.ES2022,
        strict: true,
        esModuleInterop: true,
        types: []
      });
      const diagnostics = ts.getPreEmitDiagnostics(program);
      assert.equal(diagnostics.length, 0, diagnostics.map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')).join('\n'));
      assert.equal(program.emit().emitSkipped, false);
      execFileSync(process.execPath, [path.join(consumer, 'consumer.mjs')]);
      execFileSync(process.execPath, [path.join(consumer, 'consumer.cjs')]);
    } finally {
      rmSync(consumer, { recursive: true, force: true });
    }
  }).timeout(60000);
});
