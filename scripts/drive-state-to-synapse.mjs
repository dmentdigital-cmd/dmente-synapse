import { createHash } from 'node:crypto';

export const sha = value => createHash('sha256').update(value).digest('hex');
export const normalize = text => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd();
const unverified = /^(?:no[_ ]verificado|sin definir|por confirmar|n\/?a)$/i;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function safeText(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('EMPTY_TEXT');
  if (/(?:[a-z]:[\\/]|\\\\|\/(?:home|root|Users|data|opt|etc)\/|file:\/\/|\.env\b|-----BEGIN .*PRIVATE KEY|Bearer\s+\S+|(?:api[_ -]?key|password|contrase[nñ]a|secret|token)\s*[:=]\s*\S+|\b(?:sk-[A-Za-z0-9]{16,}|gh[pous]_[A-Za-z0-9]{20,})|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|https?:\/\/[^\s]*[?&](?:token|key|secret)=)/i.test(value)) {
    throw new Error('PRIVATE_CONTENT_REJECTED');
  }
  return value.trim();
}

function cleanLine(value) {
  return value.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`_]/g, '').trim();
}

export function section(markdown, pattern) {
  const lines = normalize(markdown).split('\n');
  const start = lines.findIndex(line => /^##\s/.test(line) && pattern.test(cleanLine(line.replace(/^##\s*/, '').replace(/^\d+[.)]\s*/, ''))));
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && /^##\s/.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

function approvedLines(text, max = 1600) {
  const output = [];
  for (const raw of text.split('\n')) {
    const line = cleanLine(raw);
    if (!line || /^[-|]+$/.test(line) || line.startsWith('|')) continue;
    try { output.push(safeText(line)); } catch { /* Private lines stay in Drive. */ }
  }
  return output.join('\n').slice(0, max);
}

export function drive_state_to_synapse(file, content, registration) {
  if (!file.id || !file.name || !file.modifiedTime || !Number.isFinite(Date.parse(file.modifiedTime))) throw new Error('DRIVE_METADATA_REQUIRED');
  if (!content.trim() || content.includes('\uFFFD') || /^\s*<!doctype|^\s*<html/i.test(content) || Buffer.byteLength(content) > 400000) throw new Error('UNREADABLE_STATE');
  if (!registration || !slug.test(registration.synapse_project_id) || !registration.project_name) throw new Error('PROJECT_NOT_REGISTERED');
  safeText(registration.project_name);
  const hash = sha(normalize(content));
  const sourceReference = `${file.id}:${file.modifiedTime}:${hash}`;
  const result = {
    project_name: registration.project_name,
    project_slug: registration.project_slug,
    source_reference: sourceReference,
    source_date: file.modifiedTime,
    content_hash: hash,
    summary: approvedLines(section(content, /^(?:resumen|resumen ejecutivo|resumen del proyecto)$/i)) || registration.project_name,
    blockers: [], milestones: [], tasks: [], metrics: [], updated_by: 'hermes',
  };
  const action = content.match(/^\s*(?:[-*]\s*)?\*{0,2}(?:próxima acción|siguiente acción)\*{0,2}:\*{0,2}\s*(.+)$/im);
  if (action && !unverified.test(cleanLine(action[1]))) result.next_action = safeText(cleanLine(action[1]));
  const progress = content.match(/^\s*(?:[-*]\s*)?\*{0,2}(?:avance|progreso)\*{0,2}:\*{0,2}\s*(\d{1,3}(?:\.\d+)?)\s*%\s*$/im);
  if (progress && Number(progress[1]) <= 100) result.progress_percent = Number(progress[1]);
  const status = content.match(/^\s*\*{0,2}estado\*{0,2}:\*{0,2}\s*(en_curso|propuesta|pausado|completado|facturado|cancelado)\s*$/im);
  if (status) result.status = status[1];
  const health = content.match(/^\s*\*{0,2}semáforo\*{0,2}:\*{0,2}\s*(rojo|amarillo|verde)\s*$/im);
  if (health) result.health = health[1];
  const tasks = section(content, /^(?:próximos pasos.*|pendientes priorizados.*|pendientes|en progreso)$/i);
  result.tasks = tasks.split('\n').filter(line => /^(?:\d+[.)]|[-*])\s+/.test(line) && !/^(?:\d+[.)]|[-*])\s+\[[xX]\]/.test(line)).flatMap(line => {
    const title = cleanLine(line.replace(/^(?:\d+[.)]|[-*])\s+(?:\[ \]\s*)?/, ''));
    try { return [{ title: safeText(title).slice(0, 300).trim() }]; } catch { return []; }
  }).slice(0, 30);
  const block = content.match(/```synapse-state\s*\n([\s\S]*?)\n```/);
  if (block) {
    const explicit = JSON.parse(block[1]);
    if (Object.keys(explicit).some(key => !['blockers', 'milestones', 'tasks', 'metrics'].includes(key))) throw new Error('UNSUPPORTED_INTERNAL_FIELDS');
    for (const collection of Object.keys(explicit)) {
      if (!Array.isArray(explicit[collection]) || explicit[collection].length > 30) throw new Error('INVALID_COLLECTION');
      safeText(JSON.stringify(explicit[collection]));
      result[collection] = explicit[collection];
    }
  }
  for (const task of result.tasks) {
    if (!task || typeof task !== 'object' || Object.keys(task).some(key => !['title'].includes(key))) throw new Error('UNSUPPORTED_TASK_FIELDS');
    safeText(task.title);
  }
  for (const blocker of result.blockers) {
    if (!blocker || Object.keys(blocker).some(key => key !== 'text')) throw new Error('UNSUPPORTED_BLOCKER_FIELDS');
    safeText(blocker.text);
  }
  for (const milestone of result.milestones) {
    if (!milestone || Object.keys(milestone).some(key => !['id', 'title', 'dueAt', 'status', 'ownerName', 'notes'].includes(key))) throw new Error('UNSUPPORTED_MILESTONE_FIELDS');
    if (!milestone.id || !milestone.title || !milestone.dueAt || !/(Z|[+-]\d\d:\d\d)$/.test(milestone.dueAt) || !Number.isFinite(Date.parse(milestone.dueAt))) throw new Error('VERIFIED_MILESTONE_DATE_REQUIRED');
    if (milestone.status && !['pending', 'in_progress', 'blocked', 'done', 'cancelled'].includes(milestone.status)) throw new Error('INVALID_MILESTONE_STATUS');
  }
  for (const metric of result.metrics) {
    if (!metric || Object.keys(metric).some(key => !['name', 'unit', 'targetTotal', 'plannedToDate', 'achieved'].includes(key))) throw new Error('UNSUPPORTED_METRIC_FIELDS');
    safeText(metric.name);
    if (![metric.targetTotal, metric.achieved].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0)) throw new Error('VERIFIED_METRIC_VALUES_REQUIRED');
  }
  // The client projection is opt-in. A heading is a source selector, not a copy of the state.
  const visible = (registration.client_sections || []).map(heading => {
    const quoted = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return section(content, new RegExp(`^${quoted}$`, 'i'));
  });
  const clientBody = approvedLines(visible.join('\n'), 6000);
  const actionSection = registration.client_next_action_section;
  const clientAction = actionSection ? approvedLines(section(content, new RegExp(`^${actionSection.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'))).split('\n').find(line => /^(?:\d+[.)]|[-+])\s+/.test(line) && !/^(?:\d+[.)]|[-+])\s+\[[xX]\]/.test(line))?.replace(/^(?:\d+[.)]|[-+])\s+(?:\[ \]\s*)?/, '').slice(0, 500) : undefined;
  if (clientBody && !clientAction) throw new Error('CLIENT_NEXT_ACTION_SOURCE_REQUIRED');
  const client = clientBody ? {
    organization_slug: registration.organization_slug, project_slug: registration.project_slug,
    source_type: 'hermes', source_reference: sourceReference, title: registration.project_name,
    body: clientBody, publication_status: 'client_draft', next_action: clientAction, tasks: [], milestones: [], metrics: [], deliverables: [],
  } : null;
  if (client && (!slug.test(client.organization_slug) || !slug.test(client.project_slug))) throw new Error('CLIENT_CATALOG_MAPPING_REQUIRED');
  const handoffAction = registration.handoff_action ?? 'read_validate_sync';
  if (!['read_validate_sync', 'read_validate_publish_single_project'].includes(handoffAction)) throw new Error('INVALID_HANDOFF_ACTION');
  const event = {
    event: 'project_state_uploaded', drive_file_id: file.id, drive_file_name: safeText(file.name),
    project_name: registration.project_name, source_date: file.modifiedTime, content_hash: hash,
    requested_by: 'Diego', action: handoffAction,
  };
  return { internal: result, client, event, key: `drive-state-${sha(sourceReference)}` };
}

export async function syncVerifiedState(file, registration, connections) {
  if (!connections.mcp) throw new Error('SYNAPSE_CONNECTION_REQUIRED: SYNAPSE_MCP_WRITE_TOKEN or SYNAPSE_MCP_TOKEN');
  const content = await connections.drive.content(file.id);
  const current = await connections.drive.metadata(file.id);
  if (current.id !== file.id || current.modifiedTime !== file.modifiedTime || current.trashed || !current.parents?.includes(connections.folderId)) throw new Error('DRIVE_SOURCE_CHANGED');
  if (sha(normalize(await connections.drive.content(file.id))) !== sha(normalize(content))) throw new Error('DRIVE_HASH_MISMATCH');
  const mapped = drive_state_to_synapse(file, content, registration);
  const previous = connections.checkpoint[file.id];
  if (previous?.key === mapped.key && previous.complete) return { unchanged: true };
  const projects = (await connections.mcp('synapse_list_projects', {})).projects;
  const project = projects.find(item => item.id === registration.synapse_project_id);
  if (!project) throw new Error('SYNAPSE_PROJECT_NOT_CONFIRMED');
  const detail = await connections.mcp('synapse_get_project', { projectId: project.id });
  const state = {
    title: mapped.internal.project_name, updatedLabel: file.modifiedTime,
    generalStatus: mapped.internal.summary.slice(0, 600).trim(),
    progress: mapped.internal.progress_percent ?? null,
    sections: { completed: [], inProgress: [], pending: mapped.internal.tasks.map(task => task.title), nextSteps: [] },
    sourceDriveFile: `https://drive.google.com/file/d/${file.id}/view`,
    sourceDriveFolder: `https://drive.google.com/drive/folders/${connections.folderId}`,
    ...(mapped.internal.next_action ? { nextAction: mapped.internal.next_action } : {}),
    // Omission must not resolve a blocker recorded by another source.
    mainBlocker: detail.updates?.find(item => item.kind === 'bloqueo' && !item.resolvedAt && item.externalId?.startsWith(`estado:${project.id}:`))?.text ?? null,
  };
  for (const text of [state.generalStatus, ...state.sections.pending]) safeText(text);
  if (mapped.internal.status && mapped.internal.status !== project.status) await connections.mcp('synapse_update_project', { projectId: project.id, changes: { status: mapped.internal.status } });
  await connections.mcp('synapse_import_project_state', { projectId: project.id, state, sourcePath: state.sourceDriveFile, preserveStatus: true });
  for (const blocker of mapped.internal.blockers) {
    safeText(blocker.text);
    await connections.mcp('synapse_add_project_update', { projectId: project.id, kind: 'bloqueo', text: blocker.text, externalId: `drive:${file.id}:blocker:${sha(blocker.text)}` });
  }
  for (const milestone of mapped.internal.milestones) {
    if (!milestone.id || !milestone.title || !milestone.dueAt || !/(Z|[+-]\d\d:\d\d)$/.test(milestone.dueAt) || !Number.isFinite(Date.parse(milestone.dueAt))) throw new Error('VERIFIED_MILESTONE_DATE_REQUIRED');
    const fields = Object.fromEntries(['title', 'dueAt', 'status', 'ownerName', 'notes'].filter(key => milestone[key] !== undefined).map(key => [key, milestone[key]]));
    await connections.mcp('synapse_create_milestone', { projectId: project.id, ...fields, externalId: `drive:${file.id}:milestone:${sha(milestone.id)}` });
  }
  for (const metric of mapped.internal.metrics) await connections.mcp('synapse_set_project_metric', { projectId: project.id, ...metric });
  const readback = await connections.mcp('synapse_get_project', { projectId: project.id });
  if (readback.state?.sourceDriveFile !== state.sourceDriveFile || readback.state?.updatedLabel !== file.modifiedTime || readback.state?.generalStatus !== state.generalStatus || JSON.stringify(readback.state?.sections?.pending) !== JSON.stringify(state.sections.pending)) throw new Error('SYNAPSE_READBACK_MISMATCH');
  await connections.emit(mapped.event, mapped.key);
  let control = null;
  if (mapped.client) {
    const catalog = await connections.control.catalog();
    const registered = catalog.projects.find(item => item.organization_slug === registration.organization_slug && item.slug === registration.project_slug);
    if (!registered || (registration.control_project_id && registered.id !== registration.control_project_id)) throw new Error('CLIENT_PROJECT_NOT_CONFIRMED');
    control = await connections.control.draft(mapped.client, mapped.key);
    if (control.publication_status !== 'client_draft' || control.project_slug !== registration.project_slug || control.organization_slug !== registration.organization_slug) throw new Error('CLIENT_DRAFT_READBACK_MISMATCH');
    const confirmed = await connections.control.read(control.id, mapped.client);
    if (confirmed.publication_status !== 'client_draft' || confirmed.project_slug !== registration.project_slug || confirmed.organization_slug !== registration.organization_slug) throw new Error('CLIENT_DRAFT_READBACK_MISMATCH');
  }
  const result = { key: mapped.key, complete: true, project_id: project.id, source_hash: mapped.internal.content_hash, modified_time: file.modifiedTime, control_id: control?.id ?? null, control_status: control?.publication_status ?? 'no_client_projection' };
  connections.checkpoint[file.id] = result;
  await connections.save();
  return result;
}
