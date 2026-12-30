// Table colors. One pick for all three games, kept in this browser. The colors themselves are
// in styles.css; the tag in each page's head sets the saved one before the first paint.
// The idea and the four names came from Eric's Jade edition.

export const THEMES = { jade: 'Jade green', gold: 'Antique gold', ink: 'Ink blue', wood: 'Red sandalwood' };
const KEY = 'tc-theme';

export function theme() {
  let id = '';
  try { id = localStorage.getItem(KEY) || ''; } catch { /* private window */ }
  return Object.hasOwn(THEMES, id) ? id : 'jade';
}

export function setTheme(id) {
  const next = Object.hasOwn(THEMES, id) ? id : 'jade';
  try { localStorage.setItem(KEY, next); } catch { /* private window */ }
  apply(next);
}

function apply(id) {
  document.documentElement.dataset.theme = id;
  const bar = document.querySelector('meta[name=theme-color]');
  if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}

// The row for a settings sheet. It saves itself, so a page only has to print it.
export function themeField() {
  const cur = theme();
  const options = Object.entries(THEMES).map(([id, name]) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${name}</option>`).join('');
  return `<label class="field">Table color<select id="setTheme">${options}</select></label>`;
}

document.addEventListener('change', (e) => { if (e.target.id === 'setTheme') setTheme(e.target.value); });
window.addEventListener('storage', (e) => { if (e.key === KEY) apply(theme()); });
apply(theme());
