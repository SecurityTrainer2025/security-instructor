'use strict';

const slug = 'crowd-management-event-security';
const stagingHost = 'si-staging-ui.onrender.com';
const production = location.hostname === 'securitytrainer2025.github.io' && location.pathname.startsWith('/security-instructor/frontend/');
const api = (production ? 'https://security-instructor.onrender.com' : 'https://si-avs-staging-test.onrender.com') + '/api/self-study';
const assetRoot = 'assets/crowd-course/';
const storageKey = 'siCrowdStagingSession';
const byId = id => document.getElementById(id);
let token = '';
let screens = [];
let media;
let learner;
let finalTimer;
let finalSubmission = false;

function node(tag, value, parent) {
  const item = document.createElement(tag);
  if (value) item.textContent = value;
  parent?.append(item);
  return item;
}

function status(value, error = false) {
  byId('notice').textContent = value;
  byId('notice').classList.toggle('error', error);
}

async function request(path, data) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(api + path, {
    cache: 'no-store', headers,
    ...(data === undefined ? {} : { method: 'POST', body: JSON.stringify(data) })
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.message || 'تعذّر إكمال العملية / Request failed');
  return result;
}

function run(task) {
  return async event => {
    event?.preventDefault();
    const button = event?.submitter || event?.currentTarget;
    if (button?.tagName === 'BUTTON') button.disabled = true;
    try { await task(event); } catch (error) { status(error.message, true); }
    finally { if (button?.tagName === 'BUTTON' && button.isConnected) button.disabled = false; }
  };
}

function addButton(where, label, task) {
  const button = node('button', label, where);
  button.type = 'button';
  button.addEventListener('click', run(task));
  return button;
}

function image(where, file, alt) {
  if (!file) return;
  const picture = node('img', '', where);
  picture.src = assetRoot + file;
  picture.alt = alt;
  picture.loading = 'lazy';
}

function addVideo(where, clip) {
  if (!clip) return;
  const video = node('video', '', where);
  video.controls = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = assetRoot + clip.video;
  for (const [lang, file] of Object.entries(clip.captions)) {
    const track = node('track', '', video);
    track.kind = 'captions';
    track.srclang = lang;
    track.label = lang === 'ar' ? 'العربية' : 'English';
    track.src = assetRoot + file;
    track.default = lang === 'ar';
  }
}

function quiz(where, questions, submit, numbered = false) {
  const form = node('form', '', where);
  questions.forEach(({ q, options }, i) => {
    const group = node('fieldset', '', form);
    const legend = node('legend', numbered ? 'السؤال ' + (i + 1) + ' من ' + questions.length + ' — ' + q : q, group);
    legend.dir = 'auto';
    options.forEach((option, j) => {
      const label = node('label', '', group);
      const radio = node('input', '', label);
      radio.type = 'radio';
      radio.name = 'q' + i;
      radio.value = j;
      radio.required = true;
      node('span', ' ' + option, label).dir = 'auto';
    });
  });
  const button = node('button', 'إرسال الإجابات / Submit answers', form);
  button.type = 'submit';
  const feedback = node('p', '', form);
  feedback.className = 'submit-result';
  feedback.setAttribute('role', 'status');
  form.addEventListener('submit', run(async () => {
    const data = new FormData(form);
    form.querySelectorAll('.assessment-corrections, .assessment-continue').forEach(item => item.remove());
    feedback.textContent = 'جارٍ حفظ الإجابات / Saving answers…';
    try {
      await submit(questions.map((_, i) => Number(data.get('q' + i))), feedback);
    } catch (error) {
      feedback.textContent = error.message;
      throw error;
    }
  }));
  return form;
}

