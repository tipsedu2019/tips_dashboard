import assert from 'node:assert/strict';
import test from 'node:test';
import { createContentAdminHandlers, createPublicContentHandler } from '../src/features/public-content/server/content-routes.ts';
import { publicAsset, publishedEntries } from '../src/features/public-content/server/content-store.ts';
const env = { PUBLIC_CONTENT_MANAGEMENT_ENABLED: 'true', NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture-anon', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service' };
const path = (n, ext = 'webp') => `teachers/a0000000-0000-4000-8000-${String(n).padStart(12, '0')}.${ext}`;
const entries = Array.from({ length: 20 }, (_, n) => ({ id: String(n), kind: 'teacher', data: { portraitUrl: `storage:${path(n)}`, videoUrl: `storage:${path(n, 'mp4')}` }, sort_order: n, is_published: false, version: 1 }));
function fixture(t, { published = true, failBatch = false } = {}) {
  const previous = globalThis.fetch, calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'a0000000-0000-4000-8000-000000000001' });
    if (url.pathname === '/rest/v1/rpc/current_dashboard_role') return Response.json('admin');
    if (url.pathname === '/rest/v1/public_site_entries') return Response.json(url.searchParams.has('is_published') ? published ? [{ id: 'published' }] : [] : entries, { headers: { 'Content-Range': '0-19/20' } });
    if (url.pathname === '/storage/v1/object/sign/public-site-media') {
      if (failBatch) return Response.json({ message: 'storage unavailable' }, { status: 503 });
      const { paths, expiresIn } = JSON.parse(init.body); assert.equal(expiresIn, 600);
      return Response.json(paths.map((path, i) => ({ path, signedURL: i === 1 ? null : `/object/sign/${path}?token=fixture`, error: i === 1 ? 'not found' : null })));
    }
    if (url.pathname.startsWith('/storage/v1/object/sign/public-site-media/')) return Response.json({ signedURL: '/object/sign/fixture?token=fixture' });
    throw Error(`unexpected ${url.pathname}`);
  };
  t.after(() => { globalThis.fetch = previous; });
  return calls;
}
test('20 teacher media previews use one deduplicated signing batch with per-file failures', async t => {
  const calls = fixture(t);
  entries[19].data.portraitUrl = entries[0].data.portraitUrl;
  entries[19].data.videoUrl = '/assets/landing/v14/teachers/02/frame-000.webp';
  const response = await createContentAdminHandlers({ env }).entries(new Request('https://fixture.invalid/api/admin/public-content?kind=teacher&pageSize=20', { headers: { authorization: 'Bearer fixture' } }));
  assert.equal(response.status, 200);
  const result = await response.json();
  const signs = calls.filter(c => c.url.pathname.includes('/object/sign/'));
  assert.equal(signs.length, 1);
  assert.equal(signs[0].body.paths.length, 38);
  assert.equal(result.entries[0].previewUrls.videoUrl, '');
  assert.ok(result.entries[0].previewUrls.portraitUrl.startsWith('https://fixture.invalid/storage/v1/'));
  assert.equal(result.entries[19].previewUrls.portraitUrl, result.entries[0].previewUrls.portraitUrl);
  assert.ok(result.entries[19].previewUrls.videoUrl.startsWith('https://tipsedu.co.kr/assets/'));
});
test('batch failure preserves list and local assets without retry fanout', async t => {
  const calls = fixture(t, { failBatch: true });
  const response = await createContentAdminHandlers({ env }).entries(new Request('https://fixture.invalid/api/admin/public-content?kind=teacher', { headers: { authorization: 'Bearer fixture' } }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.entries[0].previewUrls.portraitUrl, '');
  assert.equal(calls.filter(c => c.url.pathname.includes('/object/sign/')).length, 1);
});
test('public media checks one exact published reference without downloading teacher content', async t => {
  const calls = fixture(t);
  await publicAsset(env, path(1));
  const query = calls.find(c => c.url.pathname === '/rest/v1/public_site_entries').url.searchParams;
  assert.equal(query.get('select'), 'id');
  assert.equal(query.get('limit'), '1');
  assert.equal(query.get('kind'), 'eq.teacher');
  assert.equal(query.get('is_published'), 'eq.true');
  assert.equal(query.get('or'), `(data->>portraitUrl.eq.storage:${path(1)},data->>videoUrl.eq.storage:${path(1)})`);
});
test('unpublished media and invalid paths never reach service-role signing', async t => {
  const calls = fixture(t, { published: false });
  await assert.rejects(publicAsset(env, path(2)), /not_found/);
  await assert.rejects(publicAsset(env, 'teachers/x,kind.eq.review'), /not_found/);
  assert.equal(calls.filter(c => c.url.pathname.includes('/object/sign/')).length, 0);
  assert.equal(calls.length, 1);
});

test('publishedEntries fetches multi-page results concurrently after page 0 count and preserves sort order', async t => {
  const previous = globalThis.fetch;
  let inFlight = 0;
  let maxInFlight = 0;
  const ranges = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    const start = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 1000);
    const end = start + limit - 1;
    ranges.push(`${start}-${end}`);
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, 15));
    inFlight -= 1;
    const total = 2500;
    const count = Math.max(0, Math.min(end + 1, total) - start);
    const rows = Array.from({ length: count }, (_, idx) => ({
      id: `r-${start + idx}`,
      kind: 'result',
      data: { name: '홍길동', subject: '영어', year: '2026', exam: '1학기 중간', school: '제주중', grade: '중1', score: '100', rating: '', rank: '', detail: '' },
      sort_order: start + idx,
      is_published: true,
    }));
    return Response.json(rows, { headers: { 'Content-Range': `${start}-${start + count - 1}/${total}` } });
  };
  t.after(() => { globalThis.fetch = previous; });

  const rows = await publishedEntries(env, 'result');
  assert.equal(rows.length, 2500);
  assert.equal(rows[0].id, 'r-0');
  assert.equal(rows[1000].id, 'r-1000');
  assert.equal(rows[2499].id, 'r-2499');
  assert.equal(ranges[0], '0-999');
  assert.deepEqual(ranges.slice(1).sort(), ['1000-1999', '2000-2999']);
  assert.ok(maxInFlight >= 2, `expected concurrent page fetches, got maxInFlight=${maxInFlight}`);
});

