// Pointer capture keeps touch and mouse drags on the grip. Only the drop changes the underlying list.
export function startReorder(
  event: PointerEvent,
  grip: HTMLElement,
  rows: HTMLElement[],
  from: number,
  move: (to: number) => void,
) {
  if (!event.isPrimary || event.button !== 0 || rows.length < 2 || !rows[from]) return;
  event.preventDefault();
  const source = rows[from]!;
  const pointer = event.pointerId;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const start = event.clientY;
  let y = start;
  let x = event.clientX;
  let to = from;
  let frame = 0;
  let dragging = false;
  const origin = source.getBoundingClientRect().top;
  const list = source.parentElement!;
  grip.setPointerCapture(pointer);

  function clearTarget() {
    rows[to]?.classList.remove('shadow-[inset_0_3px_0_currentColor]', 'shadow-[inset_0_-3px_0_currentColor]');
  }
  function update() {
    const bounds = list.getBoundingClientRect();
    const inside =
      x >= bounds.left && x <= bounds.right && y >= rows[0]!.getBoundingClientRect().top && y <= bounds.bottom;
    const target = inside ? rows.findIndex((row) => row.getBoundingClientRect().bottom >= y) : -1;
    if (to !== target) {
      clearTarget();
      to = target;
      if (to >= 0 && to !== from)
        rows[to]!.classList.add(
          to < from ? 'shadow-[inset_0_3px_0_currentColor]' : 'shadow-[inset_0_-3px_0_currentColor]',
        );
    }
    grip.style.translate = '0 ' + (y - start + origin - source.getBoundingClientRect().top) + 'px';
  }

  function scroll() {
    frame = 0;
    const edge = 56;
    const speed =
      y < edge
        ? Math.max(-14, (y - edge) / 4)
        : y > innerHeight - edge
          ? Math.min(14, (y - innerHeight + edge) / 4)
          : 0;
    if (!speed || !grip.isConnected) return;
    const before = scrollY;
    window.scrollBy(0, speed);
    update();
    if (scrollY !== before) frame = requestAnimationFrame(scroll);
  }
  function finish() {
    abort.abort();
    cancelAnimationFrame(frame);
    clearTarget();
    source.classList.remove('bg-muted');
    grip.classList.remove('relative', 'z-20', 'bg-background', 'shadow-sm');
    grip.style.removeProperty('translate');
    if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer);
  }
  grip.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== pointer) return;
      y = e.clientY;
      x = e.clientX;
      if (!dragging) {
        if (Math.abs(y - start) < 4) return;
        dragging = true;
        source.classList.add('bg-muted');
        grip.classList.add('relative', 'z-20', 'bg-background', 'shadow-sm');
      }
      update();
      if (!frame) frame = requestAnimationFrame(scroll);
    },
    options,
  );
  grip.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerId !== pointer) return;
      x = e.clientX;
      y = e.clientY;
      if (dragging) update();
      finish();
      if (to >= 0 && to !== from && grip.isConnected) move(to);
    },
    options,
  );
  grip.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerId === pointer) finish();
    },
    options,
  );
  grip.addEventListener(
    'lostpointercapture',
    (e) => {
      if (e.pointerId === pointer) finish();
    },
    options,
  );
  window.addEventListener('blur', finish, options);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') finish();
    },
    options,
  );
}
