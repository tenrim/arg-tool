export const BATCH_OPERATIONS = Object.freeze([
  ['sha256', 'SHA-256 校验值'],
  ['folder', '文件夹去重与批量改名'],
  ['contact', '图片联系表'],
  ['base64-encode', '编码为 Base64'],
  ['base64-decode', '从 Base64 还原'],
  ['text-lf', 'UTF-8 文本统一为 LF'],
  ['image-png', '图片转 PNG'],
  ['image-jpeg', '图片转 JPEG'],
  ['image-webp', '图片转 WebP'],
]);
export const FILE_TASKS = Object.freeze([
  {
    id: 'file-versions',
    title: '文件版本比较',
    group: 'files',
    aliases: [
      '文件夹比较',
      'ZIP 比较',
      '文件增删',
      '改名检测',
      '版本差异',
      'PDF 页面比较',
      'PDF 差异',
    ],
  },
  {
    id: 'file-batch',
    title: '多文件批量处理',
    group: 'files',
    directions: BATCH_OPERATIONS.map(([id, label]) => ({
      id,
      label,
      aliases:
        id === 'folder'
          ? ['批量改名', '文件夹去重']
          : id === 'sha256'
            ? ['SHA256', 'SHA-256', 'SHA256 校验值']
            : [],
      controls: [{ selector: '#file-batch-operation', value: id, event: 'change' }],
    })),
    aliases: [
      '批量转换',
      '批量图片',
      '批量校验',
      '批量 Base64',
      '图片联系表',
      '文件夹去重',
      '批量改名',
    ],
  },
]);
