/**
 * BMS difficulty table documents: the header (`header.json`: `name`, `symbol`, `data_url`, `level_order`) and the chart
 * list behind `data_url` (an array of `{md5, sha256?, level, title?, artist?}`). The Scoreboard keeps what it needs to
 * show a player's lamps per level (docs/scoreboard.md section 7).
 */

/** The most entries kept from one table; a longer list is cut there. */
export const MAX_TABLE_ENTRIES = 10_000;

export interface DifficultyTableHeader {
  name: string;
  symbol: string;
  /** `data_url`, resolved against the header's own URL. */
  dataURL: string;
  levelOrder: string[];
}

export interface DifficultyTableChart {
  md5: string | null;
  sha256: string | null;
  level: string;
  title: string;
  artist: string;
}

const MD5 = /^[0-9a-f]{32}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** Parses JSON that may start with a UTF-8 BOM, as some tables serve it; `undefined` when it is not JSON. */
function parseJSON(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^﻿/u, '').trim());
  } catch {
    return undefined;
  }
}

const label = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

const hash = (value: unknown, pattern: RegExp): string | null => {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return pattern.test(text) ? text : null;
};

/**
 * Reads a table header served at `headerURL`. `undefined` when it is not a JSON object or names no chart list. A
 * header without a name takes its symbol, then its host.
 */
export function parseDifficultyTableHeader(text: string, headerURL: string): DifficultyTableHeader | undefined {
  const header = parseJSON(text);
  if (typeof header !== 'object' || header === null || Array.isArray(header)) return undefined;
  const fields = header as Record<string, unknown>;
  const rawDataURL = label(fields.data_url);
  if (rawDataURL.length === 0) return undefined;
  let dataURL: string;
  try {
    dataURL = new URL(rawDataURL, headerURL).href;
  } catch {
    return undefined;
  }
  const symbol = label(fields.symbol);
  const levelOrder = Array.isArray(fields.level_order)
    ? [...new Set(fields.level_order.map(label).filter((level) => level.length > 0))]
    : [];
  return { name: label(fields.name) || symbol || new URL(headerURL).host, symbol, dataURL, levelOrder };
}

/**
 * Reads a table's chart list. An entry needs a level and an MD5 or a SHA-256 of 32 or 64 hex digits; others are left
 * out, as are those past {@link MAX_TABLE_ENTRIES}. `undefined` when the document is not a JSON array.
 */
export function parseDifficultyTableData(text: string): DifficultyTableChart[] | undefined {
  const data = parseJSON(text);
  if (!Array.isArray(data)) return undefined;
  const charts: DifficultyTableChart[] = [];
  for (const item of data) {
    if (charts.length >= MAX_TABLE_ENTRIES) break;
    if (typeof item !== 'object' || item === null) continue;
    const fields = item as Record<string, unknown>;
    const level = label(fields.level);
    const md5 = hash(fields.md5, MD5);
    const sha256 = hash(fields.sha256, SHA256);
    if (level.length === 0 || (md5 === null && sha256 === null)) continue;
    charts.push({ md5, sha256, level, title: label(fields.title), artist: label(fields.artist) });
  }
  return charts;
}

/** A table's levels: those of `level_order` that have entries first, then the rest as the entries first name them. */
export function orderTableLevels(levelOrder: readonly string[], levels: readonly string[]): string[] {
  const present = new Set(levels);
  return [...new Set([...levelOrder.filter((level) => present.has(level)), ...levels])];
}
