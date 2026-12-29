// cnchar-all 3.2.6 uses explanation/<first character>.json and draw/<character>.json.
// Its explanation transport resolves HTTP failures as an empty value; validate
// the original bundled resources before handing their bytes to the same engine.
export async function loadHanziResource(kind, character, { signal, fetcher = fetch } = {}) {
  if (!['explanation', 'draw'].includes(kind) || Array.from(character).length !== 1)
    throw Error('汉字资料请求无效。');
  signal?.throwIfAborted();
  const label = kind === 'explanation' ? '字词释义' : '笔顺';
  let response;
  try {
    response = await fetcher(
      new URL(
        '../vendor/hanzi-full/data/' + kind + '/' + encodeURIComponent(character) + '.json',
        import.meta.url,
      ),
      { signal },
    );
  } catch {
    signal?.throwIfAborted();
    throw Error(label + '资料载入失败，请检查连接后重试。');
  }
  signal?.throwIfAborted();
  if (!response.ok) throw Error(`${label}资料载入失败（HTTP ${response.status}），请重试。`);
  let data;
  try {
    data = await response.json();
  } catch (error) {
    signal?.throwIfAborted();
    throw Error(
      label +
        (error instanceof SyntaxError
          ? '资料格式不正确，请重试。'
          : '资料载入失败，请检查连接后重试。'),
    );
  }
  signal?.throwIfAborted();
  const valid =
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    (kind === 'explanation'
      ? Object.values(data).every((value) => typeof value === 'string')
      : Array.isArray(data.strokes) &&
        data.strokes.length > 0 &&
        data.strokes.every((stroke) => typeof stroke === 'string' && stroke.length > 0) &&
        Array.isArray(data.medians) &&
        data.medians.length === data.strokes.length &&
        data.medians.every(
          (median) =>
            Array.isArray(median) &&
            median.length > 0 &&
            median.every(
              (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite),
            ),
        ));
  if (!valid) throw Error(label + '资料格式不正确，请重试。');
  return data;
}

// Common verb/adjective + 得 + complement, and subject/adverb + 得 +
// predicate. Only refine the dictionary's default dé with positive evidence
// on both sides. Keep existing phrase readings (觉得, 总得) and lexical dé
// (得到, 得奖, 取得). Never register an input-dependent global dictionary.
const complementHead =
  /^[说說讲講唱读讀写寫听聽看做干幹办辦玩学學练練考答想算打拿放开開关關用买買卖賣吃喝睡穿跑走跳爬飞飛骑騎过過住活长長笑哭忙累热熱冷好美高快慢急痛吓嚇气氣乐樂跟找来來回记記背翻洗站坐画畫拍等]$/u;
const complement =
  /^(?:[很太真挺多少更最不好坏壞快慢对對错錯清准準远遠高低早晚饱飽香暖甜见見懂会會起下上开開动動进進出到了完来來去着著及过過住像让讓]|非常|特[别別]|十分|[这這那][么麼]|如此|明白|漂亮|精彩|[开開]心|要命|冒泡|[没沒][错錯]|[飞飛]快)/u;
const modalLead = /^[我你您他她它咱俺谁誰们們都也还還又就总總非可那这這]$/u;
const predicate =
  /^(?:[走去买買看用说說学學想做办辦开開先再赶趕快慢有靠改补補在给給问問付跟带帶等请請听聽写寫吃睡]|回[家去来來]|[来來](?!不易)|出[门門]|[离離][开開]|上[学學班]|工作|[马馬]上|早[点點]|[处處]理|好好|表[扬揚]|批[评評]|抓[紧緊]|注意|小心)/u;
function deTone(rows, i) {
  const before = rows[i - 1]?.origin ?? '';
  const after = rows
    .slice(i + 1, i + 4)
    .map((row) => row.origin)
    .join('');
  if (complementHead.test(before) && complement.test(after)) return 0;
  if (
    (modalLead.test(before) || !before || /^[，。！？、\n]$/u.test(before)) &&
    predicate.test(after)
  )
    return 3;
  return 2;
}
// Resolve pronunciation before projecting the Han characters. Joining the
// filtered text can fabricate words across line boundaries, e.g. 行 + 长.
export function contextualPinyin(text, pinyin, toneType = 'symbol') {
  const options = { type: 'all', toneType };
  const rows = pinyin(text, options);
  let alternatives;
  return rows.map((row, i) => {
    if (row.origin !== '得' || row.num !== 2) return row;
    const tone = deTone(rows, i);
    if (tone === row.num) return row;
    alternatives ??= pinyin(row.origin, { ...options, multiple: true });
    return alternatives.find((candidate) => candidate.num === tone) ?? row;
  });
}
export function pinyinColumn(rows, key = 'result') {
  return rows.map((row) => row[key]).join(' ');
}
export function hanziReadings(text, pinyin, limit = 300) {
  const rows = contextualPinyin(text, pinyin, 'num')
    .filter(({ origin }) => /^\p{Script=Han}$/u.test(origin))
    .slice(0, limit)
    .map(({ origin, isZh, pinyin: reading, first, num }) => ({
      character: origin,
      pinyin: isZh ? reading : '',
      initial: isZh ? first : '',
      // Zero is a real neutral tone. A missing reading has no tone at all.
      tone: isZh ? String(num) : '',
    }));
  if (!rows.length) throw Error('未找到汉字。');
  return rows;
}
export function hanziColumn(rows, key) {
  return rows.map((r) => r[key] || '未收录（' + r.character + '）').join('\n');
}
