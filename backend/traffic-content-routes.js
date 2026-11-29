const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');

function normalizeContent(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Error('Invalid lesson content');
  const fields = { titleAr: 240, titleEn: 240, bodyAr: 30000, bodyEn: 30000, imageAltAr: 400, imageAltEn: 400 };
  const result = {};
  for (const [key, limit] of Object.entries(fields)) {
    if (typeof input[key] !== 'string' || input[key].length > limit || (!input[key].trim() && /^(title|body)/.test(key))) {
      throw new Error('Invalid or missing lesson field: ' + key);
    }
    result[key] = input[key].trim();
  }
  const image = input.image;
  if (typeof image !== 'string' || image.length > 1500000 || (image && !validImage(image))) {
    throw new Error('Use an HTTPS image link, a course asset, or a supported image up to 1 MB.');
  }
  result.image = image;
  if (!Array.isArray(input.diagram) || input.diagram.length > 20) throw new Error('Use up to 20 diagram steps');
  result.diagram = input.diagram.map(step => {
    if (!step || ['ar', 'en'].some(lang => typeof step[lang] !== 'string' || !step[lang].trim() || step[lang].length > 400)) {
      throw new Error('Each diagram step needs Arabic and English text, up to 400 characters each.');
    }
    return { ar: step.ar.trim(), en: step.en.trim() };
  });
  return result;
}

function validImage(value) {
  if (/^assets\/traffic-(?:practice|lesson-photos)\/[a-z0-9][a-z0-9_-]*\.(?:png|jpe?g|gif|webp)$/i.test(value)) return true;
  if (value.startsWith('https://') && value.length <= 2048 && !/[\s\\<>"']/.test(value)) {
    try { const url = new URL(value); return Boolean(url.hostname && !url.username && !url.password); } catch { return false; }
  }
  const match = /^data:image\/(png|jpeg|gif|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  if (!match || match[2].length % 4 !== 0) return false;
  const data = Buffer.from(match[2], 'base64');
  if (data.length > 1024 * 1024) return false;
  return {
    png: data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    jpeg: data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    gif: /^GIF8[79]a$/.test(data.toString('ascii', 0, 6)),
    webp: data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
  }[match[1].toLowerCase()];
}

const store = () => mongoose.connection.collection('trafficlessoncontent');
const otherStore = () => mongoose.connection.collection('courselessoncontent');

function defaultContent(screen) {
  return {
    titleAr: screen.titleAr, titleEn: screen.titleEn, bodyAr: screen.bodyAr, bodyEn: screen.bodyEn,
    image: screen.imageUrl || screen.siteMap || '', imageAltAr: '', imageAltEn: '', diagram: screen.diagram || []
  };
}

async function publishedContent(id, course) {
  const row = await (course ? otherStore() : store()).findOne({ _id: course ? course + ':' + id : id }, { projection: { published: 1 } });
  return row?.published || null;
}

function registerTrafficContent(app, requireAdmin, lessons, options = {}) {
  const base = options.base || '/api/admin/traffic-content';
  const collection = options.collection || store;
  const byId = new Map(lessons.map(screen => [screen.id, screen]));
  const key = (req, id) => {
    const slug = options.course || (options.catalog && req.params.slug);
    return slug ? slug + ':' + id : id;
  };
  const checkCourse = async req => !options.catalog || options.catalog(req.params.slug);
  const findScreen = async req => byId.get(req.params.id) || (options.catalog &&
    (await collection().findOne({ _id: key(req, req.params.id), courseSlug: req.params.slug }))?.draft && { id: req.params.id });
  const view = (screen, row) => ({
    id: screen.id, revision: row?.revision || 0, publishedAt: row?.publishedAt || null,
    hasDraft: !!row?.draft, content: row?.draft || row?.published || defaultContent(screen)
  });
  app.get(base, requireAdmin, async (req, res) => {
    try {
      if (!await checkCourse(req)) return res.sendStatus(404);
      const list = options.catalog
        ? (await collection().find({ courseSlug: req.params.slug }).sort({ createdAt: 1 }).toArray())
          .map(({ lessonId, draft }) => ({ id: lessonId, titleAr: draft.titleAr, titleEn: draft.titleEn }))
        : lessons.map(({ id, moduleId, titleAr, titleEn }) => ({ id, moduleId, titleAr, titleEn }));
      res.json(list);
    } catch { res.status(500).json({ message: 'Unable to load course lessons' }); }
  });
  if (options.catalog) app.post(base, requireAdmin, async (req, res) => {
    try {
      if (!await checkCourse(req)) return res.sendStatus(404);
      let draft;
      try { draft = normalizeContent(req.body?.content); }
      catch (error) { return res.status(400).json({ message: error.message }); }
      const id = randomUUID();
      const row = { _id: key(req, id), lessonId: id, courseSlug: req.params.slug, revision: 1, draft, createdAt: new Date() };
      await collection().insertOne(row);
      res.status(201).json(view({ id }, row));
    } catch { res.status(500).json({ message: 'Unable to add lesson' }); }
  });
  app.get(base + '/:id', requireAdmin, async (req, res) => {
    try {
      if (!await checkCourse(req)) return res.sendStatus(404);
      const screen = await findScreen(req);
      if (!screen) return res.sendStatus(404);
      res.json(view(screen, await collection().findOne({ _id: key(req, screen.id) })));
    } catch { res.status(500).json({ message: 'Unable to load lesson content' }); }
  });
  app.put(base + '/:id', requireAdmin, async (req, res) => {
    const { revision, action } = req.body || {};
    if (options.catalog && action !== 'draft') return res.status(400).json({ message: 'åĞå ÇáÏæÑÉ ÊÏÚã ÅÚÏÇÏ ãÓæÏÇÊ ÇáÏÑæÓ ÍÊì ÑÈØåÇ ÈÕİÍÉ ÇáÊÚáøã.' });
    if (!Number.isSafeInteger(revision) || revision < 0 || !['draft', 'publish', 'reset'].includes(action)) {
      return res.status(400).json({ message: 'Invalid content action or revision' });
    }
    let content;
    if (action !== 'reset') {
      try { content = normalizeContent(req.body.content); }
      catch (error) { return res.status(400).json({ message: error.message }); }
    }
    const now = new Date();
    const update = { $inc: { revision: 1 }, $set: { updatedAt: now } };
    if (action === 'draft') update.$set.draft = content;
    if (action === 'publish') {
      update.$set.published = content;
      update.$set.publishedAt = now;
      update.$unset = { draft: '' };
    }
    if (action === 'reset') update.$unset = { draft: '', published: '', publishedAt: '' };
    try {
      if (!await checkCourse(req)) return res.sendStatus(404);
      const screen = await findScreen(req);
      if (!screen) return res.sendStatus(404);
      const row = await collection().findOneAndUpdate({ _id: key(req, screen.id), revision }, update,
        { upsert: revision === 0, returnDocument: 'after' });
      if (row) return res.json(view(screen, row));
    } catch (error) {
      if (error.code !== 11000) return res.status(500).json({ message: 'Unable to save lesson content' });
    }
    return res.status(409).json({ message: 'This lesson changed. Reload it before saving. / Ø¹ÙØ¯Ù‘Ù„ Ø§Ù„Ø¯Ø±Ø³. Ø£Ø¹Ø¯ ØªØ­Ù…ÙŠÙ„Ù‡ Ù‚Ø¨Ù„ Ø§Ù„Ø­ÙØ¸.' });
  });
}

module.exports = { normalizeContent, registerTrafficContent, publishedContent, otherStore };
