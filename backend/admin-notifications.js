function registerAdminNotifications(app, requireAdmin, { Enrollment, Trainee, ContactMessage }) {
  const mongoose = require('mongoose');
  const recent = (model, filter, date, fields) =>
    model.find(filter).select(fields).sort({ [date]: -1, _id: -1 }).limit(30).lean();

  app.get('/api/admin/notifications', requireAdmin, async (req, res, next) => {
    try {
      const Comments = mongoose.model('ArticleComment');
      const [registrations, messages, comments, reports] = await Promise.all([
        recent(Enrollment, {}, 'registeredAt', 'registeredAt traineeId enrollmentId registrationAlias'),
        recent(ContactMessage, {}, 'createdAt', 'createdAt name'),
        recent(Comments, { hidden: false }, 'createdAt', 'createdAt name slug'),
        recent(Comments, { hidden: false, reportedAt: { $exists: true } }, 'reportedAt', 'reportedAt slug reports')
      ]);
      const trainees = await Trainee.find({ traineeId: { $in: registrations.map(row => row.traineeId) } })
        .select('traineeId arabicFirstName arabicMiddleName arabicLastName englishFirstName englishLastName').lean();
      const names = new Map(trainees.map(row => [
        row.traineeId,
        [row.arabicFirstName, row.arabicMiddleName, row.arabicLastName].filter(Boolean).join(' ') ||
        [row.englishFirstName, row.englishLastName].filter(Boolean).join(' ')
      ]));
      const entries = [
        ...registrations.map(row => ({
          id: 'registration:' + row._id, type: 'registration', time: row.registeredAt,
          label: names.get(row.traineeId) || row.enrollmentId, target: row.registrationAlias || row.enrollmentId
        })),
        ...messages.map(row => ({
          id: 'message:' + row._id, type: 'message', time: row.createdAt, label: row.name, target: String(row._id)
        })),
        ...comments.map(row => ({
          id: 'comment:' + row._id, type: 'comment', time: row.createdAt, label: row.name, target: String(row._id)
        })),
        ...reports.map(row => ({
          id: 'report:' + row._id + ':' + row.reports, type: 'report', time: row.reportedAt,
          label: row.slug, target: String(row._id)
        }))
      ];
      entries.sort((a, b) => b.time - a.time);
      res.set('Cache-Control', 'no-store').json({ entries });
    } catch (error) {
      next(error);
    }
  });
}

module.exports = registerAdminNotifications;
