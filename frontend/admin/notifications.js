(() => {
  const panel = document.getElementById('siNotifications');
  const config = window.SI_ADMIN_CONFIG;
  const list = panel.querySelector('[data-list]');
  const badge = panel.querySelector('[data-count]');
  const permission = panel.querySelector('[data-permission]');
  const labels = {
    registration: 'New registration / تسجيل جديد',
    message: 'New message / رسالة جديدة',
    comment: 'New comment / تعليق جديد',
    report: 'Comment reported / بلاغ عن تعليق'
  };
  const storageKey = 'siAdminNotifications:' + config.api;
  let entries = [];
  let seen = {};
  let initialized = false;
  let busy = false;
  let activeToken;
  try { seen = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}

  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify(seen)); } catch {}
  }

  function openEntry(entry) {
    seen[entry.id] = true;
    save();
    const tab = { registration: 'enrollments', message: 'contact-messages', comment: 'articles', report: 'articles' }[entry.type];
    document.querySelector('[data-tab="' + tab + '"]')?.click();
    if (entry.type === 'registration') {
      const search = document.getElementById('enrollSearch');
      search.value = entry.target;
      search.dispatchEvent(new Event('input'));
    }
    if (entry.type === 'message') {
      const rows = document.getElementById('contactMessageRows');
      if (rows) {
        const focusMessage = () => {
          const target = rows.querySelector('[data-contact-reply="' + CSS.escape(entry.target) + '"]');
          if (!target) return false;
          target.focus();
          target.closest('tr')?.scrollIntoView({ block: 'center' });
          return true;
        };
        if (!focusMessage()) {
          const observer = new MutationObserver(() => { if (focusMessage()) observer.disconnect(); });
          observer.observe(rows, { childList: true, subtree: true });
          setTimeout(() => observer.disconnect(), 10000);
        }
      }
    }
    if (entry.type === 'comment' || entry.type === 'report') {
      const frame = document.getElementById('articlesFrame');
      if (frame) {
        const url = new URL(frame.src);
        url.searchParams.set('comment', entry.target);
        frame.src = url.href;
      }
    }
    panel.open = false;
    render();
  }

  function render() {
    const unread = entries.filter(entry => !seen[entry.id]).length;
    badge.textContent = unread ? '(' + unread + ')' : '';
    list.replaceChildren();
    for (const entry of entries) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn alt';
      button.style.display = 'block';
      button.style.width = '100%';
      button.style.textAlign = 'start';
      button.textContent = (seen[entry.id] ? '' : '• ') + labels[entry.type] + ' — ' + entry.label;
      button.addEventListener('click', () => openEntry(entry));
      list.append(button);
    }
    if (!entries.length) list.textContent = 'No notifications / لا توجد إشعارات';
  }

  function notify(entry) {
    if (!['registration', 'report'].includes(entry.type) || window.Notification?.permission !== 'granted') return;
    try {
      const notification = new Notification(labels[entry.type], { tag: entry.id });
      notification.onclick = () => { window.focus(); openEntry(entry); notification.close(); };
    } catch {}
  }

  async function refresh() {
    if (busy) return;
    const token = localStorage.getItem(config.tokenKey);
    if (!token) {
      panel.hidden = true;
      activeToken = null;
      initialized = false;
      return;
    }
    if (activeToken !== token) initialized = false;
    activeToken = token;
    busy = true;
    try {
      const response = await fetch(config.api + '/api/admin/notifications', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store'
      });
      if (localStorage.getItem(config.tokenKey) !== token) return;
      if (response.status === 401) panel.hidden = true;
      if (!response.ok) return;
      const data = await response.json();
      const previous = new Set(entries.map(entry => entry.id));
      entries = data.entries;
      if (initialized) entries.filter(entry => !previous.has(entry.id) && !seen[entry.id]).forEach(notify);
      initialized = true;
      const entryIds = new Set(entries.map(entry => entry.id));
      for (const id of Object.keys(seen)) if (!entryIds.has(id)) delete seen[id];
      save();
      panel.hidden = false;
      render();
    } catch {
      if (panel.open) list.textContent = 'Unable to refresh / تعذّر تحديث الإشعارات';
    } finally {
      busy = false;
    }
  }

  panel.querySelector('[data-read]').addEventListener('click', () => {
    for (const entry of entries) seen[entry.id] = true;
    save();
    render();
  });
  permission.hidden = !window.Notification || Notification.permission !== 'default';
  permission.addEventListener('click', async () => {
    await Notification.requestPermission();
    permission.hidden = Notification.permission !== 'default';
  });
  panel.addEventListener('toggle', () => { if (panel.open) refresh(); });
  window.addEventListener('focus', refresh);
  setInterval(refresh, 15000);
  refresh();
})();
