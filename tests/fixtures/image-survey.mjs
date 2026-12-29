import { chunk, png } from './animation.mjs';

export function palettePng() {
  const base = png({ width: 3, color: 3, depth: 2, rows: [0, 0b00011000] });
  return Buffer.concat([
    base.subarray(0, 33),
    chunk('PLTE', [255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255]),
    chunk('tRNS', [0, 128, 255]),
    base.subarray(33),
  ]);
}

export const xmp = Buffer.from(
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Label="MIST_PACKET_42"/></rdf:RDF></x:xmpmeta>',
);

export function withPngXmp(image) {
  const metadata = chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0'), xmp]));
  return Buffer.concat([image.subarray(0, 33), metadata, image.subarray(33)]);
}

// Two tiny IFDs. The JPEG preview starts at 68, relative to the little-endian TIFF header.
export function withAttachments(jpeg, thumb) {
  function app1(data) {
    const header = Buffer.from([255, 225, 0, 0]);
    header.writeUInt16BE(data.length + 2, 2);
    return Buffer.concat([header, data]);
  }
  const tiff = Buffer.alloc(68);
  tiff.write('II');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  function tag(p, id, kind, value) {
    tiff.writeUInt16LE(id, p);
    tiff.writeUInt16LE(kind, p + 2);
    tiff.writeUInt32LE(1, p + 4);
    tiff.writeUInt32LE(value, p + 8);
  }
  tiff.writeUInt16LE(1, 8);
  tag(10, 274, 3, 1);
  tiff.writeUInt32LE(26, 22);
  tiff.writeUInt16LE(3, 26);
  tag(28, 259, 3, 6);
  tag(40, 513, 4, tiff.length);
  tag(52, 514, 4, thumb.length);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    app1(Buffer.concat([Buffer.from('Exif\0\0'), tiff, thumb])),
    app1(Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0'), xmp])),
    jpeg.subarray(2),
  ]);
}

export function wideStrings() {
  const parts = [Buffer.from('MIST_ASCII\0迷雾测试盒子\0')];
  for (const [name, width] of [
    ['LITTLE16', 2],
    ['BIG16', 2],
    ['LITTLE32', 4],
    ['BIG32', 4],
  ]) {
    const raw = Buffer.alloc(width * name.length);
    for (const [i, letter] of Array.from(name).entries())
      raw[i * width + (name.startsWith('BIG') ? width - 1 : 0)] = letter.charCodeAt(0);
    parts.push(Buffer.alloc(4), raw, Buffer.alloc(4));
  }
  return Buffer.concat(parts);
}

// Synthetic flat-colour JPEGs, generated locally with Pillow.
export const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAQABQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAcI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AvAGfFNAAf//Z',
  'base64',
);
export const thumbnail = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAEAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCNgHCkP//Z',
  'base64',
);