const activities = {
  "cl1s1": [
    "توقفت مجموعة صغيرة عند مدخل الفعالية وبدأ ناس غيرها يقفوا معاهم. إيه اللي هتلاحظه؟",
    "A small group stops at the entrance and others join them. What would you observe?",
    [
      "حدّد مكان التجمّع.",
      "لاحظ عدد الناس والمساحة المتاحة.",
      "سجّل هل الحركة مستمرة ولا بدأت تبطّأ."
    ],
    [
      "Identify where people are gathering.",
      "Note how many people are there and how much space they have.",
      "Record whether movement continues or is slowing."
    ]
  ],
  "cl1s2": [
    "الطابور النهارده أطول من المعتاد. تسجّل إيه عشان تقارنه ببكرة؟",
    "Today’s queue is longer than usual. What would you record to compare it with tomorrow?",
    [
      "اكتب الوقت والمكان.",
      "صف امتداد الطابور واتجاه الحركة.",
      "قارن في وقت وظروف متشابهة."
    ],
    [
      "Record the time and location.",
      "Describe the queue’s extent and direction.",
      "Compare observations from similar times and conditions."
    ]
  ],
  "cl2s1": [
    "العرض خلص وبعض الزوّار اتجهوا لنقطة الخدمة. إزاي توصف التجمّع دلوقتي؟",
    "The show ends and some visitors head to a service point. How would you describe the gathering now?",
    [
      "حدّد سبب التجمّع الجديد.",
      "صف اتجاه الناس.",
      "سجّل مكان الانتظار."
    ],
    [
      "Identify the new purpose of the gathering.",
      "Describe where people are going.",
      "Note where they are waiting."
    ]
  ],
  "cl2s2": [
    "الطابور وقف عند المدخل، والناس اللي وراه مش عارفة تتقدّم. هتعمل إيه؟",
    "The queue stops at the entrance and people behind it cannot move forward. What would you do?",
    [
      "حدّد المكان والوقت.",
      "صف اللي حصل وتأثيره على الحركة.",
      "بلّغ المسؤول بالطريقة المتفق عليها."
    ],
    [
      "Identify the location and time.",
      "Describe what happened and how it affected movement.",
      "Notify the lead through the agreed channel."
    ]
  ],
  "cl3s1": [
    "زائر سمع توجيهين مختلفين وسألك يمشي منين. هترد عليه إزاي؟",
    "A visitor heard conflicting directions and asks where to go. How would you respond?",
    [
      "اسمع سؤاله بهدوء.",
      "تأكّد من الطريق المعتمد.",
      "ادّيه توجيهًا قصيرًا وواضحًا."
    ],
    [
      "Listen calmly to the question.",
      "Confirm the approved route.",
      "Give a short, clear direction."
    ]
  ],
  "cl4s1": [
    "وردية جديدة هتستلم وفيه ملاحظة عن طابور محتاج متابعة. هتسلّمها إزاي؟",
    "A new shift is starting and a queue still needs attention. How would you hand it over?",
    [
      "اذكر المكان وآخر ملاحظة.",
      "وضّح المطلوب متابعته.",
      "حدّد مين هيستلم واطلب تأكيد الاستلام."
    ],
    [
      "Give the location and latest observation.",
      "Explain what still needs follow-up.",
      "Identify who takes over and confirm receipt."
    ]
  ],
  "cl5s1": [
    "زائر بيستخدم كرسي متحرك، واللافتة بتدل على طريق فيه سلالم. هتعمل إيه؟",
    "A wheelchair user sees a sign directing them to stairs. What would you do?",
    [
      "تأكّد من الطريق الميسّر المتاح.",
      "دلّ الزائر عليه بكلمات واضحة.",
      "بلّغ المسؤول عن اللافتة عشان تتراجع."
    ],
    [
      "Confirm the available accessible route.",
      "Give the visitor clear directions.",
      "Report the sign so it can be reviewed."
    ]
  ]
};

function addActivity(where, id) {
  const activity = activities[id];
  if (!activity) return;
  const [promptAr, promptEn, stepsAr, stepsEn] = activity;
  const section = node('section', '', where);
  node('h3', 'جرّب بنفسك / Try it yourself', section);
  node('p', promptAr, section);
  node('p', promptEn, section).dir = 'ltr';
  const form = node('form', '', section);
  const label = node('label', 'اكتب ردّك / Write your response', form);
  const response = node('textarea', '', label);
  response.dir = 'auto';
  response.rows = 3;
  response.maxLength = 1000;
  response.required = true;
  const button = node('button', 'اعرض الإجابة النموذجية / Show model answer', form);
  button.type = 'submit';
  const model = node('div', '', section);
  model.hidden = true;
  model.setAttribute('aria-live', 'polite');
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!response.value.trim()) { response.focus(); return; }
    if (!model.hidden) return;
    node('p', 'شكرًا على مشاركتك. قارن ردّك بالخطوات التالية. / Compare your response with these steps.', model);
    for (const [lang, points] of [['ar', stepsAr], ['en', stepsEn]]) {
      const list = node('ol', '', model);
      list.lang = lang;
      list.dir = lang === 'ar' ? 'rtl' : 'ltr';
      points.forEach(point => node('li', point, list));
    }
    model.hidden = false;
  });
}

