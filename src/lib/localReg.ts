// Demo fallback store for HACK-INFI registrations, used only when the Supabase
// `registrations` table isn't set up yet (run supabase-registrations.sql to go
// live). Browser-local — great for demos on one device, NOT real multi-device
// storage. Each saved row carries _local:true so the admin portal can tell
// demo rows from real Supabase rows.
const KEY = 'hackinfi_registrations';

export type LocalReg = Record<string, any> & { id: string };

export function loadLocalRegs(): LocalReg[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveLocalReg(reg: LocalReg): void {
  const all = loadLocalRegs().filter((r) => r.id !== reg.id);
  all.unshift(reg);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function updateLocalReg(id: string, patch: Partial<LocalReg>): void {
  const all = loadLocalRegs().map((r) => (r.id === id ? { ...r, ...patch } : r));
  localStorage.setItem(KEY, JSON.stringify(all));
}
