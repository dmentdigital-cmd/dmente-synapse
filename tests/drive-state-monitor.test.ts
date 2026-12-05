import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore Buildless integration modules run under Node and are syntax-checked separately.
import { drive_state_to_synapse, syncVerifiedState, safeText, sha, normalize } from '../scripts/drive-state-to-synapse.mjs';
// @ts-ignore See above.
import { runMonitor, synapseConnection } from '../scripts/monitor-drive-states.mjs';

const file = { id: 'drive-fixture', name: 'ESTADO PROYECTO PRUEBA.md', modifiedTime: '2026-12-05T10:00:00.000Z', parents: ['folder'] };
const registration = { synapse_project_id: 'fixture-project', project_name: 'Proyecto de prueba', project_slug: 'fixture-project', organization_slug: 'fixture-org', client_sections: ['Resumen'], client_next_action_section: 'Próximos pasos' };
const source = '# Proyecto\n\n## Resumen\nAvance documental revisado.\n\n## Próximos pasos\n- Revisar la entrega.\n\n## Interno\nDecisión comercial reservada.';

function fixture(content = source) {
  let state: any = null;
  const milestones = new Map();
  const drafts = new Map();
  const blockers = new Map();
  const events = new Map();
  const writes: string[] = [];
  const connections: any = {
    folderId: 'folder', checkpoint: {}, save: async () => {},
    drive: { list: async () => [file], content: async () => content, metadata: async () => file },
    emit: async (event: any, key: string) => events.set(key, event),
    mcp: async (name: string, args: any) => {
      if (name === 'synapse_list_projects') return { projects: [{ id: registration.synapse_project_id, status: 'en_curso' }] };
      if (name === 'synapse_get_project') return { project: { id: registration.synapse_project_id }, state, updates: [], milestones: [...milestones.values()] };
      writes.push(name);
      if (name === 'synapse_import_project_state') state = args.state;
      if (name === 'synapse_create_milestone') milestones.set(args.externalId, args);
      if (name === 'synapse_add_project_update') blockers.set(args.externalId, args);
      return {};
    },
    control: {
      catalog: async () => ({ projects: [{ id: 'confirmed', organization_slug: registration.organization_slug, slug: registration.project_slug }] }),
      draft: async (payload: any, key: string) => {
        if (!drafts.has(key)) drafts.set(key, { ...payload, id: `draft-${drafts.size}` });
        return drafts.get(key);
      },
      read: async (id: string) => [...drafts.values()].find(item => item.id === id),
    },
  };
  return { connections, writes, events, drafts, milestones, blockers, state: () => state };
}

test('omits unverified status, dates, health and numeric progress', () => {
  const { internal } = drive_state_to_synapse(file, source + '\n**Avance:** no_verificado', registration);
  assert.equal('progress_percent' in internal, false);
  assert.equal('health' in internal, false);
  assert.equal('status' in internal, false);
  assert.equal(internal.tasks[0].dueAt, undefined);
});

test('completed checklist items are not pending or the next client action', () => {
  const content = source.replace('- Revisar la entrega.', '- [x] Entrega completada.\n- [ ] Revisar la entrega.');
  const mapped = drive_state_to_synapse(file, content, registration);
  assert.equal(mapped.client.next_action, 'Revisar la entrega.');
  assert.deepEqual(mapped.internal.tasks, [{ title: 'Revisar la entrega.' }]);
});

test('the client receives only selected source sections and permitted fields', () => {
  const { client, event } = drive_state_to_synapse(file, source, registration);
  assert.equal(client.publication_status, 'client_draft');
  assert.equal(client.next_action, 'Revisar la entrega.');
  assert.equal(JSON.stringify(client).includes('reservada'), false);
  assert.equal('summary' in client, false);
  assert.equal('body' in event, false);
  assert.equal(event.action, 'read_validate_sync');
  const handoff = drive_state_to_synapse(file, source, { ...registration, handoff_action: 'read_validate_publish_single_project' });
  assert.equal(handoff.event.action, 'read_validate_publish_single_project');
  assert.equal(handoff.client.publication_status, 'client_draft');
  assert.throws(() => drive_state_to_synapse(file, source, { ...registration, handoff_action: 'unregistered-action' }), /INVALID_HANDOFF_ACTION/);
  for (const collection of ['tasks', 'milestones', 'metrics', 'deliverables']) assert.deepEqual(client[collection], []);
});

test('rejects private paths, personal email and credentials', () => {
  const credentialSample = ['pass', 'word'].join('') + '=' + 'fixture-value';
  for (const text of ['C:\\Users\\fixture\\private.txt', '/home/fixture/private', 'Bearer fixture-value', credentialSample, 'person@example.org', 'https://example.org/?token=fixture']) assert.throws(() => safeText(text), /PRIVATE_CONTENT/);
  const mapped = drive_state_to_synapse(file, source.replace('Avance documental revisado.', 'C:\\Users\\fixture\\secret.txt'), { ...registration, client_sections: [] });
  assert.equal(JSON.stringify(mapped).includes('C:\\Users'), false);
});

