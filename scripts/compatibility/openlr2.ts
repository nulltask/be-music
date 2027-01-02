import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

/** The functions of `LR2f.cpp` the dump calls. */
const ENTRY_POINTS = ['InitGameplay', 'ParseBMSMETA', 'ParseBmsFile'];
/** Functions they reach that play no part in reading a chart. `DumpOpenLR2Charts.cpp` has empty ones. */
const REPLACED = [
  'AddReplayData',
  'ApplySoundFX',
  'FindAltImage',
  'FindAltSound',
  'GetRandomFile',
  'GetTimeWrap',
  'IsFileExist',
  'LoadBmsResource',
  'makeFileHash',
];
/** Headers that OpenLR2 includes and the loader needs nothing from. */
const EMPTY_HEADERS = ['vfw.h', 'malloc.h', 'md5.h', 'FMODex/fmod.h', 'sqlite/sqlite3.h', 'tinyxml/tinyxml.h'];

/**
 * Copies the functions `entryPoints` reach out of a C++ file that cannot be compiled as a whole, in file order. It goes
 * by the layout of OpenLR2's source: a definition starts in the first column and ends with a `}` there.
 */
export function extractFunctions(
  source: string,
  entryPoints: readonly string[],
  replaced: readonly string[] = [],
): string {
  const lines = source.split(/\r?\n/u);
  const functions: { name: string; text: string }[] = [];
  for (let start = 0; start < lines.length; start += 1) {
    const name = /^[A-Za-z_][\w\s*&:]*?[\s*&:](\w+)\s*\([^;]*$/u.exec(lines[start]!.replace(/\/\/.*$/u, ''))?.[1];
    if (name === undefined || /^(?:typedef|struct|extern|else|return)\b/u.test(lines[start]!)) continue;
    let end = start;
    while (end < lines.length && !lines[end]!.startsWith('}')) end += 1;
    functions.push({ name, text: lines.slice(start, end + 1).join('\n') });
    start = end;
  }
  const known = new Set(functions.map(({ name }) => name));
  for (const name of entryPoints) if (!known.has(name)) throw new Error(`OpenLR2's source has no ${name}`);
  const reached = new Set<string>();
  const pending = [...entryPoints];
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    if (reached.has(name) || replaced.includes(name)) continue;
    reached.add(name);
    for (const { text } of functions.filter((candidate) => candidate.name === name))
      // A call, but not of a method, and a function passed last, as the comparison of `qsort` is.
      for (const [, called, passed] of text
        .replaceAll(/\/\/.*$/gmu, '')
        .matchAll(/(?<![.>:\w])(\w+)\s*\(|,\s*(\w+)\s*\)/gu)) {
        const word = called ?? passed!;
        if (known.has(word)) pending.push(word);
      }
  }
  return functions
    .filter(({ name }) => reached.has(name))
    .map(({ text }) => `${text}\n`)
    .join('\n');
}

/** Builds the program that dumps LR2's reading of charts from an OpenLR2 checkout, and returns its path. */
export async function buildOpenLR2Dump(checkout: string, folder: string): Promise<string> {
  await rm(folder, { recursive: true, force: true });
  for (const header of EMPTY_HEADERS) {
    await mkdir(join(folder, header, '..'), { recursive: true });
    await writeFile(join(folder, header), '');
  }
  const shim = resolve(import.meta.dirname, 'openlr2-shim.h');
  for (const name of ['windows.h', 'Windows.h']) await copyFile(shim, join(folder, name));
  for (const name of ['structure.h', 'strclass.h', 'strclass.cpp', 'LR2f.h'])
    await copyFile(join(checkout, name), join(folder, name));
  const source = await readFile(join(checkout, 'LR2f.cpp'), 'utf8');
  const table = /^unsigned char channelConvert\[\][^;]*;/mu.exec(source)?.[0] ?? '';
  await writeFile(join(folder, 'functions.inc'), `${table}\n\n${extractFunctions(source, ENTRY_POINTS, REPLACED)}`);
  const program = join(folder, 'dump');
  await promisify(execFile)(process.env.CXX ?? 'clang++', [
    '-std=c++14',
    '-O1',
    '-w',
    // The source subtracts pointers it cast to int.
    '-fms-extensions',
    // LR2 is a 32-bit program, which calculates in double precision and rounds a float when it stores one.
    '-ffp-eval-method=double',
    '-ffp-contract=off',
    `-I${folder}`,
    join(folder, 'strclass.cpp'),
    resolve(import.meta.dirname, 'DumpOpenLR2Charts.cpp'),
    '-o',
    program,
  ]);
  return program;
}
