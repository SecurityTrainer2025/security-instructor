const units = require('./assessment-draft.json');
const titles = [
  ['Foundations of crowd safety', 'أساسيات الحشود وسلامة الجمهور'],
  ['Crowd types and changing movement', 'أنواع الحشود وتغيّر حركتها'],
  ['Communication and de-escalation', 'التواصل وتهدئة المواقف'],
  ['Event team coordination', 'تنسيق فرق الفعالية'],
  ['Event planning and public safety', 'التخطيط للفعاليات وسلامة الجمهور']
];
const localizedLessons = {
  cl1s1: ['What makes a gathering a crowd?', 'ما الذي يجعل التجمع حشدًا؟'],
  cl1s2: ['Establishing a baseline', 'تحديد نمط الحركة المعتاد'],
  cl2s1: ['Why people gather', 'لماذا يتجمع الناس؟'],
  cl2s2: ['How crowd movement changes', 'كيف تتغيّر حركة الحشود؟']
};

const sequence = units.flatMap(({ id, lessons, unitAssessment }, index) => {
  const [unitEn, unitAr] = titles[index];
  const content = lessons.map(lesson => {
    const [titleEn, titleAr] = localizedLessons[lesson.id] || [unitEn, unitAr];
    return {
      id: lesson.id, moduleId: id, titleEn, titleAr, kind: 'lesson',
      bodyEn: lesson.slides.flatMap(slide => slide.pointsEn).join('\n'),
      bodyAr: lesson.slides.flatMap(slide => slide.pointsAr).join('\n'),
      slides: lesson.slides,
      assessmentRequired: true,
      questions: lesson.questions
    };
  });
  return [...content, {
    id: id + 's-check', moduleId: id, kind: 'unit-assessment', assessmentRequired: true,
    titleEn: 'Unit assessment — ' + unitEn,
    titleAr: 'تقييم الوحدة — ' + unitAr,
    bodyEn: 'Answer at least eight out of ten questions correctly to continue.',
    bodyAr: 'أجب إجابة صحيحة عن ثمانية أسئلة على الأقل للمتابعة.',
    questions: unitAssessment
  }];
});

const slug = 'crowd-management-event-security';
const meta = {
  code: 'CRS-CROWD-001',
  en: 'Crowd Management & Event Security',
  ar: 'إدارة الحشود وتأمين الفعاليات',
  mode: 'self-study',
  preview: true,
  masteryScore: 80,
  accessHours: 120,
  activeStudyHours: 24,
  finalQuestions: 30,
  finalPassScore: 70,
  modules: units.map(({ id }, index) => ({
    id, en: titles[index][0], ar: titles[index][1]
  }))
};

module.exports = { slug, meta, sequence, finalAssessment: require('./final-assessment.json') };
