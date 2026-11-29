(() => {
  const api = window.SI_ADMIN_CONFIG?.api || window.APP_CONFIG?.API_BASE || 'https://security-instructor.onrender.com';
  const moderation = document.getElementById('articleCommentModeration');
  const reading = document.getElementById('articleDiscussion');
  const key = 'siArticleCommentDisplayName';

  async function request(path, options) {
    const response = await fetch(api + path, { cache: 'no-store', ...options });
    if (!response.ok) throw new Error(String(response.status));
    return response.status === 204 ? null : response.json();
  }

  function send(method, data, headers = {}) {
    return {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data)
    };
  }

  function commentCard(row) {
    const card = document.createElement('article');
    const name = document.createElement('strong');
    name.dir = 'auto';
    name.textContent = row.name;
    const body = document.createElement('p');
    body.dir = 'auto';
    body.style.whiteSpace = 'pre-wrap';
    body.style.overflowWrap = 'anywhere';
    body.textContent = row.body;
    card.append(name, body);
    if (row.editedByAdminAt) {
      const edited = document.createElement('small');
      edited.textContent = 'Edited by administration / عُدّل بواسطة الإدارة';
      card.append(edited, document.createElement('br'));
    }
    return card;
  }

  function action(label, run) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn outline';
    button.textContent = label;
    button.onclick = async () => {
      button.disabled = true;
      try {
        await run(button);
      } catch {
        button.textContent = 'Retry / حاول مجددًا';
        button.disabled = false;
      }
    };
    return button;
  }

  if (reading) {
    const views = reading.querySelector('[data-views]');
    const form = reading.querySelector('form');
    const list = reading.querySelector('[data-comments]');
    const status = reading.querySelector('[role=status]');
    const slug = new URLSearchParams(location.search).get('slug') || 'lets-exchange-knowledge';
    const root = '/api/articles/' + encodeURIComponent(slug) + '/engagement';
    try { form.elements.displayName.value = localStorage.getItem(key) || ''; } catch {}

    function render(row) {
      const card = commentCard(row);
      card.append(action('Report / إبلاغ', async button => {
        await request(root + '/comments/' + encodeURIComponent(row.id) + '/report', { method: 'POST' });
        button.textContent = 'Reported / تم الإبلاغ';
      }));
      return card;
    }

    async function load(before) {
      const data = await request(root + '/comments' + (before ? '?before=' + encodeURIComponent(before) : ''));
      list.append(...data.comments.map(render));
      if (data.next) list.append(action('More comments / تعليقات أخرى', async button => {
        await load(data.next);
        button.remove();
      }));
    }

    form.onsubmit = async event => {
      event.preventDefault();
      const name = form.elements.displayName.value.trim();
      const body = form.elements.comment.value.trim();
      if (!name || !body) {
        status.textContent = 'Enter a name and comment / أدخل اسم العرض والتعليق';
        return;
      }
      const submit = form.querySelector('button');
      submit.disabled = true;
      status.textContent = '';
      try {
        const row = await request(root + '/comments', send('POST', { name, body }));
        try { localStorage.setItem(key, name); } catch {}
        list.prepend(render(row));
        form.elements.comment.value = '';
        status.textContent = 'Comment published / تم نشر التعليق';
      } catch {
        status.textContent = 'Could not post. Try again shortly / تعذر النشر. حاول مرة أخرى بعد قليل';
      } finally {
        submit.disabled = false;
      }
    };

    const observer = new MutationObserver(start);
    function start() {
      if (!document.querySelector('#articleRoot .article-reading')) return;
      observer.disconnect();
      reading.hidden = false;
      request(root + '/view', { method: 'POST' }).then(data => {
        views.textContent = new Intl.NumberFormat().format(data.views);
      }).catch(() => { views.textContent = '—'; });
      load().catch(() => {
        list.append(action('Load comments / تحميل التعليقات', async button => {
          await load();
          button.remove();
        }));
      });
    }
    observer.observe(document.getElementById('articleRoot'), { childList: true });
    start();
  }

  if (moderation) {
    const list = moderation.querySelector('[data-comments]');
    const reported = moderation.querySelector('input');
    const auth = () => ({ Authorization: 'Bearer ' + (localStorage.getItem(window.SI_ADMIN_CONFIG.tokenKey) || '') });
    let generation = 0;
    let selected = new URLSearchParams(location.search).get('comment');

    async function load(before) {
      const current = before ? generation : ++generation;
      const query = new URLSearchParams({ reported: reported.checked ? '1' : '0' });
      if (before) query.set('before', before);
      if (selected) query.set('id', selected);
      const data = await request('/api/admin/article-comments?' + query, { headers: auth() });
      if (current !== generation) return;
      if (!before) list.replaceChildren();
      for (const row of data.comments) {
        const card = commentCard(row);
        const meta = document.createElement('small');
        meta.textContent = row.slug + ' · Reports / البلاغات ' + row.reports + ' · ' +
          (row.hidden ? 'Hidden / مخفي' : 'Visible / ظاهر');
        card.prepend(meta, document.createElement('br'));
        card.append(action(row.hidden ? 'Restore / إظهار' : 'Hide / إخفاء', async () => {
          await request('/api/admin/article-comments/' + row.id, send('PATCH', { hidden: !row.hidden }, auth()));
          await load();
        }));
        const path = '/api/admin/article-comments/' + encodeURIComponent(row.id);
        card.append(action('Edit and publish / تعديل ونشر', async () => {
          const body = window.prompt('Edit comment / تعديل التعليق', row.body);
          if (body === null) { await load(); return; }
          await request(path, send('PATCH', { body, hidden: false }, auth()));
          await load();
        }));
        card.append(action('Delete permanently / حذف نهائي', async () => {
          if (!window.confirm('Delete this comment permanently? / هل تريد حذف التعليق نهائيًا؟')) {
            await load();
            return;
          }
          await request(path, { method: 'DELETE', headers: auth() });
          selected = null;
          await load();
        }));
        list.append(card);
      }
      if (!before && !data.comments.length) list.textContent = 'No comments / لا توجد تعليقات';
      if (data.next) list.append(action('More comments / تعليقات أخرى', async button => {
        await load(data.next);
        button.remove();
      }));
    }

    function refresh() {
      load().catch(() => { list.textContent = 'Unable to load comments / تعذّر تحميل التعليقات'; });
    }

    function clearSelection() {
      selected = null;
      refresh();
    }

    moderation.querySelector('[data-refresh]').onclick = clearSelection;
    reported.onchange = clearSelection;
    moderation.ontoggle = () => { if (moderation.open) refresh(); };
    if (selected) moderation.open = true;
    document.querySelector('[data-manage-comments]')?.addEventListener('click', () => {
      moderation.open = true;
      moderation.querySelector('summary').focus();
      moderation.scrollIntoView({ block: 'start' });
    });
  }
})();
