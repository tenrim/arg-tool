import { node, select, field, action } from './panel.js';
export function inspectCell(sheet, columns, labels, selected) {
  const picker = select(labels.map((label, i) => [String(i), label])),
    detail = node('div');
  function pick(i) {
    if (i < 0 || i >= labels.length) return;
    picker.value = String(i);
    selected(i, detail);
  }
  picker.addEventListener('change', () => pick(Number(picker.value)));
  sheet.addEventListener('click', (event) => {
    const box = sheet.getBoundingClientRect();
    const col = Math.floor(((event.clientX - box.left) / box.width) * columns),
      row = Math.floor(
        ((event.clientY - box.top) / box.height) * Math.ceil(labels.length / columns),
      );
    pick(row * columns + col);
  });
  const group = node('div');
  group.append(
    field('定位到此格', picker),
    action('查看选中项', () => pick(Number(picker.value))),
    detail,
  );
  return group;
}