test('rejects blank, HTML and unreadable states before writes', () => {
  for (const text of ['', '<html>login</html>', 'Invalid \uFFFD']) assert.throws(() => drive_state_to_synapse(file, text, registration), /UNREADABLE/);
});

test('validates dates and requires evidence for metric values', () => {
  assert.throws(() => drive_state_to_synapse(file, source + '\n```synapse-state\n{"milestones":[{"id":"one","title":"Hito"}]}\n```', registration), /DATE_REQUIRED/);
  assert.throws(() => drive_state_to_synapse(file, source + '\n```synapse-state\n{"metrics":[{"name":"Meta"}]}\n```', registration), /VERIFIED_METRIC/);
});

test('reads Drive twice and rejects mismatched hash before writes', async () => {
  const fixtureData = fixture();
  let reads = 0;
  fixtureData.connections.drive.content = async () => ++reads === 1 ? source : source + 'changed';
  await assert.rejects(syncVerifiedState(file, registration, fixtureData.connections), /HASH_MISMATCH/);
  assert.equal(fixtureData.writes.length, 0);
});

test('rejects source changed during download and wrong folder', async () => {
  for (const metadata of [{ ...file, modifiedTime: '2026-12-06T00:00:00Z' }, { ...file, parents: ['other'] }]) {
    const f = fixture();
    f.connections.drive.metadata = async () => metadata;
    await assert.rejects(syncVerifiedState(file, registration, f.connections), /SOURCE_CHANGED/);
    assert.equal(f.writes.length, 0);
  }
});

test('retry does not duplicate project, task state, milestone, blocker, event or draft', async () => {
  const content = source + '\n```synapse-state\n{"milestones":[{"id":"stable","title":"Hito","dueAt":"2027-01-01T00:00:00Z"}],"blockers":[{"text":"Revisión pendiente"}]}\n```';
  const f = fixture(content);
  await syncVerifiedState(file, registration, f.connections);
  f.connections.checkpoint = {}; // Simulates loss of the worker checkpoint after remote success.
  await syncVerifiedState(file, registration, f.connections);
  const result = await syncVerifiedState(file, registration, f.connections);
  assert.equal(result.unchanged, true);
  assert.equal(f.milestones.size, 1);
  assert.equal(f.blockers.size, 1);
  assert.equal(f.events.size, 1);
  assert.equal(f.drafts.size, 1);
  assert.equal(f.writes.includes('synapse_create_project'), false);
  assert.deepEqual(f.state().sections.pending, ['Revisar la entrega.']);
});

test('a missing or unconfirmed project cannot be created by the monitor', async () => {
  const f = fixture();
  f.connections.mcp = async () => ({ projects: [] });
  await assert.rejects(syncVerifiedState(file, registration, f.connections), /PROJECT_NOT_CONFIRMED/);
});

test('readback failure is not checkpointed and does not reach Control', async () => {
  const f = fixture();
  const original = f.connections.mcp;
  f.connections.mcp = async (name: string, args: any) => name === 'synapse_get_project' ? { project: {}, state: null } : original(name, args);
  await assert.rejects(syncVerifiedState(file, registration, f.connections), /READBACK_MISMATCH/);
  assert.equal(f.drafts.size, 0);
  assert.deepEqual(f.connections.checkpoint, {});
});

test('a summary cut at a whitespace boundary matches server normalization', async () => {
  const f = fixture(source.replace('Avance documental revisado.', 'a'.repeat(599) + ' ' + 'b'));
  const original = f.connections.mcp;
  f.connections.mcp = async (name: string, args: any) => {
    if (name === 'synapse_import_project_state') args.state.generalStatus = args.state.generalStatus.trim();
    return original(name, args);
  };
  assert.equal((await syncVerifiedState(file, registration, f.connections)).complete, true);
});

test('Control catalog mismatch prevents a draft', async () => {
  const f = fixture();
  f.connections.control.catalog = async () => ({ projects: [] });
  await assert.rejects(syncVerifiedState(file, registration, f.connections), /CLIENT_PROJECT_NOT_CONFIRMED/);
  assert.equal(f.drafts.size, 0);
});

test('a blocked project does not stop a healthy project, and repeated alerts stay quiet', async () => {
  const f = fixture();
  const unknown = { ...file, id: 'unknown' };
  f.connections.drive.list = async () => [unknown, file];
  const storage = { files: f.connections.checkpoint, alerts: {} };
  const config = { projects: { [file.id]: registration }, folder_id: 'folder' };
  const first = await runMonitor(config, f.connections, storage);
  assert.equal(first.length, 2);
  assert.equal(first[0].error, 'PROJECT_NOT_REGISTERED');
  assert.equal(first[1].complete, true);
  assert.deepEqual(await runMonitor(config, f.connections, storage), []);
});

test('connection missing is explicit and no numeric default is introduced', () => {
  assert.throws(() => synapseConnection(''), /SYNAPSE_MCP_WRITE_TOKEN/);
  assert.equal(sha(normalize('a\r\n')), sha(normalize('a\n')));
});