async function openScreen(id) {
  clearInterval(finalTimer);
  const lesson = await request('/screens/' + encodeURIComponent(id));
  const parent = byId('screen');
  parent.replaceChildren();
  node('h3', lesson.titleAr, parent);
  node('p', lesson.titleEn, parent).dir = 'ltr';
  lesson.slides.forEach((slide, i) => {
    const frame = node('section', '', parent);
    image(frame, media.lessons[id]?.[i], lesson.titleAr + ' / ' + lesson.titleEn);
    const grid = node('div', '', frame);
    grid.className = 'columns';
    for (const [lang, points] of [['ar', slide.pointsAr], ['en', slide.pointsEn]]) {
      const list = node('ul', '', grid);
      list.lang = lang;
      list.dir = lang === 'ar' ? 'rtl' : 'ltr';
      points.forEach(point => node('li', point, list));
    }
  });
  if (!lesson.slides.length) {
    node('p', lesson.bodyAr, parent);
    node('p', lesson.bodyEn, parent).dir = 'ltr';
  }
  const scenario = {
    cl2s2: 'queue-observation', cl3s1: 'visitor-guidance', cl5s1: 'accessible-event'
  }[id];
  addVideo(parent, media.scenarios[scenario]);
  addActivity(parent, id);
  quiz(parent, lesson.questions, async (answers, feedback) => {
    const result = await request('/screens/' + encodeURIComponent(id) + '/assessment', { answers });
    const message = result.passed
      ? 'نجحت بنسبة ' + result.score + '٪ / Passed'
      : 'نتيجتك ' + result.score + '٪. تحتاج إلى ٨٠٪ للمتابعة. / Try again.';
    status(message);
    feedback.textContent = message;
    await refreshProgress(false);
    if (result.missed?.length) {
      const list = node('ul', '', feedback.parentElement);
      list.className = 'assessment-corrections';
      for (const item of result.missed) {
        node('li', item.number + '. ' + item.question + ' — الإجابة الصحيحة / Correct answer: ' + item.correctAnswer, list);
      }
      if (result.passed) {
        const next = screens[screens.findIndex(screen => screen.id === id) + 1];
        const continueButton = addButton(feedback.parentElement, 'متابعة / Continue', () => next ? openScreen(next.id) : openFinal());
        continueButton.className = 'assessment-continue';
      }
      return;
    }
    if (!result.passed) return;
    const next = screens[screens.findIndex(screen => screen.id === id) + 1];
    if (next) {
      await openScreen(next.id);
      parent.scrollIntoView({ block: 'start' });
    } else if (learner.learningMastered && !learner.finalPassed) {
      await openFinal();
      parent.scrollIntoView({ block: 'start' });
    }
  });
}

async function openFinal() {
  clearInterval(finalTimer);
  const data = await request('/final-assessment');
  const exam = await request('/crowd-exam-window', {});
  if (data.attempts !== exam.attempt) throw new Error('حدّث الصفحة وأعد فتح الاختبار / Reload and reopen the exam');
  const clockDeadline = performance.now() + new Date(exam.deadline).getTime() - exam.serverNow;
  const parent = byId('screen');
  parent.replaceChildren();
  node('h3', 'الاختبار النهائي / Final assessment', parent);
  const countdown = node('p', '', parent);
  countdown.setAttribute('role', 'timer');
  let pending = Promise.resolve();
  let answers = [...exam.answers];

  async function submitFinal(values) {
    if (finalSubmission) return;
    finalSubmission = true;
    try {
      await pending.catch(() => {});
      const result = await request('/final-assessment', { answers: values, attempt: exam.attempt });
      clearInterval(finalTimer);
      status('نتيجة الاختبار النهائي / Final score: ' + result.score + '%');
      parent.replaceChildren();
      await refreshProgress(false);
      byId('finalResult').scrollIntoView({ block: 'center' });
    } finally {
      finalSubmission = false;
    }
  }

  const form = quiz(parent, data.questions, submitFinal, true);
  for (const [i, value] of answers.entries()) {
    if (value >= 0) form.querySelector('input[name="q' + i + '"][value="' + value + '"]').checked = true;
  }
  form.addEventListener('change', () => {
    const values = new FormData(form);
    answers = data.questions.map((_, i) => values.has('q' + i) ? Number(values.get('q' + i)) : -1);
    const draft = [...answers];
    pending = pending.catch(() => {}).then(() => request('/crowd-exam-window', { attempt: exam.attempt, answers: draft }));
    pending.catch(error => status(error.message, true));
  });

  function tick() {
    const seconds = Math.max(0, Math.ceil((clockDeadline - performance.now()) / 1000));
    countdown.textContent = 'الوقت المتبقي / Time remaining: ' +
      String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    if (!seconds) {
      clearInterval(finalTimer);
      for (const control of form.elements) control.disabled = true;
      submitFinal(answers).catch(error => {
        status(error.message, true);
        addButton(parent, 'إعادة محاولة التسليم / Retry submission', () => submitFinal(answers));
      });
    }
  }
  finalTimer = setInterval(tick, 250);
  tick();
}

