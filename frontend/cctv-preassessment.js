'use strict';

(async function () {
  const status = document.getElementById('status');
  const form = document.getElementById('preassessment');
  const container = document.getElementById('questions');
  const api = window.APP_CONFIG?.API_BASE || 'https://security-instructor.onrender.com';
  try {
    const response = await fetch(api + '/api/cctv/preassessment', { cache: 'no-store' });
    if (!response.ok) throw new Error('Unavailable');
    const { questions } = await response.json();
    if (!Array.isArray(questions) || questions.length !== 10) throw new Error('Invalid questions');

    function appendLanguages(element, text) {
      element.append(document.createTextNode(text.ar));
      const en = document.createElement('span');
      en.lang = 'en';
      en.dir = 'ltr';
      en.textContent = text.en;
      element.append(en);
    }

    for (const [index, item] of questions.entries()) {
      const fieldset = document.createElement('fieldset');
      const legend = document.createElement('legend');
      appendLanguages(legend, { ar: (index + 1) + '. ' + item.prompt.ar, en: item.prompt.en });
      fieldset.append(legend);
      item.choices.forEach((choice, choiceIndex) => {
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = item.id;
        radio.value = String(choiceIndex);
        radio.required = true;
        const wording = document.createElement('span');
        appendLanguages(wording, choice);
        label.append(radio, wording);
        fieldset.append(label);
      });
      container.append(fieldset);
    }
    status.textContent = '';
    form.hidden = false;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(form);
      const answers = Object.fromEntries(questions.map(({id}) => [id, Number(data.get(id))]));
      try {
        sessionStorage.setItem('siCctvPreassessment', JSON.stringify(answers));
        location.assign('course-registration.html?course=cctv-operator');
      } catch {
        status.textContent = 'تعذّر حفظ الإجابات في المتصفح. | The browser could not save your answers.';
      }
    });
  } catch {
    status.textContent = 'التسجيل غير متاح حاليًا. | Registration is currently unavailable.';
  }
})();
