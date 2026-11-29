const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');

const counters = mongoose.model('ArticleViewCounter', new mongoose.Schema({
  _id: String,
  views: { type: Number, default: 0 }
}));
const commentSchema = new mongoose.Schema({
  slug: { type: String, required: true },
  name: { type: String, required: true, maxlength: 80 },
  body: { type: String, required: true, maxlength: 1200 },
  hidden: { type: Boolean, default: false },
  reports: { type: Number, default: 0 },
  reportedAt: Date,
  editedByAdminAt: Date
}, { timestamps: true });
commentSchema.index({ slug: 1, hidden: 1, _id: -1 });
commentSchema.index({ hidden: 1, reportedAt: -1, _id: -1 });
const Comments = mongoose.model('ArticleComment', commentSchema);

function publicComment(row) {
  return { id: String(row._id), name: row.name, body: row.body, createdAt: row.createdAt, editedByAdminAt: row.editedByAdminAt };
}

function registerArticleEngagement(app, Article, requireAdmin) {
  const limit = rateLimit({ windowMs: 60000, max: 5, standardHeaders: true, legacyHeaders: false });
  const route = '/api/articles/:slug/engagement';

  async function articleExists(slug) {
    if (!/^[a-z0-9-]{1,180}$/.test(slug)) return false;
    return slug === 'lets-exchange-knowledge' || Boolean(await Article.exists({ slug, status: 'approved' }));
  }

  function publicRoute(handler) {
    return async (req, res, next) => {
      try {
        if (!await articleExists(req.params.slug)) return res.sendStatus(404);
        res.set('Cache-Control', 'no-store');
        await handler(req, res);
      } catch (error) {
        next(error);
      }
    };
  }

  app.post(route + '/view', publicRoute(async (req, res) => {
    const query = { _id: req.params.slug };
    const update = { $inc: { views: 1 } };
    let row;
    try {
      row = await counters.findOneAndUpdate(query, update, { new: true, upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      row = await counters.findOneAndUpdate(query, update, { new: true });
    }
    res.json({ views: row.views });
  }));

  app.get(route + '/comments', publicRoute(async (req, res) => {
    const query = { slug: req.params.slug, hidden: false };
    if (req.query.before) {
      if (!mongoose.isObjectIdOrHexString(req.query.before)) return res.sendStatus(400);
      query._id = { $lt: req.query.before };
    }
    const rows = await Comments.find(query).sort({ _id: -1 }).limit(31).lean();
    const page = rows.slice(0, 30);
    res.json({ comments: page.map(publicComment), next: rows.length > 30 ? String(page[29]._id) : null });
  }));

  app.post(route + '/comments', limit, publicRoute(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!name || name.length > 80 || !body || body.length > 1200) return res.sendStatus(400);
    const row = await Comments.create({ slug: req.params.slug, name, body });
    res.status(201).json(publicComment(row));
  }));

  app.post(route + '/comments/:id/report', limit, publicRoute(async (req, res) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(404);
    const result = await Comments.updateOne({
      _id: req.params.id, slug: req.params.slug, hidden: false
    }, { $inc: { reports: 1 }, $currentDate: { reportedAt: true } });
    res.sendStatus(result.matchedCount ? 204 : 404);
  }));

  app.get('/api/admin/article-comments', requireAdmin, async (req, res, next) => {
    try {
      const filter = req.query.reported === '1' ? { reports: { $gt: 0 }, hidden: false } : {};
      if (req.query.id) {
        if (!mongoose.isObjectIdOrHexString(req.query.id)) return res.sendStatus(400);
        filter._id = req.query.id;
      }
      if (req.query.before) {
        if (!mongoose.isObjectIdOrHexString(req.query.before)) return res.sendStatus(400);
        filter._id = { $lt: req.query.before };
      }
      const rows = await Comments.find(filter).sort({ _id: -1 }).limit(51).lean();
      res.json({
        comments: rows.slice(0, 50).map(row => ({
          ...publicComment(row), slug: row.slug, hidden: row.hidden, reports: row.reports
        })),
        next: rows.length > 50 ? String(rows[49]._id) : null
      });
    } catch (error) {
      next(error);
    }
  });

  app.patch('/api/admin/article-comments/:id', requireAdmin, async (req, res, next) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(400);
      const fields = {};
      if (typeof req.body?.hidden === 'boolean') fields.hidden = req.body.hidden;
      if (Object.hasOwn(req.body || {}, 'body')) {
        const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
        if (!body || body.length > 1200) return res.sendStatus(400);
        fields.body = body;
        fields.editedByAdminAt = new Date();
      }
      if (!Object.keys(fields).length) return res.sendStatus(400);
      const result = await Comments.updateOne({ _id: req.params.id }, { $set: fields });
      res.sendStatus(result.matchedCount ? 204 : 404);
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/admin/article-comments/:id', requireAdmin, async (req, res, next) => {
    try {
      if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(400);
      const result = await Comments.deleteOne({ _id: req.params.id });
      res.sendStatus(result.deletedCount ? 204 : 404);
    } catch (error) {
      next(error);
    }
  });
}

module.exports = registerArticleEngagement;
