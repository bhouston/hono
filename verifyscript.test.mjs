// Run with node verifyscript.test.mjs from this directory on Node 26.
import { findCounterexample } from '@verifyscript/core';
import { deepStrictEqual } from 'node:assert/strict';

const test = process.env.VITEST ? (await import('vitest')).test : (_, run) => run();

function check(name, generate, property) {
  test(name, () => {
    const failure = findCounterexample(generate, property, { numRuns: 5000 });
    deepStrictEqual(failure, undefined);
  });
}

import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Load a closed, file-private declaration unchanged without exposing it in the package API.
async function loadHelper(path, name) {
  const source = ts.createSourceFile(path, readFileSync(new URL(path, import.meta.url), 'utf8'), ts.ScriptTarget.Latest);
  const declaration = source.statements.find(s =>
    ts.isFunctionDeclaration(s) ? s.name?.text === name :
    ts.isVariableStatement(s) && s.declarationList.declarations[0].name.getText(source) === name);
  if (!declaration) throw new Error('Missing helper ' + name);
  const code = ts.transpileModule(declaration.getText(source) + '\nexport default ' + name,
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } }).outputText;
  return (await import('data:text/javascript,' + encodeURIComponent(code))).default;
}

const isDynamicRoute = await loadHelper('./src/helper/ssg/utils.ts', 'isDynamicRoute');
const parseCidrPrefix = await loadHelper('./src/middleware/ip-restriction/index.ts', 'parseCidrPrefix');
const parseQuality = await loadHelper('./src/utils/accept.ts', 'parseQuality');
const getMediaType = await loadHelper('./src/validator/validator.ts', 'getMediaType');

check('dynamic path segments', i => Array.from({ length: i(0, 12) }, () => 'a/:*'[i(0, 3)]).join(''), path => {
  const result = isDynamicRoute(path);
  return (path.includes('/') || !path.startsWith(':') || result) && ((path !== '' && path !== '/') || !result);
});
check('CIDR prefix bounds', i => ({ prefix: String(i(0, 128)), max: 128 }), ({ prefix, max }) =>
  /^[0-9]{1,3}$/.test(prefix) && parseCidrPrefix('::/' + prefix, prefix, max) <= max);
check('quality range', i => [undefined, '', 'NaN', String(i(-200, 200) / 100)][i(0, 3)], token => {
  const q = parseQuality(token);
  return q >= 0 && q <= 1 && (token === 'NaN' ? q === 0 : token ? true : q === 1);
});
check('media type defaults', i => [undefined, '', 'multipart/form-data', 'application/x-www-form-urlencoded'][i(0, 3)],
  value => getMediaType(value) === (value ?? ''));
