import { Button, Disclosure, element, onDisconnect } from '../ui/index.js';

export function fold(title, content, open = false) {
  return Disclosure({
    className: 'codec-fold',
    attrs: { open },
    children: [element('summary', { text: title }), content],
  });
}

export function imageZoom(id, picture) {
  const zoom = Button({
    id,
    hidden: true,
    text: '原始尺寸',
    attrs: { 'aria-pressed': 'false' },
    on: {
      click: () => {
        const on = picture.classList.toggle('codec-unscaled');
        zoom.setAttribute('aria-pressed', String(on));
        zoom.textContent = on ? '适应宽度' : '原始尺寸';
      },
    },
  });
  // The editable preview can replace its image without resizing the frame.
  // Neither zoom mode enlarges a small drawing.
  let frame = null;
  function sync() {
    frame = null;
    if (!picture.isConnected) return;
    const width = picture.clientWidth;
    const hidden = !width || !(picture.querySelector('img')?.naturalWidth > width);
    if (zoom.hidden !== hidden) zoom.hidden = hidden;
  }
  // Showing the button can resize the observed panel. Write after observer delivery.
  function schedule() {
    if (frame === null) frame = requestAnimationFrame(sync);
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(picture);
  picture.addEventListener('load', schedule, true);
  onDisconnect(picture, () => {
    resize.disconnect();
    picture.removeEventListener('load', schedule, true);
    if (frame !== null) cancelAnimationFrame(frame);
  });
  return zoom;
}
