/** Collapsible JSON tree viewer. Children render lazily on first expand. */
const isExpandable = (value) => value !== null && typeof value === 'object';

const VALUE_CLASSES = {
  string: 'text-emerald-300 break-all',
  number: 'text-amber-300',
  boolean: 'text-rose-300',
  null: 'text-violet-300',
};

function keySpan(key) {
  const span = document.createElement('span');
  span.className = 'shrink-0 text-sky-300';
  span.textContent = `${key}:`;
  return span;
}

function primitiveSpan(value) {
  const span = document.createElement('span');
  const type = value === null ? 'null' : typeof value;
  span.className = VALUE_CLASSES[type] ?? 'text-slate-300';
  span.textContent = value === null ? 'null' : typeof value === 'string' ? JSON.stringify(value) : String(value);
  return span;
}

function buildEntry(key, value, depth, expandDepth) {
  const item = document.createElement('li');
  const row = document.createElement('div');
  row.className = 'flex min-w-0 items-baseline gap-1.5 rounded px-1 py-px';
  item.appendChild(row);

  const size = isExpandable(value) ? (Array.isArray(value) ? value.length : Object.keys(value).length) : -1;

  if (size < 0) {
    if (key !== undefined) row.appendChild(keySpan(key));
    row.appendChild(primitiveSpan(value));
    return item;
  }

  if (key !== undefined) row.appendChild(keySpan(key));

  if (size === 0) {
    const empty = document.createElement('span');
    empty.className = 'text-slate-500';
    empty.textContent = Array.isArray(value) ? '[]' : '{}';
    row.appendChild(empty);
    return item;
  }

  const isArray = Array.isArray(value);
  let open = depth < expandDepth;
  let children = null;

  const caret = document.createElement('span');
  caret.className = 'mt-[3px] inline-flex size-3.5 shrink-0 items-center justify-center self-start';
  const triangle = document.createElement('span');
  triangle.className = 'size-0 border-y-4 border-l-[6px] border-y-transparent border-l-slate-500 transition-transform duration-150';
  caret.appendChild(triangle);

  row.classList.add('cursor-pointer', 'select-none', 'hover:bg-white/[0.04]');
  row.setAttribute('role', 'button');
  row.tabIndex = -1;
  row.insertBefore(caret, row.firstChild);

  const head = document.createElement('span');
  row.appendChild(head);

  const tail = document.createElement('div');
  tail.className = 'px-1 text-slate-600';
  tail.textContent = isArray ? ']' : '}';
  item.appendChild(tail);

  function paint() {
    triangle.classList.toggle('rotate-90', open);
    if (open) {
      head.className = 'text-slate-500';
      head.textContent = isArray ? '[' : '{';
      if (!children) {
        children = document.createElement('ul');
        children.className = 'ml-[9px] border-l border-white/[0.07] pl-3';
        const entries = isArray ? value.map((entry, index) => [index, entry]) : Object.entries(value);
        for (const [entryKey, entryValue] of entries) {
          children.appendChild(buildEntry(entryKey, entryValue, depth + 1, expandDepth));
        }
        item.insertBefore(children, tail);
      }
      children.classList.remove('hidden');
      tail.classList.remove('hidden');
    } else {
      head.className = 'text-slate-600';
      head.textContent = isArray ? `[ … ] ${size} item${size === 1 ? '' : 's'}` : `{ … } ${size} key${size === 1 ? '' : 's'}`;
      children?.classList.add('hidden');
      tail.classList.add('hidden');
    }
  }

  row.addEventListener('click', () => {
    open = !open;
    paint();
  });

  paint();
  return item;
}

export function jsonTree(data, { expandDepth = 1 } = {}) {
  const root = document.createElement('div');
  root.className = 'overflow-x-auto font-mono text-xs leading-relaxed text-slate-300';
  const list = document.createElement('ul');
  list.appendChild(buildEntry(undefined, data, 0, expandDepth));
  root.appendChild(list);
  return root;
}
