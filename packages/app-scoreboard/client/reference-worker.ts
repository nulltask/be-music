import init from 'sql.js';
import { readReferenceScores } from './reference-data.ts';

self.onmessage = async (event: MessageEvent<File>) => {
  try {
    const SQL = await init();
    const db = new SQL.Database(new Uint8Array(await event.data.arrayBuffer()));
    try {
      self.postMessage(readReferenceScores(db));
    } finally {
      db.close();
    }
  } catch {
    self.postMessage(null);
  }
};
