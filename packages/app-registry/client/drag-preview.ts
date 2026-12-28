// A detached copy preserves live input values without moving Lit's row or changing drop geometry.
export function dragPreview(source: HTMLElement, startX: number, startY: number) {
  const { left, top, width, height } = source.getBoundingClientRect();
  const copy = source.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  copy.dataset.dragPreview = '';
  for (const node of [copy, ...copy.querySelectorAll('[id], [name], [form], [data-drag-handle]')]) {
    for (const attribute of ['id', 'name', 'form', 'data-drag-handle']) node.removeAttribute(attribute);
  }
  copy.classList.add(
    'fixed',
    'left-0',
    'top-0',
    'z-50',
    'pointer-events-none',
    'bg-background',
    'shadow-lg',
    'rounded-md',
  );
  copy.style.width = width + 'px';
  copy.style.margin = '0';
  copy.style.transformOrigin = 'top left';
  document.body.append(copy);
  const scale = Math.min(1, innerWidth / width, innerHeight / height);
  return {
    place(x: number, y: number) {
      const dx = Math.max(0, Math.min(x - (startX - left) * scale, innerWidth - width * scale));
      const dy = Math.max(0, Math.min(y - (startY - top) * scale, innerHeight - height * scale));
      copy.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${scale})`;
    },
    remove() {
      copy.remove();
    },
  };
}
