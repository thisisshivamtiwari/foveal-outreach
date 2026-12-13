// Tiny JSON store in data/. Written atomically so a crash never corrupts it.
import fs from 'node:fs';
import path from 'node:path';

export function makeStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'leads.json');
  const settingsFile = path.join(dataDir, 'settings.json');
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const write = (f, v) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); };
  return {
    all: () => read(file, []),
    get: (id) => read(file, []).find((l) => l.id === id),
    save(lead) {
      const all = read(file, []);
      const i = all.findIndex((l) => l.id === lead.id);
      if (i >= 0) all[i] = lead; else all.unshift(lead);
      write(file, all);
      return lead;
    },
    // Adds many new leads at once, keeping their order (first row on top).
    addMany(leads) { write(file, [...leads, ...read(file, [])]); return leads; },
    remove(id) { write(file, read(file, []).filter((l) => l.id !== id)); },
    settings: () => ({ dailySendCap: 30, engine: 'auto', defaultStyle: 'money', ...read(settingsFile, {}) }),
    saveSettings(s) { write(settingsFile, { ...read(settingsFile, {}), ...s }); },
  };
}
