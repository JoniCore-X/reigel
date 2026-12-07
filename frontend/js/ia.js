'use strict';

// /ia: owner-scoped conversation workspace. Text is inserted with textContent only.
(() => {
  const shell = document.querySelector('#ia-shell');
  if (!shell) return;
  const find = id => document.getElementById(id);
  const thread = find('ia-thread');
  const empty = find('ia-empty');
  const scroll = find('ia-scroll');
  const form = find('ia-form');
  const input = find('ia-text');
  // Sin mensajes, la caja va en el centro con un saludo y sugerencias debajo; con el
  // primer mensaje baja al pie. El CSS lee esta clase; el DOM no se mueve.
  const main = find('ia-main');
  const start = find('ia-start');
  const setEmpty = value => main?.classList.toggle('is-empty', value);
  const sendButton = find('ia-send');
  const sendLabel = find('ia-send-label');
  const notice = find('ia-notice');
  const counter = find('ia-counter');
  const historyList = find('ia-history');
  const state = {
    owner: null, conversations: [], activeId: null, messages: [],
    // Catálogo de tarjetas del sitio (id → tarjeta), del bootstrap.
    cards: new Map(),
    streaming: false, controller: null, modelReady: false,
    // Suggestions already shown in this conversation (sent to the engine to avoid repeats).
    sending: false, seen: [], seenFor: undefined,
    // Incremented whenever the visible conversation changes. A response or a
    // reply that belongs to an earlier view only updates the history list.
    view: 0,
    // Attached document (sent with the next message): server metadata, never the file.
    attachment: null, attachLimits: null, uploading: null, attachError: '',
  };
  const nextView = () => ++state.view;

  const DATE = new Intl.DateTimeFormat('es-PR', {
    timeZone: 'America/Puerto_Rico', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit',
  });
  const dateLabel = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : DATE.format(date);
  };
  const isMobile = () => matchMedia('(max-width: 900px)').matches;
  const nearEnd = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 120;
  const scrollToEnd = () => { scroll.scrollTop = scroll.scrollHeight; };

  async function request(path, { method = 'GET', body, timeout = 20000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(typeof data.detail === 'string' ? data.detail : 'No pudimos completar la solicitud.');
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('La operación tardó demasiado. Inténtalo de nuevo.');
      if (error instanceof TypeError) throw new Error('No hay conexión con el servidor.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function showNotice(message, { retry = false } = {}) {
    notice.replaceChildren();
    const text = document.createElement('span');
    text.textContent = message;
    notice.append(text);
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Reintentar';
      button.addEventListener('click', () => boot(), { once: true });
      notice.append(button);
    }
    notice.hidden = false;
  }

  function hideNotice() {
    notice.hidden = true;
    notice.replaceChildren();
  }

  function setComposerEnabled(enabled) {
    input.disabled = !enabled;
    sendButton.disabled = !enabled;
  }

  function setStreaming(value) {
    state.streaming = value;
    thread.setAttribute('aria-busy', String(value));
    sendLabel.textContent = value ? 'Detener' : 'Enviar';
    sendButton.classList.toggle('is-stop', value);
    sendButton.setAttribute('aria-label', value ? 'Detener la respuesta' : 'Enviar mensaje');
    input.disabled = value || !state.modelReady;
    if (!value) {
      sendButton.disabled = !state.modelReady;
      input.focus();
    } else {
      sendButton.disabled = !state.modelReady;
    }
    if (!menu.hidden) syncMenu();
    syncTopMore();
    renderAttachment();
  }

  function setSidebar(open) {
    shell.dataset.sidebar = open ? 'open' : 'closed';
    const menu = find('ia-menu');
    const collapse = find('ia-collapse');
    const scrim = find('ia-scrim');
    // En escritorio, contraída se queda como una franja de iconos (ia.css): sigue
    // usable, y su propio botón la vuelve a abrir. En móvil sale de la pantalla.
    const rail = !isMobile();
    menu.hidden = open || rail;
    menu.setAttribute('aria-expanded', String(open));
    collapse.setAttribute('aria-expanded', String(open));
    collapse.setAttribute('aria-label', open ? 'Contraer historial' : 'Abrir historial');
    scrim.hidden = !open || rail;
    find('ia-sidebar').inert = !open && !rail;
    // En la franja solo se ve el icono: el título hace de rótulo al pasar el ratón.
    [['ia-new', 'Nueva conversación'], ['ia-search-open', 'Buscar conversaciones'], ['ia-settings-open', 'Perfil y ajustes']]
      .forEach(([id, label]) => {
        const button = find(id);
        if (!button) return;
        if (!open && rail) button.setAttribute('title', label);
        else button.removeAttribute?.('title');
      });
  }

  function setupSidebar() {
    setSidebar(!isMobile());
    find('ia-collapse').addEventListener('click', () => setSidebar(shell.dataset.sidebar !== 'open'));
    find('ia-menu').addEventListener('click', () => setSidebar(true));
    find('ia-scrim').addEventListener('click', () => setSidebar(false));
    const query = matchMedia('(max-width: 900px)');
    const sync = () => setSidebar(!query.matches);
    if (query.addEventListener) query.addEventListener('change', sync);
    else query.addListener(sync);
  }

  function upsertConversation(summary) {
    if (!summary || !summary.id) return;
    const existing = state.conversations.find(item => item.id === summary.id);
    if (existing) Object.assign(existing, summary);
    else state.conversations.unshift({ ...summary });
    state.conversations.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  }

  function smallButton(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function menuAction(label, tone, paths, onClick) {
    const button = smallButton('', `ia-history-action ${tone}`.trim(), onClick);
    const text = document.createElement('span');
    text.textContent = label;
    button.append(toolIcon('ia-history-action-icon', paths), text);
    return button;
  }

  // Un solo panel abierto a la vez; se cierra si la lista se mueve o la ventana cambia.
  function closeOtherMenus(except) {
    historyList.querySelectorAll('.ia-history-item.is-menu-open').forEach(other => {
      if (other !== except) other.closeActions?.();
    });
  }
  historyList?.closest?.('.ia-history-wrap')?.addEventListener('scroll', () => closeOtherMenus(null), { passive: true });
  globalThis.addEventListener?.('resize', () => closeOtherMenus(null));

  // Junto al «⋯», alineado a su borde derecho; encima si abajo no cabe. Después se
  // corrige por la diferencia medida, por si un ancestro transformado cambia el
  // origen de `position: fixed`.
  function placeActions(panel, anchor) {
    const box = anchor.getBoundingClientRect();
    panel.style.left = '0px';
    panel.style.top = '0px';
    const origin = panel.getBoundingClientRect();
    const below = globalThis.innerHeight - box.bottom - 8;
    const top = panel.offsetHeight <= below ? box.bottom + 4 : Math.max(8, box.top - panel.offsetHeight - 4);
    const left = Math.max(8, Math.min(box.right - panel.offsetWidth, globalThis.innerWidth - panel.offsetWidth - 8));
    panel.style.left = `${Math.round(left - origin.left)}px`;
    panel.style.top = `${Math.round(top - origin.top)}px`;
  }

  // One history row: open the conversation, or manage it (rename / delete).
  function historyItem(item) {
    const row = document.createElement('div');
    row.className = 'ia-history-item';
    row.dataset.id = item.id;
    const label = item.title || 'Nueva conversación';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'ia-history-open';
    open.setAttribute('aria-current', String(item.id === state.activeId));
    const title = document.createElement('strong');
    title.textContent = label;
    const date = document.createElement('small');
    date.textContent = dateLabel(item.updated_at);
    open.append(title, date);
    open.addEventListener('click', () => {
      if (state.streaming) state.controller?.abort();
      selectConversation(item.id);
      if (isMobile()) setSidebar(false);
    });

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'ia-history-more';
    more.textContent = '⋯';
    more.setAttribute('aria-label', `Opciones de «${label}»`);
    more.setAttribute('aria-expanded', 'false');

    // Panel flotante bajo el «⋯», como en cualquier chat: filas de una línea con
    // icono y la confirmación de borrado dentro del mismo panel.
    const actions = document.createElement('div');
    actions.className = 'ia-history-actions';
    actions.setAttribute('role', 'group');
    actions.setAttribute('aria-label', `Opciones de «${label}»`);
    actions.hidden = true;
    const outside = event => {
      if (!row.contains(event.target)) closeActions();
    };
    const showActions = (...children) => {
      closeOtherMenus(row);
      actions.replaceChildren(...children);
      actions.hidden = false;
      row.classList.add('is-menu-open');
      more.setAttribute('aria-expanded', 'true');
      placeActions(actions, more);
      document.addEventListener('pointerdown', outside, true);
      children.find(child => child.tagName === 'BUTTON')?.focus();
    };
    const closeActions = () => {
      actions.hidden = true;
      actions.replaceChildren();
      row.classList.remove('is-menu-open');
      more.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
    };
    row.closeActions = closeActions;
    const confirmNote = () => {
      const note = document.createElement('p');
      note.className = 'ia-history-actions-note';
      note.textContent = `¿Eliminar «${label}»? No se puede deshacer.`;
      return note;
    };
    const menuButtons = () => [
      menuAction('Renombrar', '', ['M4 20h4L19 9l-4-4L4 16z', 'M14 6l4 4'], () => startRename(row, item, closeActions)),
      menuAction('Eliminar', 'is-danger', ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'], () => showActions(
        confirmNote(),
        menuAction('Eliminar definitivamente', 'is-danger', ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'], () => removeConversation(item)),
        menuAction('Cancelar', '', ['M6 6l12 12', 'M18 6 6 18'], () => { closeActions(); more.focus(); }),
      )),
    ];
    more.addEventListener('click', () => (actions.hidden ? showActions(...menuButtons()) : closeActions()));
    row.addEventListener('keydown', event => {
      if (actions.hidden) return;
      if (event.key === 'Escape') { closeActions(); more.focus(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...actions.querySelectorAll('button')];
      if (!items.length) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const index = items.indexOf(document.activeElement);
      items[(index + step + items.length) % items.length].focus();
    });
    row.append(open, more, actions);
    return row;
  }

  function startRename(row, item, done) {
    done();
    const open = row.querySelector('.ia-history-open');
    const field = document.createElement('input');
    field.type = 'text';
    field.className = 'ia-history-rename';
    field.maxLength = 80;
    field.value = item.title || '';
    field.setAttribute('aria-label', 'Nuevo título de la conversación');
    open.hidden = true;
    row.insertBefore(field, open);
    field.focus();
    field.select?.();
    let finished = false;
    const finish = async save => {
      if (finished) return;
      finished = true;
      const value = field.value.trim();
      if (save && value && value !== item.title) {
        try {
          const data = await request(`/api/ia/conversations/${encodeURIComponent(item.id)}`, { method: 'PATCH', body: { title: value } });
          upsertConversation(data.conversation);
        } catch (error) {
          showNotice(error.message);
        }
      }
      renderHistory();
    };
    field.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    field.addEventListener('blur', () => finish(true));
  }

  async function removeConversation(item) {
    try {
      await request(`/api/ia/conversations/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    } catch (error) {
      showNotice(error.message);
      return;
    }
    state.conversations = state.conversations.filter(entry => entry.id !== item.id);
    if (item.id === state.activeId) {
      nextView();
      state.activeId = null;
      state.messages = [];
      renderMessages();
    }
    renderHistory();
    showNotice('Conversación eliminada.');
  }

  function renderHistory() {
    closeOtherMenus(null);
    historyList.replaceChildren();
    state.conversations.forEach(item => historyList.append(historyItem(item)));
    const emptyNote = find('ia-history-empty');
    emptyNote.hidden = state.conversations.length > 0;

    // La barra de arriba nombra la conversación abierta, como en un chat.
    const topic = find('ia-topic');
    const open = state.conversations.find(item => item.id === state.activeId);
    if (topic) topic.textContent = String(open?.title || '').replace(/\s+/g, ' ').trim() || 'R.E.I.G.E.L.';
    syncTopMore();
  }

  // «⋯» de la barra de arriba, como en un chat: opciones de la conversación abierta.
  // Panel propio (no el de la fila del historial: esa fila está oculta en la franja
  // y fuera de alcance en móvil), con las mismas acciones y el mismo aspecto.
  const topMore = find('ia-top-more');
  const topActions = find('ia-top-actions');
  const activeConversation = () => state.conversations.find(item => item.id === state.activeId);

  // Se ve si hay mensajes que descargar y no se está generando una respuesta.
  function topMenuAvailable() {
    return exportable().length > 0 && !state.streaming;
  }

  const outsideTop = event => {
    if (!topActions.contains(event.target) && !topMore.contains(event.target)) closeTopActions();
  };

  function closeTopActions({ restore = false } = {}) {
    if (!topActions || topActions.hidden) return;
    topActions.hidden = true;
    topActions.replaceChildren();
    topMore.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outsideTop, true);
    if (restore) topMore.focus();
  }

  function showTopActions(...children) {
    closeOtherMenus(null);
    topActions.replaceChildren(...children);
    topActions.hidden = false;
    topMore.setAttribute('aria-expanded', 'true');
    placeActions(topActions, topMore);
    document.addEventListener('pointerdown', outsideTop, true);
    children.find(child => child.tagName === 'BUTTON')?.focus();
  }

  function topMenuButtons() {
    const item = activeConversation();
    const trash = ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'];
    const note = document.createElement('p');
    note.className = 'ia-history-actions-note';
    note.textContent = `¿Eliminar «${item?.title || 'Nueva conversación'}»? No se puede deshacer.`;
    const buttons = [
      menuAction('Descargar como texto', '', ['M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5', 'M5 19h14'], () => { closeTopActions(); downloadText(); }),
      menuAction('Guardar como PDF', '', ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5'], () => { closeTopActions(); printConversation(); }),
      menuAction('Eliminar', 'is-danger', trash, () => showTopActions(
        note,
        menuAction('Eliminar definitivamente', 'is-danger', trash, () => { closeTopActions(); removeConversation(item); }),
        menuAction('Cancelar', '', ['M6 6l12 12', 'M18 6 6 18'], () => closeTopActions({ restore: true })),
      )),
    ];
    // Sin conversación guardada no hay nada que borrar en el servidor.
    return item ? buttons : buttons.slice(0, 2);
  }

  function syncTopMore() {
    if (!topMore) return;
    topMore.hidden = !topMenuAvailable();
    if (topMore.hidden) closeTopActions();
  }

  topMore?.addEventListener('click', () => (topActions.hidden ? showTopActions(...topMenuButtons()) : closeTopActions()));
  topActions?.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeTopActions({ restore: true }); return; }
    if (event.key === 'Tab') { closeTopActions(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...topActions.querySelectorAll('button')];
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement);
    items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  });
  globalThis.addEventListener?.('resize', () => closeTopActions());

  // Buscador al estilo de un chat (6 dic 2026, a petición del titular): la fila
  // «Buscar conversaciones» del menú lateral (o Ctrl+K) abre una ventana con la caja
  // arriba y los resultados agrupados por fecha. Sin texto muestra las recientes; con
  // texto pregunta al servidor, que busca en títulos y mensajes y devuelve el
  // fragmento que coincide. El historial lateral ya no se filtra al buscar.
  const searchDialog = find('ia-search-dialog');
  const searchField = find('ia-search');
  const searchList = find('ia-search-results');
  const CHAT_ICON = ['M5 5h14v10H10l-5 4z'];
  const NEW_ICON = ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'];
  let searchTimer = null;
  let searchSeq = 0;

  // Días de calendario en la zona comercial, no horas: «Ayer» es el día anterior.
  function dayGroup(value) {
    const stamp = Date.parse(value);
    if (!Number.isFinite(stamp)) return 'Más antiguas';
    const day = moment => Date.parse(`${new Date(moment).toLocaleDateString('en-CA', { timeZone: 'America/Puerto_Rico' })}T00:00:00Z`);
    const days = Math.round((day(Date.now()) - day(stamp)) / 86400000);
    if (days <= 0) return 'Hoy';
    if (days === 1) return 'Ayer';
    if (days < 7) return 'Últimos 7 días';
    if (days < 30) return 'Últimos 30 días';
    return 'Más antiguas';
  }

  // Texto con lo buscado en negrita; se arma con nodos, nunca con HTML.
  function marked(text, query) {
    const parts = [];
    const lower = text.toLowerCase();
    const needle = query.toLowerCase();
    let from = 0;
    if (needle) {
      for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
        parts.push(text.slice(from, at));
        const mark = document.createElement('mark');
        mark.textContent = text.slice(at, at + needle.length);
        parts.push(mark);
        from = at + needle.length;
      }
    }
    parts.push(text.slice(from));
    return parts.filter(part => part !== '');
  }

  function searchRow(label, detail, icon, onPick, query) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ia-search-item';
    const body = document.createElement('span');
    body.className = 'ia-search-text';
    const title = document.createElement('strong');
    title.append(...marked(label, query));
    body.append(title);
    if (detail) {
      const small = document.createElement('small');
      small.append(...marked(detail, query));
      body.append(small);
    }
    button.append(toolIcon('ia-search-icon', icon), body);
    button.addEventListener('click', onPick);
    return button;
  }

  function searchNote(message) {
    const note = document.createElement('p');
    note.className = 'ia-search-none';
    note.textContent = message;
    return note;
  }

  function renderSearch(items, query) {
    const nodes = [];
    if (!query) {
      nodes.push(searchRow('Nueva conversación', '', NEW_ICON, () => { closeSearch(); newConversation(); }, ''));
    }
    let group = '';
    items.forEach(item => {
      const label = dayGroup(item.updated_at);
      if (label !== group) {
        group = label;
        const heading = document.createElement('p');
        heading.className = 'ia-search-group';
        heading.textContent = label;
        nodes.push(heading);
      }
      const detail = query ? item.match || '' : '';
      nodes.push(searchRow(item.title || 'Nueva conversación', detail, CHAT_ICON, () => {
        closeSearch();
        selectConversation(item.id);
      }, query));
    });
    if (query && !items.length) nodes.push(searchNote('Sin resultados para esta búsqueda.'));
    searchList.replaceChildren(...nodes);
    const status = find('ia-search-status');
    if (status) {
      status.textContent = !query ? ''
        : items.length === 1 ? '1 conversación encontrada.' : `${items.length} conversaciones encontradas.`;
    }
  }

  // Busca en el servidor; gana la respuesta más reciente.
  async function runSearch(value) {
    const seq = ++searchSeq;
    const query = value.trim();
    if (!query) {
      renderSearch(state.conversations, '');
      return;
    }
    try {
      const data = await request(`/api/ia/conversations?q=${encodeURIComponent(query)}`);
      if (seq !== searchSeq) return;
      renderSearch(Array.isArray(data.conversations) ? data.conversations : [], query);
    } catch (error) {
      if (seq === searchSeq) searchList.replaceChildren(searchNote(error.message));
    }
  }

  function openSearch() {
    if (!searchDialog?.showModal || searchDialog.open) return;
    searchField.value = '';
    renderSearch(state.conversations, '');
    try { searchDialog.showModal(); } catch { return; }
    searchField.focus();
  }

  function closeSearch() {
    clearTimeout(searchTimer);
    searchSeq += 1;
    if (searchDialog?.open) searchDialog.close();
  }

  // Flechas entre la caja y los resultados; Enter en la caja abre el primero.
  function onSearchKey(event) {
    const items = [...searchList.querySelectorAll('.ia-search-item')];
    if (event.key === 'Enter' && event.target === searchField) {
      event.preventDefault();
      items[0]?.click();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (!items.length) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const index = items.indexOf(document.activeElement);
    const next = index < 0 ? (step > 0 ? 0 : items.length - 1) : index + step;
    if (next < 0 || next >= items.length) {
      searchField.focus();
      return;
    }
    items[next].focus();
    items[next].scrollIntoView?.({ block: 'nearest' });
  }

  function stateNote(message) {
    if (message.status === 'stopped' && !message.content) {
      return 'Respuesta detenida antes de empezar.';
    }
    return {
      stopped: 'Respuesta detenida antes de completarse.',
      error: 'La respuesta se interrumpió por un error.',
      rejected: 'Respuesta retirada por seguridad; se muestra una alternativa.',
      streaming: 'Respuesta incompleta.',
    }[message.status] || '';
  }

  // Tarjetas: el contenido del sitio, escrito de antemano (reigel/cards.py). El
  // servidor guarda al final de la respuesta una marca [[tarjeta:id]] por cada una;
  // aquí se separan del texto y se pintan con el catálogo que trae el bootstrap.
  const CARD_MARK = /\[\[\s*tarjeta\s*:\s*([a-z][a-z-]*)\s*\]\]/gi;
  const CARD_KIND = {
    inicio: 'Power Solar', empresa: 'Empresa', solucion: 'Solución', paso: 'Evaluación',
    pregunta: 'Pregunta frecuente', equipo: 'Equipo', certificacion: 'Certificación',
    contacto: 'Siguiente paso',
  };

  function splitCards(content) {
    const ids = [];
    const text = String(content || '').replace(CARD_MARK, (_, id) => {
      const key = id.toLowerCase();
      if (!ids.includes(key)) ids.push(key);
      return '';
    }).replace(/\n{3,}/g, '\n\n').trim();
    return { text, ids };
  }

  // Solo destinos del propio sitio, teléfono, correo o https: nunca javascript: ni data:.
  function safeHref(href) {
    const value = String(href || '');
    if (/^\/(?!\/)/.test(value) || /^(?:tel|mailto):/i.test(value) || /^https:\/\//i.test(value)) return value;
    return '';
  }

  function cardNode(card) {
    const item = document.createElement('article');
    item.className = `ia-card ia-card--${card.kind || 'inicio'}`;
    item.setAttribute('role', 'listitem');
    item.dataset.card = card.id;
    if (card.image) {
      const figure = document.createElement('div');
      figure.className = 'ia-card-media';
      const img = document.createElement('img');
      img.src = card.image;
      img.alt = card.image_alt || '';
      img.loading = 'lazy';
      img.decoding = 'async';
      figure.append(img);
      item.append(figure);
    }
    const content = document.createElement('div');
    content.className = 'ia-card-content';
    const kind = document.createElement('p');
    kind.className = 'ia-card-kind';
    kind.textContent = CARD_KIND[card.kind] || 'Power Solar';
    const title = document.createElement('h3');
    title.className = 'ia-card-title';
    title.textContent = card.title;
    const body = document.createElement('p');
    body.className = 'ia-card-body';
    body.textContent = card.body;
    content.append(kind, title, body);
    if (Array.isArray(card.points) && card.points.length) {
      const list = document.createElement('ul');
      list.className = 'ia-card-points';
      card.points.forEach(point => {
        const li = document.createElement('li');
        li.textContent = point;
        list.append(li);
      });
      content.append(list);
    }
    const href = safeHref(card.action?.href);
    if (href && card.action?.label) {
      const link = document.createElement('a');
      link.className = 'ia-card-action';
      link.href = href;
      link.textContent = card.action.label;
      if (/^https:/i.test(href)) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      content.append(link);
    }
    item.append(content);
    return item;
  }

  // Pone el texto de una respuesta y, debajo, sus tarjetas.
  function fillAssistant(article, body, content) {
    const { text, ids } = splitCards(content);
    body.textContent = text;
    article.querySelector('.ia-cards')?.remove();
    const cards = ids.map(id => state.cards.get(id)).filter(Boolean);
    if (!cards.length) return;
    const row = document.createElement('div');
    row.className = 'ia-cards';
    row.setAttribute('role', 'list');
    row.setAttribute('aria-label', 'Información de Power Solar');
    row.append(...cards.map(cardNode));
    body.after(row);
  }

  // Botón «Copiar» bajo cada respuesta terminada, como en cualquier chat. Copia el
  // texto que se ve (sin las marcas de tarjeta). Los iconos se arman con el DOM.
  const SVG_NS = 'http://www.w3.org/2000/svg';
  function toolIcon(className, paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', className);
    paths.forEach(d => {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.append(path);
    });
    return svg;
  }

  function messageTools(article, message) {
    article.querySelector('.ia-msg-tools')?.remove();
    if (message.status === 'streaming') return;
    const own = message.role === 'user';
    const text = (own ? String(message.content || '') : splitCards(message.content || '').text).trim();
    if (!text) return;
    const label = own ? 'Copiar mensaje' : 'Copiar respuesta';
    const done = own ? 'Mensaje copiado' : 'Respuesta copiada';
    const row = document.createElement('div');
    row.className = 'ia-msg-tools';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'ia-msg-tool';
    copy.setAttribute('aria-label', label);
    copy.title = 'Copiar';
    copy.append(
      toolIcon('ia-msg-tool-copy', ['M9 9h10v10H9z', 'M5 15V5h10']),
      toolIcon('ia-msg-tool-done', ['M5 12.5 10 17l9-10']),
    );
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.classList.add('is-done');
        copy.setAttribute('aria-label', done);
        setTimeout(() => {
          copy.classList.remove('is-done');
          copy.setAttribute('aria-label', label);
        }, 1600);
      } catch {
        showNotice(`No pudimos copiar ${own ? 'el mensaje' : 'la respuesta'}. Selecciona el texto y cópialo manualmente.`);
      }
    });
    row.append(copy);
    article.append(row);
  }

  // Con ratón, las herramientas de un mensaje aparecen al pasar por encima; las que
  // tienen `is-pinned` se ven siempre, como bajo la última respuesta de un chat.
  function toolsStayVisible(message, isLatestReply) {
    // Decisión del titular: fijas solo bajo la última respuesta; el resto, al pasar.
    return isLatestReply;
  }

  function syncPinnedTools() {
    const replies = state.messages.filter(item => item.role !== 'user');
    const latest = replies[replies.length - 1];
    const byId = new Map(state.messages.map(message => [String(message.id), message]));
    thread.querySelectorAll?.('.ia-msg').forEach(node => {
      const message = byId.get(String(node.dataset.id));
      node.classList.toggle('is-pinned', Boolean(message && toolsStayVisible(message, message === latest)));
    });
  }

  function messageNode(message) {
    const article = document.createElement('article');
    article.className = `ia-msg ia-msg--${message.role === 'user' ? 'user' : 'assistant'}`;
    article.dataset.id = message.id;
    article.dataset.role = message.role;
    if (message.role !== 'user') {
      // Sin avatar fijo: el sol solo aparece como puntero mientras se genera.
      const author = document.createElement('span');
      author.className = 'ia-sr-only';
      author.textContent = 'R.E.I.G.E.L.:';
      article.append(author);
    }
    if (message.attachment) article.append(fileBadge(message.attachment));
    const body = document.createElement('div');
    body.className = 'ia-msg-body';
    if (message.status === 'streaming') body.classList.add('is-streaming');
    article.append(body);
    if (message.role === 'user') body.textContent = message.content || '';
    else fillAssistant(article, body, message.content);
    const note = document.createElement('p');
    note.className = 'ia-msg-state';
    note.hidden = true;
    const text = stateNote(message);
    if (text) {
      note.textContent = text;
      note.dataset.state = message.status;
      note.hidden = false;
    }
    article.append(note);
    messageTools(article, message);
    return article;
  }

  function renderMessages() {
    thread.replaceChildren();
    syncTopMore();
    if (!state.messages.length) {
      empty.hidden = false;
      thread.append(empty);
      setEmpty(true);
      loadSuggestions();
      return;
    }
    setEmpty(false);
    state.messages.forEach(message => {
      thread.append(messageNode(message));
    });
    syncPinnedTools();
    scrollToEnd();
    loadSuggestions();
  }

  function removeFollowups() {
    thread.querySelectorAll?.('.ia-followups').forEach(node => node.remove());
  }

  // Six suggestions chosen by the server (reigel/suggestions.py) from the visitor's
  // own conversation. They are optional: if the request fails, nothing is shown.
  async function loadSuggestions() {
    const view = state.view;
    if (state.seenFor !== state.activeId) {
      state.seen = [];
      state.seenFor = state.activeId;
    }
    const params = new URLSearchParams();
    if (state.activeId) params.set('conversation_id', state.activeId);
    if (state.seen.length) params.set('seen', state.seen.slice(-60).join(','));
    let data;
    try {
      data = await request(`/api/ia/suggestions?${params}`);
    } catch {
      return;
    }
    if (view !== state.view || state.streaming || state.sending) return;
    const items = Array.isArray(data?.suggestions) ? data.suggestions : [];
    if (!items.length) return;
    state.seen.push(...items.map(item => item.id));
    const buttons = items.map(item => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ia-suggestion';
      button.dataset.iaPrompt = item.text;
      button.dataset.suggestionId = item.id;
      button.textContent = item.text;
      return button;
    });
    if (!state.messages.length) {
      (start || empty).querySelector('.ia-prompts')?.replaceChildren(...buttons.slice(0, 4));
      return;
    }
    removeFollowups();
    const row = document.createElement('div');
    row.className = 'ia-followups';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Preguntas sugeridas');
    row.append(...buttons);
    thread.append(row);
    if (nearEnd()) scrollToEnd();
  }

  function appendUser(text, attachment = null) {
    const message = {
      id: `local-${Date.now()}`, role: 'user', content: text,
      status: 'complete', created_at: new Date().toISOString(),
      ...(attachment ? { attachment } : {}),
    };
    state.messages.push(message);
    if (thread.contains(empty)) thread.replaceChildren();
    setEmpty(false);
    thread.append(messageNode(message));
    scrollToEnd();
  }

  // Sol de Power Solar en la punta del texto mientras se genera: los rayos giran
  // como un engranaje y el rayo eléctrico queda quieto (decorativo).
  const SUN_SVG = '<svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">'
    + '<path class="ia-sun-rays" d="M44.7 16.4L50.0 1.0L55.3 16.4ZM62.2 18.3L74.5 7.6L71.4 23.6ZM76.4 28.6L92.4 25.5L81.7 37.8ZM83.6 44.7L99.0 50.0L83.6 55.3ZM81.7 62.2L92.4 74.5L76.4 71.4ZM71.4 76.4L74.5 92.4L62.2 81.7ZM55.3 83.6L50.0 99.0L44.7 83.6ZM37.8 81.7L25.5 92.4L28.6 76.4ZM23.6 71.4L7.6 74.5L18.3 62.2ZM16.4 55.3L1.0 50.0L16.4 44.7ZM18.3 37.8L7.6 25.5L23.6 28.6ZM28.6 23.6L25.5 7.6L37.8 18.3Z"/>'
    + '<circle class="ia-sun-ring" cx="50" cy="50" r="34"/><circle class="ia-sun-core" cx="50" cy="50" r="26"/>'
    + '<path class="ia-sun-bolt" d="M56 27 41 54h10l-5 21 16-29H51l5-19Z"/></svg>';

  function sunCursor() {
    const sun = document.createElement('span');
    sun.className = 'ia-sun';
    sun.setAttribute('aria-hidden', 'true');
    sun.innerHTML = SUN_SVG;
    return sun;
  }

  // Revela el texto ya validado por el servidor de forma suave: avanza a ritmo
  // constante por palabras completas y acelera si el modelo va más rápido, para
  // no quedarse atrás. Sin animación (movimiento reducido, pestaña oculta o un
  // entorno sin requestAnimationFrame) muestra el texto de inmediato.
  function createRevealer(body) {
    const animate = typeof requestAnimationFrame === 'function'
      && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const cursor = sunCursor();
    let target = '';
    let shown = 0;
    let frame = 0;
    let last = 0;
    const waiters = [];
    body.replaceChildren(cursor);
    const hidden = () => typeof document.hidden === 'boolean' && document.hidden;
    const release = () => { if (shown >= target.length) waiters.splice(0).forEach(resolve => resolve()); };
    function insert(text, fresh) {
      if (!text) return;
      const node = fresh ? document.createElement('span') : document.createTextNode(text);
      if (fresh) { node.className = 'ia-word'; node.textContent = text; }
      body.insertBefore(node, cursor);
    }
    function flush() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (!animate) {
        body.textContent = target;
        body.append(cursor);
      } else {
        insert(target.slice(shown), false);
      }
      shown = target.length;
      release();
    }
    function step(now) {
      frame = 0;
      const elapsed = last ? Math.min(now - last, 100) : 16;
      last = now;
      const backlog = target.length - shown;
      if (backlog <= 0) { last = 0; release(); return; }
      const perSecond = Math.max(60, backlog * 3);
      let next = Math.min(target.length, shown + Math.max(1, Math.round(perSecond * elapsed / 1000)));
      const space = target.slice(next).search(/\s/);
      if (space > 0 && space < 20) next += space;
      insert(target.slice(shown, next), true);
      shown = next;
      if (nearEnd()) scrollToEnd();
      frame = requestAnimationFrame(step);
    }
    return {
      push(text) {
        target += text;
        if (!animate || hidden()) { flush(); return; }
        if (!frame) frame = requestAnimationFrame(step);
      },
      finished() {
        if (!animate || hidden() || shown >= target.length) { flush(); return Promise.resolve(); }
        return new Promise(resolve => { waiters.push(resolve); setTimeout(flush, 6000); });
      },
      stop() { if (frame) cancelAnimationFrame(frame); frame = 0; },
    };
  }

  function appendAssistant() {
    const node = messageNode({ id: 'pending', role: 'assistant', content: '', status: 'streaming' });
    const waiting = document.createElement('span');
    waiting.className = 'ia-waiting';
    waiting.setAttribute('role', 'status');
    waiting.setAttribute('aria-label', 'R.E.I.G.E.L. está preparando la respuesta');
    waiting.append(sunCursor());
    node.querySelector('.ia-msg-body').append(waiting);
    // «Respuesta incompleta» describes a saved reply left unfinished, not one being written now.
    node.querySelector('.ia-msg-state').hidden = true;
    thread.append(node);
    scrollToEnd();
    return node;
  }

  // El puntero termina su recorrido al final del texto y se desvanece.
  function retireCursor(body, cursor) {
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still || document.hidden || typeof cursor.addEventListener !== 'function') return;
    const remove = () => cursor.remove();
    cursor.classList.add('ia-sun--leaving');
    body.append(cursor);
    cursor.addEventListener('animationend', event => { if (event.target === cursor) remove(); });
    setTimeout(remove, 700);
  }

  function finalize(node, message) {
    if (!node) return;
    if (!message) {
      node.remove();
      return;
    }
    node.dataset.id = message.id;
    node.classList.remove('ia-msg--streaming');
    const body = node.querySelector('.ia-msg-body');
    const cursor = body.querySelector?.('.ia-sun');
    body.classList.remove('is-streaming');
    fillAssistant(node, body, message.content);
    if (cursor) retireCursor(body, cursor);
    const note = node.querySelector('.ia-msg-state');
    const text = stateNote(message);
    note.hidden = !text;
    if (text) {
      note.textContent = text;
      note.dataset.state = message.status;
    }
    messageTools(node, message);
    const index = state.messages.findIndex(item => item.id === message.id);
    if (index >= 0) state.messages[index] = message;
    else state.messages.push(message);
    syncPinnedTools();
  }

  function applyModel(model) {
    state.modelReady = Boolean(model && model.enabled && model.status === 'available');
    setComposerEnabled(state.modelReady);
    if (state.modelReady) {
      if (state.pendingQuery) autoSendPending();
      return;
    }
    const reasons = {
      disabled: 'La IA local no está activada en este servidor. Puedes consultar el historial guardado.',
      model_missing: `El modelo local ${model?.model || ''} no está instalado en Ollama. El equipo debe instalarlo.`.replace('  ', ' '),
      unavailable: 'Ollama no responde en este equipo. Verifica que esté en ejecución y reintenta la conexión.',
    };
    state.modelMessage = reasons[model?.status] || 'La IA local no está disponible en este momento.';
    showNotice(state.modelMessage, { retry: true });
  }

  function restoreModelNotice() {
    if (!state.modelReady && state.modelMessage && notice.hidden) {
      showNotice(state.modelMessage, { retry: true });
    }
  }

  function applyOwner(data) {
    if (data.owner === 'user') {
      find('ia-owner').textContent = `Historial de ${data.user?.name || 'tu cuenta'}`;
      find('ia-retention').textContent = 'Las conversaciones quedan guardadas en tu cuenta del equipo.';
      setProfile(data.user?.name || 'Tu cuenta', 'Cuenta del equipo', true);
    } else {
      find('ia-owner').textContent = 'Sesión temporal de visitante';
      find('ia-retention').textContent = `Las conversaciones se conservan ${data.retention_days || 7} días desde la última actividad.`;
      setProfile('Sesión temporal', 'Visitante', false);
    }
  }

  // Lo que muestran la fila y la cabecera del menú, y si hay panel y cierre de sesión.
  function setProfile(name, kind, isUser) {
    const fill = (id, value) => { const node = find(id); if (node) node.textContent = value; };
    fill('ia-profile-name', name);
    fill('ia-profile-detail', kind);
    fill('ia-profile-kind', kind);
    find('ia-profile-menu')?.querySelectorAll('[data-owner-only="user"]').forEach(node => { node.hidden = !isUser; });
  }


  async function selectConversation(id) {
    const view = nextView();
    hideNotice();
    try {
      const data = await request(`/api/ia/conversations/${encodeURIComponent(id)}`);
      if (view !== state.view) return;
      state.activeId = data.conversation.id;
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      setAttachment(data.pending_attachment || null);
      upsertConversation(data.conversation);
      renderHistory();
      renderMessages();
      if (isMobile()) setSidebar(false);
      restoreModelNotice();
    } catch (error) {
      if (view === state.view) showNotice(error.message, { retry: true });
    }
  }

  async function newConversation() {
    if (state.streaming) state.controller?.abort();
    const view = nextView();
    hideNotice();
    try {
      const data = await request('/api/ia/conversations', { method: 'POST', body: {} });
      if (view !== state.view) return;
      state.activeId = data.conversation.id;
      state.messages = [];
      setAttachment(data.conversation.pending_attachment || null);
      upsertConversation(data.conversation);
      renderHistory();
      renderMessages();
      if (isMobile()) setSidebar(false);
      if (state.modelReady) input.focus();
      restoreModelNotice();
    } catch (error) {
      if (view === state.view) showNotice(error.message, { retry: true });
    }
  }

  function dispatchBlock(block, handlers) {
    let event = 'message';
    const data = [];
    block.split(/\r?\n/).forEach(line => {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^\s/, ''));
    });
    if (!data.length) return;
    let parsed;
    try { parsed = JSON.parse(data.join('\n')); } catch { return; }
    if (typeof handlers[event] === 'function') handlers[event](parsed);
  }

  async function stream(path, body, handlers) {
    const controller = new AbortController();
    state.controller = controller;
    let response;
    try {
      response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('No hay conexión con el servidor.');
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      const error = new Error(typeof data.detail === 'string' ? data.detail : 'No se pudo iniciar la respuesta.');
      error.status = response.status;
      throw error;
    }
    if (!response.body) throw new Error('El navegador no puede leer la respuesta en partes.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    const settle = handlers => {
      const wrapped = {};
      Object.entries(handlers).forEach(([name, callback]) => {
        wrapped[name] = data => {
          if (name === 'done' || name === 'replace' || name === 'error') finished = true;
          callback(data);
        };
      });
      return wrapped;
    };
    const safe = settle(handlers);
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let match = buffer.match(/\r?\n\r?\n/);
      while (match && match.index !== undefined) {
        dispatchBlock(buffer.slice(0, match.index), safe);
        buffer = buffer.slice(match.index + match[0].length);
        match = buffer.match(/\r?\n\r?\n/);
      }
    }
    if (!finished) throw new Error('La conexión se interrumpió antes de completar la respuesta.');
  }

  function isAbort(error) {
    return error && (error.name === 'AbortError' || error.code === 20);
  }

  async function send() {
    if (state.sending) return;
    state.sending = true;
    try {
      await sendNow();
    } finally {
      state.sending = false;
    }
  }

  async function sendNow() {
    // A document can be sent without a question: it then asks for a summary.
    const value = input.value.trim() || (state.attachment ? 'Explícame el documento adjunto.' : '');
    if (!value || state.streaming || !state.modelReady || state.uploading) return;
    hideNotice();
    if (!state.activeId) {
      const creating = nextView();
      try {
        const created = await request('/api/ia/conversations', { method: 'POST', body: {} });
        // The visitor opened another conversation meanwhile: keep the text in the field.
        if (creating !== state.view) return;
        state.activeId = created.conversation.id;
        state.messages = [];
        upsertConversation(created.conversation);
        renderHistory();
      } catch (error) {
        showNotice(error.message, { retry: true });
        return;
      }
    }
    input.value = '';
    resizeInput();
    removeFollowups();
    const attachment = state.attachment;
    setAttachment(null);
    appendUser(value, attachment);
    const pending = appendAssistant();
    let content = '';
    let reveal = null;
    // This reply belongs to the conversation visible now. If the visitor opens
    // another one, the server still stores the reply, but it no longer touches
    // the visible thread, its messages or its notices.
    const view = state.view;
    const conversationId = state.activeId;
    const visible = () => view === state.view;
    setStreaming(true);
    try {
      const body = attachment ? { text: value, attachment_id: attachment.id } : { text: value };
      await stream(`/api/ia/conversations/${encodeURIComponent(conversationId)}/messages`, body, {
        meta: data => {
          pending.dataset.id = data.assistant_id;
          upsertConversation(data.conversation);
          renderHistory();
        },
        delta: data => {
          if (!visible()) return;
          if (!reveal) reveal = createRevealer(pending.querySelector('.ia-msg-body'));
          content += data.text;
          reveal.push(data.text);
          if (nearEnd()) scrollToEnd();
        },
        done: async data => {
          upsertConversation(data.conversation);
          renderHistory();
          if (!visible()) return;
          // The last words finish appearing before the message settles.
          if (reveal) await reveal.finished();
          if (visible()) {
            finalize(pending, data.assistant);
            loadSuggestions();
          }
        },
        replace: data => {
          if (!visible()) return;
          reveal?.stop();
          finalize(pending, data.assistant);
          showNotice(data.detail);
        },
        error: data => {
          if (!visible()) return;
          reveal?.stop();
          if (data.assistant) finalize(pending, data.assistant);
          else {
            pending.remove();
            input.value = value;
            resizeInput();
          }
          showNotice(data.detail, { retry: true });
        },
      });
    } catch (error) {
      reveal?.stop();
      if (!visible()) {
        // Stopped because the visitor left this conversation; nothing to show.
      } else if (isAbort(error)) {
        if (pending.dataset.id !== 'pending') {
          finalize(pending, {
            id: pending.dataset.id, role: 'assistant', content, status: 'stopped',
          });
        } else {
          pending.remove();
        }
        showNotice(content ? 'Respuesta detenida.' : 'Respuesta detenida antes de empezar.');
      } else {
        if (content) {
          finalize(pending, {
            id: pending.dataset.id, role: 'assistant', content, status: 'error',
          });
        } else {
          pending.remove();
          input.value = value;
          resizeInput();
          // Not sent: the document stays attached unless the server says it is gone.
          if (attachment && error.status !== 409 && visible()) setAttachment(attachment);
        }
        showNotice(error.message, { retry: true });
      }
    } finally {
      state.controller = null;
      setStreaming(false);
    }
  }

  // Como en un chat: con una línea, todo va en la píldora; cuando el texto ya no cabe,
  // el texto ocupa la fila de arriba y «+» y enviar bajan a la de abajo.
  function composerShouldBeTall(wasTall, overflows, value) {
    // Pegajoso (decisión del titular): una vez en dos filas, se queda así hasta que
    // la caja se vacía. Así el ancho extra de la fila de arriba no la devuelve a una.
    return wasTall ? value !== '' : overflows;
  }

  // Alto de una sola línea según el estilo vigente: en móvil la caja tiene un mínimo
  // de 44 px (objetivo táctil) y un umbral fijo la daba por desbordada estando vacía.
  function oneLineHeight() {
    if (typeof getComputedStyle !== 'function') return 36;
    const style = getComputedStyle(input);
    const px = value => parseFloat(value) || 0;
    const line = px(style.lineHeight) || 22;
    return Math.max(px(style.minHeight), line + px(style.paddingTop) + px(style.paddingBottom));
  }

  function resizeInput() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
    // La barra de desplazamiento solo aparece al llegar al tope; antes, medio píxel
    // de redondeo la dibujaba en una caja de una sola línea.
    input.style.overflowY = input.scrollHeight > 180 ? 'auto' : 'hidden';
    const tall = composerShouldBeTall(form.classList.contains('is-tall'), input.scrollHeight > oneLineHeight() + 1, input.value);
    if (tall !== form.classList.contains('is-tall')) {
      form.classList.toggle('is-tall', tall);
      // El ancho del texto cambia al pasar de fila; se mide otra vez con el nuevo.
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
    }
    const length = input.value.length;
    counter.hidden = length < 3500;
    counter.textContent = `${length}/4000`;
  }

  const menu = find('ia-actions-menu');
  const plus = find('ia-plus');
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let menuTimer = null;

  // Menu items stay focusable when unavailable (aria-disabled), as the ARIA menu
  // pattern recommends, so arrow keys reach them and screen readers announce them.
  const isOff = item => item.classList.contains('is-off') || item.getAttribute?.('aria-disabled') === 'true' || item.disabled === true;
  // A hidden item leaves the arrow-key cycle too: .focus() on it would do nothing.
  const menuItems = () => (menu.querySelectorAll ? [...menu.querySelectorAll('[role="menuitem"]')].filter(item => !item.hidden) : []);

  // Al estilo de un chat, una opción que no sirve ahora puede desaparecer en vez de
  // quedarse en gris. Las de este conjunto se ocultan mientras están desactivadas;
  // las demás siguen visibles en gris (y enfocables, con aria-disabled).
  // «Adjuntar documento» se queda en gris: su desactivación no es obvia y verla
  // dice que la función existe.
  const HIDE_WHEN_OFF = new Set(['ia-actions-stop', 'ia-actions-copy', 'ia-actions-pdf', 'ia-actions-txt']);

  const setOff = (id, off) => {
    const item = find(id);
    if (!item) return;
    if (off) item.setAttribute('aria-disabled', 'true');
    else item.removeAttribute?.('aria-disabled');
    if (HIDE_WHEN_OFF.has(id)) {
      item.hidden = off;
      // A group whose items are all hidden would leave an empty separator behind.
      const group = item.closest?.('.ia-actions-group');
      if (group) group.hidden = ![...group.querySelectorAll('[role="menuitem"]')].some(each => !each.hidden);
    }
  };
  const lastReply = () => [...state.messages].reverse().find(item => item.role === 'assistant' && item.content);
  const exportable = () => state.messages.filter(item => typeof item.content === 'string' && item.content.trim());

  function syncMenu() {
    setOff('ia-actions-copy', !lastReply());
    setOff('ia-actions-stop', !state.streaming);
    const off = !exportable().length || state.streaming;
    setOff('ia-actions-pdf', off);
    setOff('ia-actions-txt', off);
  }

  function focusItem(index) {
    const items = menuItems();
    if (!items.length) return;
    items[((index % items.length) + items.length) % items.length].focus();
  }

  function placeMenu() {
    // Keep the whole panel on screen. With the composer at the bottom it opens upward,
    // so it fits the space above; with the composer centred (is-empty) it opens below
    // the box (ia.css puts its top 74 px into the shell), so it fits the space below.
    const shellBox = menu.parentElement?.getBoundingClientRect?.();
    if (!shellBox) return;
    const below = main?.classList.contains('is-empty');
    const room = below ? window.innerHeight - shellBox.top - 74 - 16 : shellBox.top - 16;
    menu.style.maxHeight = `${Math.max(180, Math.min(640, Math.floor(room)))}px`;
  }

  function setMenu(open, { focus = null, restore = false } = {}) {
    clearTimeout(menuTimer);
    plus.setAttribute('aria-expanded', String(open));
    if (open) {
      syncMenu();
      menu.hidden = false;
      placeMenu();
      // Read layout once so the transition starts from the closed state.
      void menu.offsetWidth;
      menu.classList.add('is-open');
      if (focus === 'first') focusItem(0);
      else if (focus === 'last') focusItem(-1);
      return;
    }
    if (menu.hidden) return;
    menu.classList.remove('is-open');
    if (reducedMotion()) menu.hidden = true;
    else menuTimer = setTimeout(() => { menu.hidden = true; }, 160);
    if (restore) plus.focus();
  }

  async function copyLastReply() {
    const last = lastReply();
    if (!last) return;
    try {
      await navigator.clipboard.writeText(last.content);
      showNotice('Respuesta copiada al portapapeles.');
    } catch {
      showNotice('No pudimos copiar la respuesta. Selecciona el texto y cópialo manualmente.');
    }
  }

  // --- Descargar conversación: only in the browser (no server call, no dependency).
  // Text goes into a Blob or through textContent; nothing is parsed as HTML.
  const EXPORT_DATE = new Intl.DateTimeFormat('es-PR', {
    timeZone: 'America/Puerto_Rico', dateStyle: 'long', timeStyle: 'short',
  });
  const FILE_DATE = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Puerto_Rico', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const DISCLAIMER = 'R.E.I.G.E.L. usa un modelo de lenguaje local y puede equivocarse. Confirma los datos importantes con el equipo.';
  // Control characters (except tab and line breaks) never reach the file.
  // eslint-disable-next-line no-control-regex
  const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
  const cleanText = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(CONTROL, '');
  const activeTitle = () => {
    const item = state.conversations.find(conv => conv.id === state.activeId);
    return cleanText(item?.title || 'Nueva conversación').replace(/\s+/g, ' ').trim() || 'Nueva conversación';
  };
  const exportStamp = now => `${EXPORT_DATE.format(now)} (hora de Puerto Rico)`;

  function conversationText(now) {
    const lines = [
      'Power Solar · R.E.I.G.E.L. · Conversación con IA',
      `Conversación: ${activeTitle()}`,
      `Exportada: ${exportStamp(now)}`,
      '',
    ];
    exportable().forEach(message => {
      lines.push(message.role === 'user' ? 'Tú:' : 'R.E.I.G.E.L.:');
      if (message.attachment?.name) lines.push(`[Documento adjunto: ${cleanText(message.attachment.name).trim()}]`);
      if (message.role === 'user') {
        lines.push(cleanText(message.content).trim());
      } else {
        // Las marcas de tarjeta no son texto: se exportan como su título.
        const { text, ids } = splitCards(message.content);
        lines.push(cleanText(text).trim());
        ids.map(id => state.cards.get(id)).filter(Boolean)
          .forEach(card => lines.push(`[Tarjeta: ${cleanText(card.title).trim()}]`));
      }
      const note = stateNote(message);
      if (note) lines.push(`(${note})`);
      lines.push('');
    });
    lines.push('—', DISCLAIMER, '');
    return lines.join('\n').replace(/\n/g, '\r\n');
  }

  function downloadText() {
    if (!exportable().length || state.streaming) return;
    const now = new Date();
    const blob = new Blob(['\ufeff', conversationText(now)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reigel-conversacion-${FILE_DATE.format(now)}.txt`;
    link.rel = 'noopener';
    link.hidden = true;
    document.body?.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showNotice('Conversación descargada como texto.');
  }

  function fillPrintHead() {
    const title = find('ia-print-title');
    const date = find('ia-print-date');
    if (title) title.textContent = activeTitle();
    if (date) date.textContent = `Exportada: ${exportStamp(new Date())}`;
  }

  function printConversation() {
    if (!exportable().length || state.streaming) return;
    fillPrintHead();
    if (typeof print === 'function') print();
  }

  // --- Orientación energética: herramienta determinista -----------------------
  // El modelo no puede dar cifras (los validadores las rechazan), pero el servidor
  // SÍ: `/api/ia/orientacion` corre energy.py, que hace aritmética honesta con el
  // consumo declarado y marca en `missing` lo que solo la evaluación determina.
  // Aquí se abre el formulario, se envía y se pinta el resultado.
  function openOrientacion() {
    const dialog = find('ia-orientacion');
    if (!dialog?.showModal) return;
    const result = find('ia-orient-result');
    const error = find('ia-orient-error');
    if (result) { result.hidden = true; result.replaceChildren(); }
    if (error) { error.hidden = true; error.textContent = ''; }
    find('ia-orient-form')?.reset?.();
    try { dialog.showModal(); } catch { return; }
    find('ia-orient-kwh')?.focus();
  }

  async function submitOrientacion(event) {
    event.preventDefault();
    const error = find('ia-orient-error');
    const result = find('ia-orient-result');
    const submit = find('ia-orient-submit');
    const kwh = parseFloat(find('ia-orient-kwh')?.value);
    const showError = message => { if (error) { error.textContent = message; error.hidden = false; } };
    if (!isFinite(kwh) || kwh < 0) { showError('Escribe tu consumo mensual en kWh.'); return; }
    if (submit) submit.disabled = true;
    if (error) error.hidden = true;
    try {
      const response = await fetch('/api/ia/orientacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthly_kwh: kwh }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || typeof data !== 'object') {
        showError(String((data && data.detail) || 'No pudimos calcular la orientación. Inténtalo de nuevo.').slice(0, 200));
        return;
      }
      if (result) {
        result.replaceChildren();
        renderOrientacion(data, result);
        result.hidden = false;
      }
    } catch {
      showError('No pudimos conectar. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  function renderOrientacion(data, el) {
    // TODO(human): construir la tarjeta de resultado dentro de `el` a partir de `data`.
    //
    // `data` (ya calculado por energy.py en el servidor, NO inventado) trae:
    //   data.results = { monthly_kwh, annual_kwh, system_kw, system_watts,
    //       annual_production_kwh, coverage_percent, required_system_kw,
    //       required_panel_count }  — varios pueden venir en null.
    //   data.assumptions = [string]  (p. ej. «Consumo anual = mensual × 12…»)
    //   data.missing     = [string]  (lo que NO se puede deducir sin la evaluación)
    //   data.limitations = [string]  (incluye «no constituye una cotización»)
    //   data.review_required = true
    //
    // Decisión tuya (la voz de Power Solar hacia tu cliente): qué mostrar y cómo
    // enmarcarlo con honestidad — lo que el consumo declarado implica (el consumo
    // anual), lo que determina la evaluación (los `missing`), los límites, y un cierre
    // que invite a «Citas y equipo» (href="/chat"). Aquí el código SÍ puede mostrar
    // las cifras de `results`, porque son deterministas, pero nunca prometas ahorro,
    // precio, producción garantizada ni cobertura inventada.
    //
    // Seguridad: crea nodos y usa textContent/append; NO uses innerHTML con texto que
    // venga del servidor, para no inyectar HTML.
  }

  function runMenuAction(action) {
    if (action === 'new') newConversation();
    else if (action === 'stop') state.controller?.abort();
    else if (action === 'copy') copyLastReply();
    else if (action === 'export-txt') downloadText();
    else if (action === 'export-pdf') printConversation();
    else if (action === 'files') openFilePicker();
    else if (action === 'orientacion') openOrientacion();
  }

  function onMenuKey(event) {
    const items = menuItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Tab') { setMenu(false); return; }
    if ((event.key === ' ' || event.key === 'Enter') && index >= 0) {
      const item = items[index];
      if (isOff(item)) { event.preventDefault(); return; }
      if (event.key === ' ' && item.tagName === 'A') { event.preventDefault(); item.click(); }
      return;
    }
    const keys = {
      ArrowDown: () => focusItem(index + 1),
      ArrowUp: () => focusItem(index < 0 ? -1 : index - 1),
      Home: () => focusItem(0),
      End: () => focusItem(-1),
      Escape: () => setMenu(false, { restore: true }),
    };
    if (!keys[event.key]) return;
    event.preventDefault();
    event.stopPropagation?.();
    keys[event.key]();
  }

  // --- Adjuntar documento: PDF, .txt or .md, read on the server (text only) ---
  const FORMATS = /\.(pdf|txt|md)$/i;
  const sizeLabel = bytes => {
    const number = new Intl.NumberFormat('es-PR', { maximumFractionDigits: 1 });
    return bytes >= 1024 * 1024 ? `${number.format(bytes / (1024 * 1024))} MB` : `${number.format(Math.max(1, bytes / 1024))} KB`;
  };
  const pagesLabel = pages => (pages ? `${pages} ${pages === 1 ? 'página' : 'páginas'}` : '');
  const charsLabel = chars => new Intl.NumberFormat('es-PR').format(chars);

  function fileBadge(item) {
    const badge = document.createElement('p');
    badge.className = 'ia-msg-file';
    const label = document.createElement('span');
    label.textContent = `Documento adjunto: ${item.name}`;
    badge.append(label);
    const details = [item.pages ? pagesLabel(item.pages) : '', item.truncated ? 'leído en parte' : ''].filter(Boolean);
    if (details.length) {
      const small = document.createElement('small');
      small.textContent = details.join(' · ');
      badge.append(small);
    }
    return badge;
  }

  function attachmentDescription(limits) {
    if (!limits) return 'No disponible en este momento';
    return `PDF, .txt o .md · hasta ${sizeLabel(limits.max_bytes)} y ${limits.max_pages} páginas`;
  }

  function renderAttachment() {
    const tray = find('ia-attach-tray');
    const available = Boolean(state.attachLimits);
    setOff('ia-actions-files', !available || Boolean(state.uploading) || state.streaming);
    const description = find('ia-actions-files-desc');
    if (description) description.textContent = attachmentDescription(state.attachLimits);
    if (!tray) return;
    const chip = find('ia-attach-chip');
    const error = find('ia-attach-error');
    const name = find('ia-attach-name');
    const meta = find('ia-attach-meta');
    const remove = find('ia-attach-remove');
    const item = state.uploading || state.attachment;
    tray.hidden = !(item || state.attachError || tray.dataset.open === 'true');
    if (chip) {
      chip.hidden = !item;
      chip.classList.toggle('is-busy', Boolean(state.uploading));
      chip.setAttribute('aria-busy', String(Boolean(state.uploading)));
    }
    if (item && name && meta) {
      name.textContent = item.name;
      if (state.uploading) {
        meta.textContent = `${sizeLabel(item.size_bytes)} · leyendo el documento…`;
      } else {
        const parts = [sizeLabel(item.size_bytes), pagesLabel(item.pages)];
        if (item.truncated) parts.push(`se usarán los primeros ${charsLabel(item.chars)} caracteres`);
        meta.textContent = parts.filter(Boolean).join(' · ');
      }
    }
    if (remove) {
      remove.hidden = Boolean(state.uploading);
      if (item) remove.setAttribute('aria-label', `Quitar el documento ${item.name}`);
    }
    if (error) {
      error.hidden = !state.attachError;
      error.textContent = state.attachError;
    }
    // A document alone is enough to send.
    input.required = !state.attachment;
  }

  function setAttachment(item, { error = '' } = {}) {
    state.attachment = item;
    state.attachError = error;
    if (!item && !error) {
      const tray = find('ia-attach-tray');
      if (tray) tray.dataset.open = 'false';
    }
    renderAttachment();
  }

  function applyAttachLimits(limits) {
    state.attachLimits = limits && typeof limits.max_bytes === 'number' ? limits : null;
    const picker = find('ia-file');
    if (picker) picker.disabled = !state.attachLimits;
    renderAttachment();
  }

  function openFilePicker() {
    const picker = find('ia-file');
    if (!picker || !state.attachLimits || state.uploading || state.streaming) return;
    const tray = find('ia-attach-tray');
    if (tray) tray.dataset.open = 'true';
    state.attachError = '';
    renderAttachment();
    picker.value = '';
    picker.click();
  }

  async function ensureConversation() {
    if (state.activeId) return state.activeId;
    const creating = nextView();
    const created = await request('/api/ia/conversations', { method: 'POST', body: {} });
    if (creating !== state.view) return null;
    state.activeId = created.conversation.id;
    upsertConversation(created.conversation);
    renderHistory();
    return state.activeId;
  }

  async function uploadFile(file) {
    const limits = state.attachLimits;
    if (!file || !limits) return;
    if (!FORMATS.test(file.name)) {
      setAttachment(state.attachment, { error: 'Formato no admitido. Adjunta un PDF, un .txt o un .md.' });
      return;
    }
    if (file.size > limits.max_bytes) {
      setAttachment(state.attachment, { error: `El archivo supera el máximo de ${sizeLabel(limits.max_bytes)}.` });
      return;
    }
    if (!file.size) {
      setAttachment(state.attachment, { error: 'El archivo está vacío.' });
      return;
    }
    state.attachError = '';
    state.uploading = { name: file.name, size_bytes: file.size };
    renderAttachment();
    const view = state.view;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const conversationId = await ensureConversation();
      if (!conversationId) return;
      const response = await fetch(`/api/ia/conversations/${encodeURIComponent(conversationId)}/attachments`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/octet-stream', 'X-Attachment-Name': encodeURIComponent(file.name) },
        body: file,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'No pudimos adjuntar el documento.');
      state.uploading = null;
      if (view === state.view && conversationId === state.activeId) {
        setAttachment(data.attachment);
        showNotice(`Documento listo: ${data.attachment.name}. Escribe tu pregunta o envía para que lo explique.`);
        input.focus();
      }
    } catch (error) {
      state.uploading = null;
      const message = error.name === 'AbortError' ? 'La carga tardó demasiado. Inténtalo de nuevo.'
        : error instanceof TypeError ? 'No hay conexión con el servidor.' : error.message;
      if (view === state.view) setAttachment(state.attachment, { error: message });
    } finally {
      clearTimeout(timer);
      state.uploading = null;
      renderAttachment();
    }
  }

  async function removeAttachment() {
    const item = state.attachment;
    const conversationId = state.activeId;
    setAttachment(null);
    input.focus();
    if (!item || !conversationId) return;
    try {
      await request(`/api/ia/conversations/${encodeURIComponent(conversationId)}/attachments/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      showNotice('Documento quitado.');
    } catch {
      // Already gone (sent, expired or replaced): nothing else to do.
    }
  }

  // --- Ajustes al estilo de un chat (6 dic 2026, a petición del titular) --------
  // Ventana con pestañas a la izquierda: General (tema), Datos (historial, descargas
  // y «Eliminar todas»), Acerca de (aviso y Citas y equipo). Se abre desde la fila
  // de perfil del pie del menú lateral. El tema escribe la misma clave que theme.js;
  // «Sistema» la borra y theme.js vuelve a seguir al dispositivo.
  const settingsDialog = find('ia-settings');
  const THEME_KEY = 'reigel-theme';

  function storedTheme() {
    try {
      const value = localStorage.getItem(THEME_KEY);
      return value === 'dark' || value === 'light' ? value : 'system';
    } catch {
      return 'system';
    }
  }

  function chooseTheme(choice) {
    const systemDark = globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const theme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
    try {
      if (choice === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, choice);
    } catch { /* Sin almacenamiento: vale para esta visita. */ }
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('.ui-theme-switch__checkbox').forEach(box => { box.checked = theme === 'dark'; });
  }

  function settingsTabs() {
    return [...(find('ia-settings-tabs')?.querySelectorAll('[role="tab"]') || [])];
  }

  function showSettingsTab(tab, { focus = false } = {}) {
    settingsTabs().forEach(other => {
      const on = other === tab;
      other.setAttribute('aria-selected', String(on));
      other.tabIndex = on ? 0 : -1;
      const panel = find(other.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    });
    if (focus) tab.focus();
  }

  // Flechas, Inicio y Fin entre pestañas; la pestaña enfocada se muestra.
  function onSettingsTabKey(event) {
    const tabs = settingsTabs();
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const moves = { ArrowDown: index + 1, ArrowRight: index + 1, ArrowUp: index - 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    showSettingsTab(tabs[(moves[event.key] + tabs.length) % tabs.length], { focus: true });
  }

  function resetClearRow() {
    const actions = find('ia-settings-clear-actions');
    const clear = smallButton('Eliminar todas', 'ia-settings-button is-danger', confirmClearAll);
    clear.id = 'ia-settings-clear';
    clear.disabled = !state.conversations.length;
    actions?.replaceChildren(clear);
    const label = find('ia-settings-clear-row')?.querySelector('.ia-settings-label');
    if (label) label.textContent = 'Eliminar todas las conversaciones';
  }

  function confirmClearAll() {
    const count = state.conversations.length;
    const label = find('ia-settings-clear-row')?.querySelector('.ia-settings-label');
    if (label) {
      label.textContent = count === 1
        ? '¿Eliminar tu conversación? No se puede deshacer.'
        : `¿Eliminar tus ${count} conversaciones? No se puede deshacer.`;
    }
    const yes = smallButton('Eliminar todas', 'ia-settings-button is-danger', clearAll);
    const no = smallButton('Cancelar', 'ia-settings-button', () => {
      resetClearRow();
      find('ia-settings-clear')?.focus();
    });
    find('ia-settings-clear-actions')?.replaceChildren(no, yes);
    no.focus();
  }

  async function clearAll() {
    const status = find('ia-settings-status');
    let result;
    try {
      result = await request('/api/ia/conversations', { method: 'DELETE' });
      const data = await request('/api/ia/conversations');
      state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
    } catch (error) {
      resetClearRow();
      if (status) status.textContent = error.message;
      return;
    }
    if (!state.conversations.some(item => item.id === state.activeId)) {
      nextView();
      state.activeId = null;
      state.messages = [];
      renderMessages();
    }
    renderHistory();
    resetClearRow();
    if (status) {
      status.textContent = result.kept
        ? 'Se eliminaron tus conversaciones, salvo la que todavía está respondiendo.'
        : 'Se eliminaron todas tus conversaciones.';
    }
    // Sin nada que borrar el botón queda desactivado y no recibe el foco.
    const again = find('ia-settings-clear');
    (again && !again.disabled ? again : find('ia-tab-data'))?.focus();
  }

  function openSettings(tabId = '') {
    if (!settingsDialog?.showModal || settingsDialog.open) return;
    const choice = find('ia-theme-choice');
    if (choice) choice.value = storedTheme();
    const retention = find('ia-settings-retention');
    if (retention) retention.textContent = find('ia-retention')?.textContent || retention.textContent;
    const nothing = !exportable().length || state.streaming;
    ['ia-settings-pdf', 'ia-settings-txt'].forEach(id => { const button = find(id); if (button) button.disabled = nothing; });
    const status = find('ia-settings-status');
    if (status) status.textContent = '';
    resetClearRow();
    const first = find(tabId) || settingsTabs()[0];
    showSettingsTab(first);
    try { settingsDialog.showModal(); } catch { return; }
    first?.focus();
  }

  function closeSettings() {
    if (settingsDialog?.open) settingsDialog.close();
  }

  function bindSettings() {
    find('ia-settings-close')?.addEventListener('click', closeSettings);
    settingsDialog?.addEventListener('click', event => {
      if (event.target === settingsDialog) closeSettings();
    });
    settingsTabs().forEach(tab => {
      tab.addEventListener('click', () => showSettingsTab(tab));
      tab.addEventListener('keydown', onSettingsTabKey);
    });
    find('ia-theme-choice')?.addEventListener('change', event => chooseTheme(event.target.value));
    find('ia-settings-txt')?.addEventListener('click', () => { closeSettings(); downloadText(); });
    find('ia-settings-pdf')?.addEventListener('click', () => { closeSettings(); printConversation(); });
  }

  // --- Menú del perfil al estilo de un chat (6 dic 2026, a petición del titular) ---
  // La fila de perfil del pie lateral abre un menú encima de ella: quién eres,
  // Ajustes, Citas y equipo y Acerca de; con cuenta del equipo, además, el panel y
  // «Cerrar sesión» (la misma ruta que usa /app). Un visitante no tiene sesión que
  // cerrar: su historial se va solo al vencer.
  const profileButton = find('ia-settings-open');
  const profileMenu = find('ia-profile-menu');

  function profileItems() {
    return [...(profileMenu?.querySelectorAll('.ia-profile-item') || [])].filter(item => !item.hidden);
  }

  function placeProfileMenu() {
    const box = profileButton.getBoundingClientRect();
    profileMenu.style.left = '0px';
    profileMenu.style.top = '0px';
    const origin = profileMenu.getBoundingClientRect();
    const width = Math.max(240, box.width);
    const top = Math.max(8, box.top - profileMenu.offsetHeight - 6);
    profileMenu.style.width = `${Math.round(width)}px`;
    profileMenu.style.left = `${Math.round(box.left - origin.left)}px`;
    profileMenu.style.top = `${Math.round(top - origin.top)}px`;
  }

  const outsideProfile = event => {
    if (!profileMenu.contains(event.target) && !profileButton.contains(event.target)) setProfileMenu(false);
  };

  function setProfileMenu(open, { restore = false } = {}) {
    if (!profileMenu || !profileButton) return;
    profileButton.setAttribute('aria-expanded', String(open));
    if (open) {
      profileMenu.hidden = false;
      placeProfileMenu();
      document.addEventListener('pointerdown', outsideProfile, true);
      profileItems()[0]?.focus();
      return;
    }
    profileMenu.hidden = true;
    document.removeEventListener('pointerdown', outsideProfile, true);
    if (restore) profileButton.focus();
  }

  function onProfileKey(event) {
    const items = profileItems();
    const index = items.indexOf(document.activeElement);
    if (event.key === 'Tab') { setProfileMenu(false); return; }
    if (event.key === ' ' && items[index]?.tagName === 'A') { event.preventDefault(); items[index].click(); return; }
    const moves = {
      ArrowDown: () => items[(index + 1) % items.length]?.focus(),
      ArrowUp: () => items[(index - 1 + items.length) % items.length]?.focus(),
      Home: () => items[0]?.focus(),
      End: () => items[items.length - 1]?.focus(),
      Escape: () => setProfileMenu(false, { restore: true }),
    };
    if (!moves[event.key]) return;
    event.preventDefault();
    event.stopPropagation?.();
    moves[event.key]();
  }

  async function signOut() {
    try {
      await request('/api/auth/logout', { method: 'POST', body: {} });
    } catch (error) {
      showNotice(error.message);
      return;
    }
    location.reload();
  }

  function onProfilePick(event) {
    const item = event.target.closest?.('.ia-profile-item');
    if (!item) return;
    const action = item.dataset.profile;
    if (action === 'team' || action === 'app') { setProfileMenu(false); return; }
    event.preventDefault?.();
    setProfileMenu(false);
    if (action === 'settings') openSettings();
    else if (action === 'about') openSettings('ia-tab-about');
    else if (action === 'logout') signOut();
  }

  function bindProfile() {
    profileButton?.addEventListener('click', () => setProfileMenu(profileMenu.hidden));
    profileMenu?.addEventListener('keydown', onProfileKey);
    profileMenu?.addEventListener('click', onProfilePick);
    profileButton?.addEventListener('keydown', event => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        setProfileMenu(true);
      }
    });
    globalThis.addEventListener?.('resize', () => setProfileMenu(false));
  }

  function bindEvents() {
    bindSettings();
    bindProfile();
    find('ia-new').addEventListener('click', newConversation);
    find('ia-search-open')?.addEventListener('click', openSearch);
    find('ia-search-close')?.addEventListener('click', closeSearch);
    searchField?.addEventListener('input', event => {
      clearTimeout(searchTimer);
      const value = event.target.value;
      searchTimer = setTimeout(() => runSearch(value), 250);
    });
    searchDialog?.addEventListener('keydown', onSearchKey);
    // Un clic en el fondo oscuro (fuera del panel) cierra, como Escape.
    searchDialog?.addEventListener('click', event => {
      if (event.target === searchDialog) closeSearch();
    });
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key?.toLowerCase() === 'k') {
        event.preventDefault();
        if (searchDialog?.open) closeSearch();
        else openSearch();
      }
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (state.streaming) state.controller?.abort();
      else send();
    });
    input.addEventListener('input', resizeInput);
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (state.streaming) state.controller?.abort();
        else send();
      }
    });
    const usePrompt = event => {
      const prompt = event.target.closest('[data-ia-prompt]');
      if (prompt) {
        input.value = prompt.dataset.iaPrompt;
        resizeInput();
        // A suggestion is a complete question: it is sent right away. While a reply is
        // being written or the model is unavailable, it stays in the field instead.
        if (!state.streaming && state.modelReady) send();
        else input.focus();
      }
    };
    thread.addEventListener('click', usePrompt);
    start?.addEventListener('click', usePrompt);
    // A pointer click opens the menu without moving focus; Enter, Space or the
    // arrow keys on «+» open it with the first (or last) item focused.
    plus.addEventListener('click', event => {
      const open = plus.getAttribute('aria-expanded') !== 'true';
      setMenu(open, { focus: open && event.detail === 0 ? 'first' : null });
    });
    plus.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      setMenu(true, { focus: event.key === 'ArrowUp' ? 'last' : 'first' });
    });
    menu.addEventListener('keydown', onMenuKey);
    menu.addEventListener('click', event => {
      const item = event.target.closest('[role="menuitem"], [data-ia-menu]');
      if (!item) return;
      if (isOff(item)) {
        event.preventDefault?.();
        return;
      }
      const action = item.dataset.iaMenu;
      setMenu(false);
      if (action) {
        input.focus();
        runMenuAction(action);
      }
    });
    document.addEventListener('click', event => {
      if (!menu.hidden && !event.target.closest('#ia-actions-menu') && !event.target.closest('#ia-plus')) setMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !menu.hidden) setMenu(false, { restore: true });
    });
    find('ia-orient-form')?.addEventListener('submit', submitOrientacion);
    find('ia-orient-close')?.addEventListener('click', () => find('ia-orientacion')?.close());
    find('ia-file')?.addEventListener('change', event => uploadFile(event.target.files?.[0]));
    find('ia-attach-remove')?.addEventListener('click', removeAttachment);
    // Ctrl+P also prints the conversation with its header.
    globalThis.addEventListener?.('beforeprint', fillPrintHead);
  }

  // Decides whether a question that arrived in the address (?q=) may be sent without
  // the visitor pressing Enviar. The site's topic buttons use this route, but anyone
  // can also build a link /ia?q=… and send it to someone. Regla del titular: solo con
  // una autorización de un solo uso que el clic en un botón del sitio deja en
  // sessionStorage (misma pestaña), para la misma pregunta y con menos de 30 s.
  // No es autenticación; evita que un enlace externo hable en nombre del visitante.
  function shouldAutoSend(query) {
    if (!state.modelReady || state.streaming || typeof query !== 'string' || !query.trim()) {
      return false;
    }
    const key = 'ia:autosend';
    try {
      const saved = sessionStorage.getItem(key);
      // Autorización de un solo uso.
      sessionStorage.removeItem(key);
      if (!saved) return false;
      const data = JSON.parse(saved);
      const elapsed = Date.now() - data.timestamp;
      return data.pregunta === query && Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 30000;
    } catch {
      return false;
    }
  }

  // Las direcciones del sitio de presentación (retirado el 6 dic 2026) redirigen aquí
  // con ?tarjeta=<id>. Solo se acepta un id del catálogo; cualquier otro valor se ignora.
  // Se abre una conversación en blanco con esa tarjeta arriba, en vez de la última.
  function openRequestedCard() {
    let id = null;
    try {
      const url = new URL(location.href);
      id = url.searchParams.get('tarjeta');
      if (!id) return false;
      url.searchParams.delete('tarjeta');
      history.replaceState(null, '', url.pathname + (url.search ? url.search : ''));
    } catch { return false; }
    const card = state.cards.get(id);
    if (!card) return false;
    state.activeId = null;
    state.messages = [];
    renderMessages();
    renderHistory();
    // La tarjeta pedida ocupa el lugar del saludo: la caja ya va abajo.
    setEmpty(false);
    empty.hidden = true;
    const opened = document.createElement('section');
    opened.className = 'ia-opened';
    opened.setAttribute('aria-label', card.title);
    const lead = document.createElement('p');
    lead.className = 'ia-opened-lead';
    lead.textContent = 'Esto es lo que buscabas. Pregúntame lo que quieras sobre ello.';
    const row = document.createElement('div');
    row.className = 'ia-cards';
    row.setAttribute('role', 'list');
    row.append(cardNode(card));
    opened.append(lead, row);
    thread.prepend(opened);
    return true;
  }

  function prefill() {
    const query = new URLSearchParams(location.search).get('q');
    if (!query) return;
    input.value = query.slice(0, 4000);
    resizeInput();
    try {
      const url = new URL(location.href);
      url.searchParams.delete('q');
      history.replaceState(null, '', url.pathname + (url.search ? url.search : ''));
    } catch { /* The query string is optional. */ }
    state.pendingQuery = input.value;
    if (!autoSendPending()) input.focus();
  }

  // Sends the question that arrived with ?q= when the rule allows it. Also called when
  // the model becomes ready later (Reintentar), within the same 30-second authorization.
  function autoSendPending() {
    const query = state.pendingQuery;
    if (!query || input.value !== query || !shouldAutoSend(query)) return false;
    state.pendingQuery = null;
    // A topic chosen on the site starts its own conversation instead of joining the last one.
    state.activeId = null;
    state.messages = [];
    renderMessages();
    send();
    return true;
  }

  async function boot() {
    hideNotice();
    try {
      const data = await request('/api/ia/bootstrap');
      state.owner = data.owner;
      state.cards = new Map((Array.isArray(data.cards) ? data.cards : [])
        .filter(card => card && typeof card.id === 'string')
        .map(card => [card.id, card]));
      applyOwner(data);
      applyAttachLimits(data.attachments);
      state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
      renderHistory();
      if (openRequestedCard()) {
        // La tarjeta pedida ya pintó una conversación en blanco.
      } else if (state.conversations.length) {
        await selectConversation(state.conversations[0].id);
      } else {
        state.activeId = null;
        state.messages = [];
        renderMessages();
      }
      applyModel(data.model);
      prefill();
    } catch (error) {
      showNotice(error.message, { retry: true });
      setComposerEnabled(false);
    }
  }

  setupSidebar();
  bindEvents();
  resizeInput();
  setComposerEnabled(false);
  boot();
})();
