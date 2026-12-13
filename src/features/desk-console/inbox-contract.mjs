const sites = new Set(['본관', '별관']);
const purposes = new Set(['consultation', 'class', 'payment', 'other']);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const unavailable = Object.freeze({ kind: 'unavailable' });

function exact(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validCreatedAt(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)
    || !Number.isFinite(Date.parse(value))) return false;
  const date = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value.slice(0, 10));
}

function parseList(data) {
  if (!exact(data, ['items','hasMore','serverNow']) || !validCreatedAt(data.serverNow) || !Array.isArray(data.items)
    || data.items.length > 20 || typeof data.hasMore !== 'boolean') return unavailable;
  const ids = new Set();
  for (const item of data.items) {
    if (!exact(item, ['id','name','purpose','createdAt'])
      || typeof item.id !== 'string' || !uuid.test(item.id) || ids.has(item.id.toLowerCase())
      || typeof item.name !== 'string' || item.name.length < 2 || item.name.length > 40 || !purposes.has(item.purpose)
      || !validCreatedAt(item.createdAt)) return unavailable;
    ids.add(item.id.toLowerCase());
  }
  return { kind: 'ready', items: data.items, hasMore: data.hasMore, serverNow:data.serverNow };
}

export async function loadDeskInbox(rpc, site) {
  if (!sites.has(site)) return unavailable;
  try {
    const result = await rpc('desk_management_inbox_timed_v1', { p_site: site });
    return result?.error ? unavailable : parseList(result?.data);
  } catch {
    return unavailable;
  }
}

export async function acknowledgeDeskVisit(rpc, site, id) {
  if (!sites.has(site) || typeof id !== 'string' || !uuid.test(id)) return unavailable;
  try {
    const result = await rpc('desk_management_inbox_v1', { p_site: site, p_ack: id });
    return !result?.error && exact(result?.data, ['status']) && result.data.status === 'acknowledged'
      ? { kind: 'acknowledged' } : unavailable;
  } catch {
    return unavailable;
  }
}
