(() => {
  const config = window.SI_ADMIN_CONFIG;
  const pane = document.getElementById('traffic-content');
  const tab = document.querySelector('[data-tab="traffic-content"]');
  const select = pane.querySelector('select');
  const form = pane.querySelector('form');
  const status = pane.querySelector('[role="status"]');
  const preview = pane.querySelector('article');
  let record = null;
  let dirty = false;
  let busy = false;

  async function api(id = '', body) {
    const response = await fetch(config.api + '/api/admin/traffic-content' + (id ? '/' + encodeURIComponent(id) : ''), {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer ' + (localStorage.getItem(config.tokenKey) || ''), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'تعذّر الوصول إلى الدرس (' + response.status + ')');
    return data;
  }

  function lock(value) {
    busy = value;
    form.querySelector('fieldset').disabled = value || !record;
    select.disabled = value;
  }
  function show(row) {
    record = row;
    for (const key of ['titleAr', 'titleEn', 'bodyAr', 'bodyEn', 'imageAltAr', 'imageAltEn']) {
      form.elements[key].value = row.content[key];
    }
    form.elements.image.value = row.content.image || '';
    form.elements.upload.value = '';
    for (const lang of ['ar', 'en']) form.elements['diagram' + lang].value = row.content.diagram.map(step => step[lang]).join('\n');
    status.textContent = row.hasDraft ? 'توجد مسودة محفوظة.' : row.publishedAt ? 'توجد نسخة منشورة.' : 'الدرس يستخدم محتوى المنصة الأصلي.';
    preview.hidden = true;
    dirty = false;
  }
  async function load(id) {
    lock(true);
    try {
      if (!id) {
        const lessons = await api();
        select.replaceChildren(...lessons.map(lesson => new Option(lesson.id + ' — ' + lesson.titleAr, lesson.id)));
        id = select.value;
      }
      if (id) show(await api(id));
    } catch (error) {
      if (record) select.value = record.id;
      status.textContent = error.message;
    } finally {
      lock(false);
    }
  }

  async function values() {
    const get = name => form.elements[name].value.trim();
    let image = get('image');
    const file = form.elements.upload.files[0];
    if (file) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type) || file.size > 1024 * 1024) {
        throw new Error('اختر صورة PNG أو JPEG أو GIF أو WebP بحجم لا يتجاوز ١ ميغابايت.');
      }
      image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('تعذّرت قراءة الصورة.'));
        reader.readAsDataURL(file);
      });
    }
    if (image && !/^(https:\/\/[^\s]+|assets\/traffic-(?:practice|lesson-photos)\/[a-z0-9_-]+\.(?:png|jpe?g|gif|webp)|data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+)$/i.test(image)) {
      throw new Error('استخدم رابط HTTPS أو ارفع صورة من جهازك.');
    }
    const ar = get('diagramar').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const en = get('diagramen').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (ar.length !== en.length) throw new Error('يجب أن يتطابق عدد خطوات الرسم في اللغتين.');
    return {
      ...Object.fromEntries(['titleAr', 'titleEn', 'bodyAr', 'bodyEn', 'imageAltAr', 'imageAltEn'].map(key => [key, get(key)])),
      image, diagram: ar.map((step, n) => ({ ar: step, en: en[n] }))
    };
  }

  function render(content) {
    preview.replaceChildren();
    const add = (parent, tag, text) => {
      const node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    };
    for (const lang of ['Ar', 'En']) {
      const block = add(preview, 'section', '');
      block.dir = lang === 'Ar' ? 'rtl' : 'ltr';
      add(block, 'h3', content['title' + lang]);
      add(block, 'p', content['body' + lang]).style.whiteSpace = 'pre-wrap';
      if (content.diagram.length) {
        const steps = add(block, 'ol', '');
        content.diagram.forEach(step => add(steps, 'li', step[lang.toLowerCase()]));
      }
    }
    if (content.image) {
      const ill = add(preview, 'img', '');
      ill.alt = [content.imageAltAr, content.imageAltEn].filter(Boolean).join(' / ');
      ill.referrerPolicy = 'no-referrer';
      ill.style.maxWidth = '100%';
      ill.src = content.image.startsWith('assets/') ? '../' + content.image : content.image;
    }
    preview.hidden = false;
  }

  window.loadTrafficContent = () => { if (!busy && !record) void load(); };
  select.onchange = () => {
    if (dirty && !confirm('ترك التعديلات التي لم تُحفظ؟')) { select.value = record.id; return; }
    void load(select.value);
  };
  form.oninput = () => { dirty = true; };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !record) return;
    const action = event.submitter?.value || 'draft';
    if (action === 'reset' && !confirm('استعادة محتوى المنصة الأصلي وحذف المسودة والتعديلات المنشورة لهذا الدرس؟')) return;
    if (action === 'publish' && !confirm('نشر تعديلات هذا الدرس للمتدربين في هذه البيئة؟')) return;
    lock(true);
    try {
      const content = action === 'reset' ? undefined : await values();
      if (action === 'preview') {
        render(content);
        status.textContent = 'معاينة التعديلات قبل النشر.';
        return;
      }
      show(await api(record.id, { action, revision: record.revision, content }));
      status.textContent = { draft: 'تم حفظ المسودة.', publish: 'تم نشر تعديلات الدرس.', reset: 'تمت استعادة محتوى المنصة الأصلي.' }[action];
    } catch (error) { status.textContent = error.message; }
    finally { lock(false); }
  });
  pane.querySelector('[data-content-reload]').onclick = () => {
    if (!busy && (!dirty || confirm('ترك التعديلات التي لم تُحفظ؟'))) void load(select.value);
  };
})();
