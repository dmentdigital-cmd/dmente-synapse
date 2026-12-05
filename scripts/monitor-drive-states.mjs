import { readFile, writeFile, mkdir, rename, appendFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createSign } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncVerifiedState, sha } from './drive-state-to-synapse.mjs';

export const DEFAULT_FOLDER = '156DKmGKqakCACN-2Or6kGIdo1ZJ2685K';

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error(`REMOTE_HTTP_${response.status}`);
  return response.json();
}

export async function googleDrive(credentialsPath, folderId, request = jsonRequest) {
  if (!credentialsPath) throw new Error('GOOGLE_APPLICATION_CREDENTIALS_REQUIRED');
  const credentials = JSON.parse((await readFile(credentialsPath, 'utf8')).replace(/^\uFEFF/, ''));
  let bearer;
  let expires = 0;
  async function auth() {
    if (expires > Date.now()) return { Authorization: `Bearer ${bearer}` };
    const now = Math.floor(Date.now() / 1000);
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({ iss: credentials.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    const assertion = `${unsigned}.${signer.sign(credentials.private_key, 'base64url')}`;
    const response = await request('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
    if (!response.access_token) throw new Error('DRIVE_AUTHENTICATION_FAILED');
    bearer = response.access_token;
    expires = Date.now() + 3000000;
    return { Authorization: `Bearer ${bearer}` };
  }
  const base = 'https://www.googleapis.com/drive/v3/files';
  return {
    async list() {
      const folder = await request(`${base}/${encodeURIComponent(folderId)}?fields=id,name,mimeType,trashed`, { headers: await auth() });
      if (folder.trashed || folder.mimeType !== 'application/vnd.google-apps.folder') throw new Error('DRIVE_FOLDER_INVALID');
      const files = [];
      let pageToken = '';
      do {
        const params = new URLSearchParams({ q: `'${folderId}' in parents and trashed = false`, fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,parents,trashed)', pageSize: '100', ...(pageToken ? { pageToken } : {}) });
        const result = await request(`${base}?${params}`, { headers: await auth() });
        files.push(...result.files.filter(file => /\.md$/i.test(file.name)));
        pageToken = result.nextPageToken || '';
      } while (pageToken);
      return files;
    },
    async metadata(id) {
      const metadata = await request(`${base}/${encodeURIComponent(id)}?fields=id,name,mimeType,modifiedTime,parents,trashed`, { headers: await auth() });
      // Drive can omit parents for a shared file. Re-list the authorized folder
      // rather than assuming membership from the previous poll.
      if (!metadata.parents) {
        const member = (await this.list()).find(file => file.id === id);
        if (!member || member.modifiedTime !== metadata.modifiedTime) throw new Error('DRIVE_SOURCE_CHANGED');
        metadata.parents = member.parents;
      }
      return metadata;
    },
    async content(id) {
      const response = await fetch(`${base}/${encodeURIComponent(id)}?alt=media`, { headers: await auth(), redirect: 'error', signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw new Error(`DRIVE_CONTENT_HTTP_${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length > 400000) throw new Error('STATE_TOO_LARGE');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    },
  };
}

export function synapseConnection(token) {
  if (!token) throw new Error('SYNAPSE_CONNECTION_REQUIRED: SYNAPSE_MCP_WRITE_TOKEN or SYNAPSE_MCP_TOKEN');
  return async (name, args) => {
    const response = await jsonRequest('https://synapse.dmentedigital.co/mcp', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    if (response.error || response.result?.isError) throw new Error('SYNAPSE_MCP_REJECTED');
    if (!response.result?.structuredContent) throw new Error('SYNAPSE_INVALID_RESPONSE');
    return response.result.structuredContent;
  };
}

function controlConnection(env) {
  const origin = 'https://control.dmentedigital.co';
  const admin = env.DMENTE_CONTROL_HERMES_ADMIN_TOKEN;
  const publication = env.DMENTE_CONTROL_PUBLICATION_SECRET;
  const request = (route, token, options = {}) => {
    if (!token) throw new Error('DMENTE_CONTROL_CONNECTION_REQUIRED');
    return jsonRequest(origin + route, { ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers } });
  };
  return {
    catalog: () => request('/api/integrations/admin/projects', admin),
    draft: (payload, key) => request('/api/integrations/publications', publication, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(payload) }),
    async read(id, projection) {
      const query = new URLSearchParams({ organization_slug: projection.organization_slug, project_slug: projection.project_slug });
      const result = await request(`/api/integrations/admin/publications?${query}`, admin);
      const found = result.publications.find(item => item.id === id);
      return found ? { ...found, organization_slug: projection.organization_slug, project_slug: projection.project_slug } : {};
    },
  };
}

async function loadJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
}

export async function runMonitor(config, connections, storage, selectedIds) {
  const files = await connections.drive.list();
  const results = [];
  for (const file of files.filter(file => !selectedIds || selectedIds.includes(file.id))) {
    try {
      const registration = config.projects[file.id];
      if (!registration) throw new Error('PROJECT_NOT_REGISTERED');
      const result = await syncVerifiedState(file, registration, { ...connections, folderId: config.folder_id || DEFAULT_FOLDER, checkpoint: storage.files, save: connections.save });
      if (!result.unchanged) results.push({ file_id: file.id, ...result });
      if (storage.alerts[file.id]) { delete storage.alerts[file.id]; await connections.save(); }
    } catch (error) {
      // Logs contain only codes and Drive identifiers, never source text or HTTP bodies.
      const code = /^[A-Z_0-9 :]+$/.test(error.message) ? error.message : 'STATE_PROCESSING_FAILED';
      const signature = sha(`${file.modifiedTime}:${code}`);
      if (storage.alerts[file.id] !== signature) {
        storage.alerts[file.id] = signature;
        results.push({ file_id: file.id, error: code });
        await connections.save();
      }
    }
  }
  return results;
}

async function main() {
  const configPath = process.env.SYNAPSE_DRIVE_MONITOR_CONFIG;
  if (!configPath) throw new Error('SYNAPSE_DRIVE_MONITOR_CONFIG_REQUIRED');
  const config = await loadJson(configPath);
  if (!config?.projects || !config.state_directory) throw new Error('MONITOR_CONFIG_INVALID');
  const mcp = synapseConnection(process.env.SYNAPSE_MCP_WRITE_TOKEN || process.env.SYNAPSE_MCP_TOKEN);
  const directory = config.state_directory;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  // SQLite releases this cross-process lock after a crash as well as normal exit.
  const lock = new DatabaseSync(path.join(directory, 'monitor-lock.sqlite'));
  try { lock.exec('BEGIN IMMEDIATE'); } catch (error) {
    lock.close();
    if (error.errcode === 5 || error.code === 'SQLITE_BUSY') return;
    throw error;
  }
  try {
    const checkpoint = path.join(directory, 'checkpoint.json');
    const storage = await loadJson(checkpoint, { files: {}, alerts: {} });
    const save = async () => {
      const temporary = checkpoint + '.tmp';
      await writeFile(temporary, JSON.stringify(storage, null, 2) + '\n', { mode: 0o600 });
      await rename(temporary, checkpoint);
    };
    const drive = await googleDrive(process.env.GOOGLE_APPLICATION_CREDENTIALS, config.folder_id || DEFAULT_FOLDER);
    const emit = async (event, key) => {
      const outbox = path.join(directory, 'events');
      await mkdir(outbox, { recursive: true, mode: 0o700 });
      try {
        await writeFile(path.join(outbox, key + '.json'), JSON.stringify(event) + '\n', { mode: 0o600, flag: 'wx' });
      } catch (error) { if (error.code !== 'EEXIST') throw error; }
    };
    const selectedIds = process.argv.includes('--file') ? [process.argv[process.argv.indexOf('--file') + 1]] : undefined;
    const results = await runMonitor(config, { drive, mcp, control: controlConnection(process.env), emit, save }, storage, selectedIds);
    if (results.length) {
      await appendFile(path.join(directory, 'results.jsonl'), results.map(result => JSON.stringify({ at: new Date().toISOString(), ...result })).join('\n') + '\n', { mode: 0o600 });
      for (const result of results) console.log(JSON.stringify(result));
    }
  } finally {
    lock.exec('COMMIT');
    lock.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(/^[A-Z_0-9 :]+$/.test(error.message) ? error.message : 'MONITOR_CONNECTION_OR_CONFIGURATION_FAILED'); process.exitCode = 1; });
}
