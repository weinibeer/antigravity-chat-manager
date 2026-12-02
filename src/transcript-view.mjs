import { t } from './i18n.mjs';

export function renderTranscript({ prefix, suffix, shared, coarse, sides }, status, output) {
  const [left, right] = sides;
  const middle = coarse
    ? t('compareMiddleCoarse')
    : shared ? t('compareMiddleShared', { n: shared }) : t('compareMiddleAligned');
  status.textContent = left.count || right.count
    ? t('compareSummary', {
      prefix, middle, left: left.count, right: right.count,
      suffix: suffix ? t('compareSuffix', { n: suffix }) : '',
    })
    : t('compareIdentical', { prefix });

  const el = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  output.replaceChildren(...(left.count || right.count ? sides.map(({ count, messages }, i) => {
    const column = el('section', '', 'transcript-col');
    column.append(el('h3', i ? t('compareRightDiff') : t('compareLeftDiff')));
    for (const { number, role, text, clipped } of messages) {
      const message = el('div', '', 'transcript-message');
      const head = el('div', '', 'transcript-msg-head');
      head.append(
        el('span', role === 'user' ? t('compareRoleUser') : t('compareRoleAi'),
          'role-tag ' + (role === 'user' ? 'role-user' : 'role-assistant')),
        el('span', '#' + number, 'meta'),
      );
      message.append(head, el('p', text + (clipped ? t('compareTruncated') : '')));
      column.append(message);
    }
    if (!count) column.append(el('p', t('compareNoExtra'), 'meta'));
    else if (count > messages.length) column.append(el('p', t('compareMoreHidden', { n: count - messages.length }), 'meta'));
    return column;
  }) : []));
}

export function mergeDraftControls(button, wrapper, field, select) {
  let draft = '';
  button.addEventListener('click', () => {
    if (!draft) return;
    field.value = draft;
    wrapper.hidden = false;
    button.disabled = true;
    field.focus();
  });
  select.addEventListener('click', () => { field.focus(); field.select(); });
  return (value = '') => {
    draft = value;
    field.value = '';
    wrapper.hidden = true;
    button.disabled = !value;
  };
}
