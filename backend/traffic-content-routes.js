const mongoose = require('mongoose');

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

function defaultContent(screen) {
  return {
    titleAr: screen.titleAr, titleEn: screen.titleEn, bodyAr: screen.bodyAr, bodyEn: screen.bodyEn,
    image: screen.imageUrl || screen.siteMap || '', imageAltAr: '', imageAltEn: '', diagram: screen.diagram || []
  };
}

async function publishedContent(id) {
  const row = await store().findOne({ _id: id }, { projection: { published: 1 } });
  return row?.published || null;
}

function registerTrafficContent(app, requireAdmin, lessons) {
  const byId = new Map(lessons.map(screen => [screen.id, screen]));
  const base = '/api/admin/traffic-content';
  const view = (screen, row) => ({
    id: screen.id, revision: row?.revision || 0, publishedAt: row?.publishedAt || null,
    hasDraft: !!row?.draft, content: row?.draft || row?.published || defaultContent(screen)
  });
  app.get(base, requireAdmin, (req, res) => {
    res.json(lessons.map(({ id, moduleId, titleAr, titleEn }) => ({ id, moduleId, titleAr, titleEn })));
  });
  app.get(base + '/:id', requireAdmin, async (req, res) => {
    const screen = byId.get(req.params.id);
    if (!screen) return res.sendStatus(404);
    try { res.json(view(screen, await store().findOne({ _id: screen.id }))); }
    catch { res.status(500).json({ message: 'Unable to load lesson content' }); }
  });
  app.put(base + '/:id', requireAdmin, async (req, res) => {
    const screen = byId.get(req.params.id);
    if (!screen) return res.sendStatus(404);
    const { revision, action } = req.body || {};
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
      const row = await store().findOneAndUpdate({ _id: screen.id, revision }, update,
        { upsert: revision === 0, returnDocument: 'after' });
      if (row) return res.json(view(screen, row));
    } catch (error) {
      if (error.code !== 11000) return res.status(500).json({ message: 'Unable to save lesson content' });
    }
    return res.status(409).json({ message: 'This lesson changed. Reload it before saving. / عُدّل الدرس. أعد تحميله قبل الحفظ.' });
  });
}

module.exports = { normalizeContent, registerTrafficContent, publishedContent };
