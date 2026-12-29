// Game diagrams are line-oriented. A raw file may contain LF, CRLF or CR.
export const gameRowBreak = /\r\n?|\n/u;
export const fluteArrows = Array.from('→↘↓↙←↖↑↗');
const compass = ['R', 'DR', 'D', 'DL', 'L', 'UL', 'U', 'UR'];
export function fluteDirections(text) {
  return text
    .replace(/\uFE0F/gu, '')
    .replace(
      /(^|[\s,，])([UD][RL]?|[RL])(?=$|[\s,，])/gi,
      (_, sep, word) => sep + fluteArrows[compass.indexOf(word.toUpperCase())],
    );
}
export const surnames =
  '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻福水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳唐罗薛伍余米贝姚孟顾尹江钟';
export const valueWords = '富强民主文明和谐自由平等公正法治爱国敬业诚信友善'.match(/../gu);
export const similar = 'ᔑ ʖ ᓵ ↸ ᒷ ⎓ ⊣ ⍑ ╎ ⋮ ꖌ ꖎ ᒲ リ 𝙹 !¡ ᑑ ∷ ᓭ ℸ ⚍ ⍊ ∴ ̇/ || ⨅'.split(' ');
export const names =
  '乾 坤 屯 蒙 需 訟 師 比 小畜 履 泰 否 同人 大有 謙 豫 隨 蠱 臨 觀 噬嗑 賁 剝 復 無妄 大畜 頤 大過 坎 離 咸 恆 遯 大壯 晉 明夷 家人 睽 蹇 解 損 益 夬 姤 萃 升 困 井 革 鼎 震 艮 漸 歸妹 豐 旅 巽 兌 渙 節 中孚 小過 既濟 未濟'.split(
    ' ',
  );
export const simplified =
  '乾 坤 屯 蒙 需 讼 师 比 小畜 履 泰 否 同人 大有 谦 豫 随 蛊 临 观 噬嗑 贲 剥 复 无妄 大畜 颐 大过 坎 离 咸 恒 遁 大壮 晋 明夷 家人 睽 蹇 解 损 益 夬 姤 萃 升 困 井 革 鼎 震 艮 渐 归妹 丰 旅 巽 兑 涣 节 中孚 小过 既济 未济'.split(
    ' ',
  );
export const hexagramNames = [names, simplified];
export const wuyrNames = names.map(
  (n) => ({ 賁: '贲', 復: '複', 咸: '鹹', 恆: '恒', 遯: '遁' })[n] || n,
);
