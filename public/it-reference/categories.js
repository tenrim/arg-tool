export const IT_CATEGORIES = Object.freeze([
  {
    id: 'ports',
    title: '端口与协议',
    summary: '端口定位服务，IP协议号定位网络层之上的协议；这两种编号不能混用。',
  },
  {
    id: 'http',
    title: 'HTTP状态与字段',
    summary: '状态码说明请求结果，字段描述正文类型、缓存、位置等信息。',
  },
  {
    id: 'formats',
    title: 'MIME与字符集',
    summary: '媒体类型说明数据是什么，字符集说明文字如何表示成字节。',
  },
  {
    id: 'domains',
    title: '域名与公共后缀',
    summary: '公共后缀可能有多段；注册域不能简单地取网址最后两段。',
  },
]);
