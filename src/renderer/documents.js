'use strict';
// CodeMirror and markdown-it ship locally; no CDN and no HTML from the workspace is executed.
window.manuscript = (() => {
  const md = window
    .markdownit({ html: false, linkify: false })
    .use(window.markdownitTaskLists);
  const attr = md.utils.escapeHtml;
  md.renderer.rules.image = (tokens, i) => {
    const token = tokens[i],
      src = token.attrGet('src') || '',
      alt = md.renderer.renderInlineAsText(
        token.children || [],
        md.options,
        {},
      );
    return `<img data-markdown-image="${attr(src)}" alt="${attr(alt)}" referrerpolicy="no-referrer">`;
  };
  async function preview(host, text, key, type) {
    host.innerHTML = md.render(text);
    if (!text.trim()) {
      host.textContent = '暂无正文。';
      return;
    }
    host.onclick = (e) => {
      const link = e.target.closest('a[href]');
      if (link) {
        e.preventDefault();
        if (/^https:\/\//i.test(link.getAttribute('href')))
          window.studio.documentLink(link.href).catch(() => {});
      }
    };
    for (const img of host.querySelectorAll('img[data-markdown-image]')) {
      const src = img.dataset.markdownImage;
      try {
        const url =
          /^https:\/\//i.test(src) ||
          /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(src)
            ? src
            : await window.studio.docImage(key, type, src);
        if (!host.isConnected) return;
        if (!url) throw Error();
        img.onerror = () =>
          img.replaceWith(
            document.createTextNode(`图片未载入：${img.alt || src}`),
          );
        img.src = url;
      } catch {
        img.replaceWith(
          document.createTextNode(`图片未载入：${img.alt || src}`),
        );
      }
    }
  }
  let edit = null;
  function dirty() {
    return (
      edit &&
      (edit.cm.getValue() !== edit.doc.body ||
        (edit.input?.value ?? '') !== edit.doc.title)
    );
  }
  function release() {
    if (edit) {
      edit.cm.toTextArea();
      edit = null;
    }
  }
  function leave() {
    if (edit?.saving) return false;
    if (dirty() && !window.confirm('文稿有未保存修改。放弃修改并离开？'))
      return false;
    release();
    return true;
  }
  window.addEventListener('beforeunload', (e) => {
    if (dirty() || edit?.saving) {
      e.preventDefault();
      e.returnValue = false;
    }
  });
  function mount(host, doc, key, type, finish) {
    const article = type === 'article';
    function reading() {
      host.innerHTML = `<div class="doc-head">${article ? '<h2 data-title></h2>' : ''}<div class="tools"><button type="button" data-edit>编辑</button></div></div><div class="md-body"></div>`;
      if (article)
        host.querySelector('[data-title]').textContent =
          doc.title || '未填写文章标题';
      preview(host.querySelector('.md-body'), doc.body, key, type);
      host.querySelector('[data-edit]').onclick = writing;
    }
    function writing() {
      host.innerHTML = `${article ? '<label class="doc-title">文章标题<input type="text" maxlength="500"></label>' : ''}<div class="doc-actions tools"><small role="status"></small><button type="button" data-preview>预览</button><button type="button" data-cancel>取消</button><button type="button" class="primary" data-save>保存</button></div><div data-editor><textarea aria-label="Markdown 正文"></textarea></div><div class="md-body" hidden></div><p class="doc-error" role="alert"></p>`;
      const input = host.querySelector('input'),
        area = host.querySelector('textarea'),
        err = host.querySelector('.doc-error'),
        status = host.querySelector('[role=status]');
      if (input) input.value = doc.title;
      area.value = doc.body;
      const cm = window.CodeMirror.fromTextArea(area, {
        mode: 'markdown',
        lineWrapping: true,
        screenReaderLabel: 'Markdown 正文',
        extraKeys: { 'Cmd-S': () => save(), 'Ctrl-S': () => save() },
      });
      edit = { cm, input, doc, saving: false };
      const session = edit;
      function changed() {
        status.textContent = dirty() ? '有未保存修改' : 'Markdown';
      }
      changed();
      cm.on('change', changed);
      if (input) input.oninput = changed;
      async function save() {
        if (session.saving || edit !== session) return;
        session.saving = true;
        cm.setOption('readOnly', true);
        if (input) input.disabled = true;
        try {
          await window.studio.saveDoc(
            key,
            type,
            doc.raw,
            input?.value ?? '',
            cm.getValue(),
          );
          release();
          await finish();
        } catch (e) {
          err.textContent = e.message.replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            '',
          );
        } finally {
          session.saving = false;
          if (edit === session) {
            cm.setOption('readOnly', false);
            if (input) input.disabled = false;
          }
        }
      }
      host.querySelector('[data-save]').onclick = save;
      host.onkeydown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          save();
        }
      };
      host.querySelector('[data-cancel]').onclick = () => {
        if (leave()) finish();
      };
      const panel = host.querySelector('[data-editor]'),
        view = host.querySelector('.md-body'),
        toggle = host.querySelector('[data-preview]');
      toggle.onclick = () => {
        panel.hidden = !panel.hidden;
        view.hidden = !panel.hidden;
        toggle.textContent = panel.hidden ? '返回编辑' : '预览';
        if (panel.hidden) preview(view, cm.getValue(), key, type);
        else {
          cm.refresh();
          cm.focus();
        }
      };
      cm.focus();
    }
    reading();
  }
  return {
    mount,
    leave,
    get editing() {
      return !!edit;
    },
  };
})();
