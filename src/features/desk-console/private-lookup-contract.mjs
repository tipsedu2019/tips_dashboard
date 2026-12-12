const unavailable = Object.freeze({ outcome: 'unavailable' });
const invalid = Object.freeze({ outcome: 'invalid' });
const denied = Object.freeze({ outcome: 'denied' });
const statuses = new Set(['confirmed', 'makeup', 'cancelled', 'check']);
const sites = new Set(['본관', '별관']);

function exact(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function bounded(value, length) { return typeof value === 'string' && value.length > 0 && value.length <= length; }
function nullableText(value, length) { return value === null || bounded(value, length); }
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function isSchedule(row) {
  if (!exact(row, ['className','status','date','startTime','site','room']) || !bounded(row.className, 160)
    || !statuses.has(row.status) || (row.date !== null && !validDate(row.date))) return false;
  if (row.status === 'cancelled' || row.status === 'check') {
    return (row.status !== 'cancelled' || validDate(row.date)) && row.startTime === null && row.site === null && row.room === null;
  }
  return validDate(row.date) && typeof row.startTime === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(row.startTime)
    && sites.has(row.site) && bounded(row.room, 80);
}
function project(output) {
  if (exact(output, ['outcome']) && output.outcome === 'confirm') return { outcome: 'confirm' };
  if (!exact(output, ['outcome','student','classes']) || output.outcome !== 'matched') return unavailable;
  const {student,classes} = output;
  if (!exact(student, ['name','school','grade','gradeMismatch']) || !bounded(student.name, 80)
    || !nullableText(student.school, 120) || !nullableText(student.grade, 16) || typeof student.gradeMismatch !== 'boolean'
    || !Array.isArray(classes) || classes.length < 1 || classes.length > 10 || !classes.every(isSchedule)) return unavailable;
  return { outcome: 'matched',student,classes };
}
export async function requestPrivateDeskLookup(network, staffToken, values, signal) {
  if (typeof staffToken !== 'string' || !staffToken || staffToken.startsWith('tips_desk_') || signal?.aborted) return unavailable;
  const clean = (value) => typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const name = clean(values.name), school = clean(values.school), grade = clean(values.grade);
  if (name.length < 2 || name.length > 80 || !/^[\p{L}][\p{L}\p{M} .'-]*$/u.test(name)
    || school.length > 120 || grade.length > 16) return invalid;
  try {
    const response = await network('/api/internal/desk/student-classroom-lookup', {
      method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${staffToken}` },
      body: JSON.stringify({ name, ...(school ? { school } : {}), ...(grade ? { grade } : {}) }),
    });
    if (!response.ok) {
      if (response.status === 400) return invalid;
      if (response.status === 401 || response.status === 403) return denied;
      return unavailable;
    }
    return project(await response.json());
  } catch {
    return unavailable;
  }
}
