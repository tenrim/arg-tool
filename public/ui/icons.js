import { create } from './core.js';

const paths = {
  dark: 'M20.5 14a9 9 0 0 1-10.5-10.5A9 9 0 1 0 20.5 14Z',
  light:
    'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  system: 'M3 4h18v13H3zM12 17v3m-4 0h8',
  notebook: 'M5 3h14v18H5zM3 7h4M3 12h4M3 17h4M9 7h6M9 11h6',
  whiteboard: 'M3 3h18v14H3zM8 21l4-4 4 4M7 7h4v4H7zM14 8h4M14 12h3',
  mindmap: 'M3 9h6v6H3zM15 3h6v5h-6zM15 16h6v5h-6zM9 12h3V5h3M12 12v7h3',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  star: 'm12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.2-.9Z',
  clock: 'M12 8v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  text: 'M4 5h16M12 5v15M8 20h8',
  image: 'M3 3h18v18H3zM3 17l6-6 4 4 4-5 4 5M8 7h.01',
  video: 'M3 5h12v14H3Zm12 5 6-4v12l-6-4',
  other: 'm12 3 9 5v8l-9 5-9-5V8Zm0 9v9M3 8l9 4 9-4',
  arrow: 'm9 5 7 7-7 7',
  close: 'm6 6 12 12M6 18 18 6',
  crypto: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5zM12 15v3',
  encoding: 'm7 7-5 5 5 5M17 7l5 5-5 5m-3-14-4 18',
  basics: 'M3 4h18v16H3zM7 8h3m4 0h3M7 12h3m4 0h3M7 16h3m4 0h3',
  roman: 'M4 5v14m-2-14h4m-4 14h4M9 5l4 14 4-14m2 0h3m-3 14h3M21 5v14',
  tapcode: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18M6 6h.01M12 12h.01M18 18h.01',
  invisible: 'M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0M3 3l18 18',
  baudot: 'M2 3h20v18H2zM7 3v18M12 3v18M17 3v18M5 7h.01M10 12h.01M15 7h.01M20 17h.01',
  paper: 'M4 4h16v16H4zM4 9h16M4 15h16M9 4v16M15 4v16',
  file: 'M6 2h8l5 5v15H6zM14 2v6h5M9 13h7M9 17h7',
  audio: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3',
  code: 'm8 5-6 7 6 7m8-14 6 7-6 7m-2-18-4 22',
  turing: 'M2 12h20v8H2ZM7 12v8M12 12v8M17 12v8M9 3h6v5H9ZM12 8v4m-3-3 3 3 3-3',
  'it-reference':
    'M3 4h7a3 3 0 0 1 2 3v14M21 4h-7a3 3 0 0 0-2 3M3 4v15h7l2 2 2-2h7V4M6 8h3M15 8h3M6 12h3M15 12h3',
  words: 'M4 4h16v16H4zM7 8h4m-4 4h10m-10 4h7',
  coordinates: 'M12 21s7-7 7-12a7 7 0 1 0-14 0c0 5 7 12 7 12ZM15 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  home: 'M3 11 12 3l9 8M5 10v11h5v-7h4v7h5V10',
  settings:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 3h4l1 3 3 1 3 3v4l-3 1-1 3-3 3h-4l-1-3-3-1-3-3v-4l3-1 1-3Z',
  about: 'M4 4h7a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4ZM14 7a3 3 0 0 1 3-3h3v15h-3a4 4 0 0 0-3 2',
  knowledge:
    'M3 4h7a3 3 0 0 1 2 3v14M21 4h-7a3 3 0 0 0-2 3M3 4v15h7l2 2 2-2h7V4M6 8h3M15 8h3M6 12h3M15 12h3',
  analysis: 'M3 3v18h18M7 16v-5M12 16V7M17 16v-8',
  substitution: 'M3 7h14l4 4M17 3l4 4-4 4M21 17H7l-4-4M7 13l-4 4 4 4',
  language: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
  hanzi: 'M3 4h18M12 2v4M5 9h14M7 9c1 6 5 10 12 12M17 9c-1 6-5 10-12 12',
  textlab: 'M4 5h16M4 10h10M4 15h16M4 20h10',
  extract: 'M3 4h18l-7 8v7l-4 2v-9Z',
  datalab:
    'M21 6c0 2-4 3-9 3s-9-1-9-3 4-3 9-3 9 1 9 3ZM3 6v12c0 2 4 3 9 3s9-1 9-3V6M3 12c0 2 4 3 9 3s9-1 9-3',
  networklab: 'M9 3h6v6H9ZM2 16h6v6H2Zm14 0h6v6h-6ZM12 9v4M5 16v-3h14v3',
  mathlab: 'M19 4H5l7 8-7 8h14',
  cube: 'm12 2 10 6v8l-10 6-10-6V8ZM12 12v10M2 8l10 4 10-4M7 5l10 5v9',
  symbols: 'M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01',
  fragments: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM15 13l7 2-2 7-7-2Z',
  chess: 'M6 3v5h12V3M6 3h3v3h6V3h3M8 8v8l-3 3v2h14v-2l-3-3V8M8 16h8',
  go: 'M3 3h18v18H3ZM3 9h18M3 15h18M9 3v18M15 3v18M12 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  marine: 'M5 22V3l14 2v10L5 13M5 8h14M12 4v10',
  currencies: 'M3 6h18v13H3ZM15 6v13M10 9H8a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H7M9 8v10M18 9v7',
  sky: 'M3 20l5-7 6 3 6-12M8 13h.01M14 16h.01M20 4h.01M3 20h.01M3 3v18h18',
  life: 'M3 3h18v18H3ZM9 3v18M15 3v18M3 9h18M3 15h18M10 10h4v4h-4Z',
  model: 'm12 2 10 6v8l-10 6-10-6V8ZM12 12v10M2 8l10 4 10-4',
  countries:
    'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18M18 4v6l3-1',
  airports: 'm21 3-7 7-9-3-2 2 8 4-4 4-3-1-1 1 4 4 1-1-1-3 4-4 4 8 2-2-3-9 7-7Z',
  ports: 'M12 3v15M8 6h8M7 11H4c0 6 3 9 8 10 5-1 8-4 8-10h-3M9 3a3 3 0 1 0 6 0M9 18l3 3 3-3',
  unicode: 'M4 4h16v16H4ZM8 8v5a4 4 0 0 0 8 0V8',
  iching: 'm8 2 8 0 6 6v8l-6 6H8l-6-6V8ZM7 8h10M7 12h4m2 0h4M7 16h10',
  tarot: 'M5 3h12v18H5ZM17 6h3v15h-3M11 7l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z',
  colors:
    'M12 3a9 9 0 1 0 0 18h2a3 3 0 0 0 0-6h-1a2 2 0 0 1 0-4h4a4 4 0 0 0 4-4c0-2-4-4-9-4ZM7 7h.01M5 12h.01M8 17h.01M13 6h.01',
  geology: 'M3 7l9-4 9 4-9 4ZM3 12l9 4 9-4M3 17l9 4 9-4',
  integerseq: 'M3 3v18h18M5 17l4-2 4-5 4-3 4-4M8 15v.01M13 10v.01M17 7v.01',
  crystals: 'm9 2 6 0 5 8-8 12L4 10ZM4 10h16M9 2l-1 8 4 12 4-12-1-8',
  astronomy: 'M21 12a9 9 0 1 1-9-9 7 7 0 0 0 9 9ZM17 3v4M15 5h4',
  chemistry: 'M9 2h6M10 2v7l-6 10a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3L14 9V2M7 15h10',
  sequence: 'M6 2c0 8 12 12 12 20M18 2C18 10 6 14 6 22M7 5h10M8 9h8M8 15h8M7 19h10',
  calendar: 'M3 5h18v16H3ZM7 2v6M17 2v6M3 10h18M7 14h3M14 14h3M7 17h3',
  cyberchef: 'M2 3h7v6H2Zm13 12h7v6h-7ZM9 6h8v9M5 9v9h10',
};
export function Icon(name) {
  const svg = create('icon', 'svg', { namespace: 'http://www.w3.org/2000/svg' });
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', paths[name] || paths.grid);
  svg.append(p);
  return svg;
}