async function refreshProgress(clear) {
  learner = await request('/me');
  if (learner.course?.code !== 'CRS-CROWD-001') throw new Error('رابط الدخول لدورة مختلفة / Link is for another course');
  byId('registration').hidden = true;
  byId('learning').hidden = false;
  const progress = byId('progress');
  progress.max = learner.assessedScreens;
  progress.value = learner.completedAssessedScreens;
  byId('progressText').textContent = progress.value + ' / ' + progress.max;
  const result = byId('finalResult');
  result.replaceChildren();
  result.hidden = !learner.finalAttempts;
  if (!result.hidden) {
    node('h3', 'نتيجة الاختبار النهائي / Final assessment result', result);
    const score = learner.progress?.finalScores?.at(-1)?.score ?? learner.finalBestScore ?? 0;
    node('p', 'آخر نتيجة / Latest score: ' + score + '%', result);
    node('p', learner.finalPassed ? 'نجحت في الاختبار / Passed' : 'لم تصل لدرجة النجاح / Not passed', result);
    if (learner.finalPassed && !learner.certificateEnabled && !learner.certificateId) {
      node('p', 'إصدار الشهادة غير مفعّل حاليًا على نسخة الاختبار. / Certificate issuance is currently disabled on staging.', result);
    }
  }
  const navigation = byId('navigation');
  navigation.replaceChildren();
  if (clear) byId('screen').replaceChildren();
  const scores = learner.progress?.screenScores || {};
  screens.forEach((screen, index) => {
    const button = addButton(navigation, screen.titleAr + ' / ' + screen.titleEn, () => openScreen(screen.id));
    button.disabled = index > 0 && Number(scores[screens[index - 1].id]?.score || 0) < 80;
  });
  if (learner.learningMastered && !learner.finalPassed) {
    addButton(navigation, 'الاختبار النهائي / Final assessment', openFinal);
  }
  if (learner.certificateId) {
    const line = node('p', 'رقم الشهادة / Certificate ID: ' + learner.certificateId + ' · ', result);
    const link = node('a', 'عرض الشهادة / View certificate', line);
    link.href = (production ? 'certificate.html?id=' : 'certificate.html?crowd=1&id=') + encodeURIComponent(learner.certificateId);
  }
  else if (learner.finalPassed && learner.certificateEnabled) {
    addButton(result, 'إصدار الشهادة / Issue certificate', async () => {
      await request('/certificate', {});
      await refreshProgress(false);
    });
  }
}

async function start() {
  if (!production && location.hostname !== stagingHost) {
    status('هذه الصفحة مخصّصة لبيئة الاختبار. / This page is for staging.', true);
    return;
  }
  const supplied = new URLSearchParams(location.hash.slice(1)).get('token');
  if (supplied) history.replaceState(null, '', location.pathname + location.search);
  const [outline, assets] = await Promise.all([
    request('/courses/' + slug + '/screens'),
    fetch(assetRoot + 'media.json').then(res => {
      if (!res.ok) throw new Error('تعذّر تحميل الوسائط / Unable to load media');
      return res.json();
    })
  ]);
  screens = outline.screens;
  media = assets;
  byId('intro').hidden = false;
  byId('registration').hidden = false;
  status(production ? '' : 'بيئة الاختبار / Staging');
  if (supplied) {
    const result = await request('/session/exchange', { token: supplied, courseSlug: slug });
    if (result.courseSlug !== slug) throw new Error('رابط الدخول لدورة مختلفة / Link is for another course');
    sessionStorage.setItem(storageKey, result.sessionToken);
  }
  token = sessionStorage.getItem(storageKey) || '';
  if (token) await refreshProgress(true);
}

byId('register').addEventListener('submit', run(async event => {
  const fields = Object.fromEntries(new FormData(event.currentTarget));
  const result = await request('/register', { ...fields, consent: fields.consent === 'on', courseSlug: slug });
  status(result.message + ' — ' + result.enrollmentId);
}));
byId('recover').addEventListener('submit', run(async event => {
  const fields = Object.fromEntries(new FormData(event.currentTarget));
  const result = await request('/access/request', { ...fields, courseSlug: slug });
  status(result.message);
}));
start().catch(error => status(error.message, true));
