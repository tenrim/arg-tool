// Exact Numeric_Value entries missing from UnicodeData.txt First/Last rows.
// UCD 17.0.0, upstream/character-tables/DerivedNumericValues.txt, column 4.
// Unicode, Inc. and contributors, Unicode License v3. See the bundled
// /vendor/reference/unicode-LICENSE.txt and upstream/character-tables/PINS.json.
// Keep values as strings, including 10^16. The reference tests compare all
// 2,023 values to the independently packaged character table.
const numeric = new Map();
for (const [characters, value] of Object.entries({
  洞零: '0',
  '一壱壹幺弌𠤪': '1',
  '㒃两二俩倆兩弍弐貮貳贰𢎐': '2',
  '三仨叁参參叄弎𠫽𠬙𢦘𣬛': '3',
  '亖四肆𠁤𠃢𦉭': '4',
  '㐅㠪五伍𠄡': '5',
  '六陆陸𠫪': '6',
  '㭍七拐柒漆𠀁': '7',
  八捌: '8',
  九廾玖鈎钩: '9',
  什十拾: '10',
  卄廿: '20',
  '卅𠦃': '30',
  '卌𠦌𠦜': '40',
  佰百陌: '100',
  皕: '200',
  仟千阡: '1000',
  万萬: '10000',
  亿億: '100000000',
  秭: '1000000000',
  兆: '1000000000000',
  京: '10000000000000000',
})) {
  for (const ch of characters) numeric.set(ch.codePointAt(0), value);
}
export function derivedNumeric(cp, version) {
  return version === '17.0.0' ? numeric.get(cp) : undefined;
}