test('public content GET emits ETag + canonical CDN cache headers, honors If-None-Match 304, and bypasses on refresh=1', async () => {
  const publicEnv = { ...env, PUBLIC_CONTENT_PUBLIC_READ_ENABLED: 'true' };
  const sample = [{
    id: 'rev-1',
    kind: 'review',
    data: { role: '학생', name: '김철수', content: '좋아요' },
    sortOrder: 1,
    isPublished: true,
    version: 1,
    createdAt: '2026-12-08T00:00:00Z',
    updatedAt: '2026-12-08T00:00:00Z',
  }];
  const handler = createPublicContentHandler({ env: publicEnv, read: async () => sample });

  const first = await handler(new Request('https://fixture.invalid/api/public-content?kind=reviews'));
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('Cache-Control'), 'public, max-age=0, s-maxage=60, stale-while-revalidate=120');
  const etag = first.headers.get('ETag');
  assert.match(etag || '', /^W\/"[a-f0-9]{16}"$/);
  const body = await first.json();
  assert.equal(body.ok, true);
  assert.equal(body.records.length, 1);

  const notModified = await handler(new Request('https://fixture.invalid/api/public-content?kind=reviews', {
    headers: { 'If-None-Match': etag },
  }));
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get('ETag'), etag);
  assert.equal(await notModified.text(), '');

  const refreshed = await handler(new Request('https://fixture.invalid/api/public-content?kind=reviews&refresh=1', {
    headers: { 'If-None-Match': etag },
  }));
  assert.equal(refreshed.status, 200);
  assert.equal(refreshed.headers.get('Cache-Control'), 'no-store');
});
