// Coordinator persistence (SQLite via node:sqlite). Holds metadata, requests,
// approvals, job records, agent runs and the audit log. Never raw records.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export class Store {
  constructor(file = ':memory:') {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, json TEXT NOT NULL);
    `);
    this.putState = this.db.prepare('INSERT INTO state (key, json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET json = excluded.json');
    this.getState = this.db.prepare('SELECT json FROM state WHERE key = ?');
    this.putEvent = this.db.prepare('INSERT OR REPLACE INTO events (seq, json) VALUES (?, ?)');
    this.putRun = this.db.prepare('INSERT INTO runs (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json');
  }

  save(key, value) {
    this.putState.run(key, JSON.stringify(value));
  }

  load(key) {
    const row = this.getState.get(key);
    return row ? JSON.parse(row.json) : null;
  }

  appendEvent(event) {
    this.putEvent.run(event.seq, JSON.stringify(event));
  }

  events() {
    return this.db.prepare('SELECT json FROM events ORDER BY seq').all().map((r) => JSON.parse(r.json));
  }

  saveRun(run) {
    this.putRun.run(run.id, JSON.stringify(run));
  }

  runs() {
    return this.db.prepare('SELECT json FROM runs').all().map((r) => JSON.parse(r.json));
  }

  clear() {
    this.db.exec('DELETE FROM state; DELETE FROM events; DELETE FROM runs;');
  }
}
