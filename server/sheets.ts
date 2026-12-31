// Google Sheets sync with a service account (JWT signed with node:crypto, Sheets REST API — no SDK).
// Every sync rewrites each tab from the database, so rows are never duplicated and the DB stays the source of truth.
import crypto from 'node:crypto';
import { env, pool, q1, getSettings } from './core';
import { buildReports } from './reports';

const creds = (() => {
  if (!env.serviceAccount) return null;
  try {
    const raw = env.serviceAccount.trim().startsWith('{') ? env.serviceAccount : Buffer.from(env.serviceAccount, 'base64').toString();
    return JSON.parse(raw) as { client_email: string; private_key: string };
  } catch {
    console.error('[sheets] GOOGLE_SERVICE_ACCOUNT_CREDENTIALS is not valid JSON/base64 JSON');
    return null;
  }
})();
export const sheetsReady = () => !!(creds && env.sheetId);
export const serviceAccountEmail = () => creds?.client_email || null;

let cached: { token: string; exp: number } | null = null;
async function accessToken() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: creds!.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(creds!.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  }).then((r) => r.json() as Promise<any>);
  if (!res.access_token) throw new Error(`Google token error: ${res.error_description || res.error}`);
  cached = { token: res.access_token, exp: Date.now() + res.expires_in * 1000 };
  return cached.token;
}

async function api(path: string, method = 'GET', body?: object): Promise<any> {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${env.sheetId}${path}`, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Sheets ${res.status}: ${json.error?.message || res.statusText}`);
  return json;
}

/** Full sync. Returns per-tab row counts; records the outcome in hk_meta for the Sheets page. */
export async function syncSheets(by: string) {
  const s = await getSettings();
  const reports = await buildReports(s.demoMode);
  const prefix = s.demoMode ? 'DEMO - ' : '';
  const counts = Object.fromEntries(Object.entries(reports).map(([k, v]) => [prefix + k, v.length - 1]));
  let result: { status: 'ok' | 'mock' | 'failed'; error?: string };
  if (!sheetsReady()) {
    result = { status: 'mock' };
  } else {
    try {
      const meta = await api('?fields=sheets.properties.title');
      const have = new Set((meta.sheets || []).map((x: any) => x.properties.title));
      const add = Object.keys(counts).filter((t) => !have.has(t));
      if (add.length) await api(':batchUpdate', 'POST', { requests: add.map((title) => ({ addSheet: { properties: { title } } })) });
      await api('/values:batchClear', 'POST', { ranges: Object.keys(counts).map((t) => `'${t}'`) });
      await api('/values:batchUpdate', 'POST', {
        valueInputOption: 'RAW',
        data: Object.entries(reports).map(([k, rows]) => ({ range: `'${prefix + k}'!A1`, values: rows })),
      });
      result = { status: 'ok' };
    } catch (err: any) {
      result = { status: 'failed', error: String(err.message).slice(0, 500) };
    }
  }
  const prev = (await q1<{ value: any }>(`select value from hk_meta where key = 'sheets'`))?.value || {};
  const value = {
    ...prev,
    lastAttemptAt: new Date().toISOString(),
    lastStatus: result.status,
    lastError: result.error || null,
    lastBy: by,
    counts,
    ...(result.status === 'ok' ? { lastSuccessAt: new Date().toISOString() } : {}),
  };
  await pool.query(`insert into hk_meta (key, value) values ('sheets', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(value)]);
  return { ...result, counts };
}
