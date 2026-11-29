const assert = require('node:assert/strict');
const mongoose = require('../backend/node_modules/mongoose');
const { normalizeContent, registerTrafficContent, publishedContent, otherStore } = require('../backend/traffic-content-routes');
const { screens } = require('../backend/traffic-course-curriculum');

const rows = new Map();
mongoose.connection.collection = name => {
  assert.ok(['trafficlessoncontent', 'courselessoncontent'].includes(name));
  return {
    async findOne({ _id }) { return rows.get(_id); },
    async insertOne(row) { rows.set(row._id, row); },
    find({ courseSlug }) { return { sort() { return { async toArray() {
      return [...rows.values()].filter(row => row.courseSlug === courseSlug);
    } }; } }; },
    async findOneAndUpdate({ _id, revision }, update, options) {
      const existing = rows.get(_id);
      if (existing?.revision !== revision && (existing || !options.upsert)) {
        if (options.upsert) throw Object.assign(new Error('duplicate key'), { code: 11000 });
        return null;
      }
      const row = { ...existing, ...update.$set, revision: revision + 1 };
      for (const key of Object.keys(update.$unset || {})) delete row[key];
      rows.set(_id, row);
      return row;
    }
  };
};

const base = '/api/admin/traffic-content';
const handlers = {};
const requireAdmin = (req, res, next) => req.admin ? next() : res.sendStatus(401);
const app = Object.fromEntries(['get', 'put', 'post'].map(method => [method, (route, guard, handler) => {
  assert.equal(guard, requireAdmin);
  handlers[method + route] = (req, res) => guard(req, res, () => handler(req, res));
}]));
registerTrafficContent(app, requireAdmin, screens);
const courseBase = '/api/admin/course-content/:slug';
registerTrafficContent(app, requireAdmin, [], { base: courseBase, collection: otherStore, catalog: slug => slug === 'a-new-course' });

async function request(method, id, body, admin = true, route = base, slug) {
  const response = {
    code: 200,
    status(code) { this.code = code; return this; },
    sendStatus(code) { this.code = code; return this; },
    json(data) { this.data = data; return this; }
  };
  await handlers[method + route + (id ? '/:id' : '')]({ params: { id, slug }, body, admin }, response);
  return response;
}

async function run() {
  const id = screens[0].id;
  assert.equal((await request('get', '', null, false)).code, 401);
  assert.equal((await request('get', '')).data.length, 40);
  assert.equal((await request('get', 'tm1-unit')).code, 404);
  const initial = (await request('get', id)).data;
  assert.equal(initial.content.titleAr, screens[0].titleAr);
  assert.equal(initial.revision, 0);
  assert.equal(await publishedContent(id), null);
  const content = { ...initial.content, titleAr: 'عنوان تجريبي', image: 'https://example.test/image.png' };
  assert.throws(() => normalizeContent({ ...content, image: 'javascript:alert(1)' }));
  assert.throws(() => normalizeContent({ ...content, image: 'data:image/png;base64,PHN2Zz4=' }));
  assert.throws(() => normalizeContent({ ...content, diagram: [{ ar: 'خطوة' }] }));
  assert.equal((await request('put', id, { action: 'draft', revision: 0, content }, false)).code, 401);
  const draft = await request('put', id, { action: 'draft', revision: 0, content });
  assert.equal(draft.data.hasDraft, true);
  assert.equal(await publishedContent(id), null);
  assert.equal((await request('put', id, { action: 'publish', revision: 0, content })).code, 409);
  const live = await request('put', id, { action: 'publish', revision: 1, content });
  assert.equal(live.data.hasDraft, false);
  assert.equal((await publishedContent(id)).titleAr, content.titleAr);
  await request('put', id, { action: 'draft', revision: 2, content: { ...content, titleAr: 'مسودة أخرى' } });
  assert.equal((await publishedContent(id)).titleAr, content.titleAr);
  const reset = await request('put', id, { action: 'reset', revision: 3 });
  assert.equal(reset.data.content.titleAr, screens[0].titleAr);
  assert.equal(await publishedContent(id), null);
  const future = (method, lesson, body) => request(method, lesson, body, true, courseBase, 'a-new-course');
  assert.deepEqual((await future('get')).data, []);
  assert.equal((await request('get', '', null, true, courseBase, 'missing')).code, 404);
  const newLesson = await future('post', '', { content });
  assert.equal(newLesson.code, 201);
  const lesson = newLesson.data.id;
  assert.equal((await future('get')).data[0].id, lesson);
  assert.equal((await future('get', lesson)).data.content.titleAr, content.titleAr);
  assert.equal((await future('put', lesson, { action: 'publish', revision: 1, content })).code, 400);
  assert.equal((await future('put', lesson, { action: 'draft', revision: 1, content })).data.revision, 2);
  assert.equal(await publishedContent(lesson, 'a-new-course'), null);
  console.log('Traffic lesson editor: authorization, validation, drafts, publication, stale edits and reset passed.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
