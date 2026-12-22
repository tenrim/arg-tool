import { CLASSICAL_CIPHERS } from '../expansion/classical-catalog.js';
import { parameter } from '../expansion/view-common.js';
import { Box, Button, Disclosure, Field, FormGrid, Option, Select, element } from '../ui/index.js';
import { CONDITIONAL_OPERATIONS } from '../clue-analysis/conditional-operations.js';
import { defaults, renderParameters } from '../chef-tools/schema.js';
import { operationName } from '../cyberchef-i18n.js';
import { CODEC_TASKS } from '../puzzle-codecs/catalog.js';
import { parameterForm } from '../puzzle-codecs/form.js';

export function analysisConditions({ invalidate, run, showError }) {
  let definition,
    codecForm,
    step,
    loading,
    disposed = false;
  const select = Select({
    id: 'analysis-conditional-operation',
    children: [
      ...CLASSICAL_CIPHERS.map((cipher) => Option(cipher.label, 'native:' + cipher.id)),
      ...CODEC_TASKS.map((task) => Option(task.title, 'codec/' + task.id)),
      ...CONDITIONAL_OPERATIONS.map((op) => Option(operationName(op), op)),
    ],
  });
  const binaryOps = [
    'AMF Decode',
    'CBOR Decode',
    'BSON deserialise',
    'Avro to JSON',
    'Parse TLV',
    'From MessagePack',
    'Protobuf Decode',
    'XOR Brute Force',
  ];
  const inputFormat = Select({
    id: 'analysis-conditional-format',
    children: [
      Option('十六进制字节', 'hex'),
      Option('Base64 字节', 'base64'),
      Option('原文本 UTF-8 字节', 'utf8'),
    ],
  });
  const sourceField = Field({ label: '输入字节的表示方式', control: inputFormat });
  sourceField.hidden = true;
  inputFormat.addEventListener('change', invalidate);
  const fields = FormGrid({ layout: 'flow' });
  const execute = Button({
    text: '按这些条件解密并继续分析',
    disabled: true,
    on: {
      click: () => {
        if (codecForm) {
          try {
            run([{ adapter: select.value, params: { options: codecForm.read() } }]);
          } catch (error) {
            showError(error.message);
          }
          return;
        }
        const selectedStep = step.adapter
          ? step
          : step.op === 'XOR Brute Force'
            ? { adapter: 'xor-key-report', params: { args: step.args } }
            : { adapter: 'cyberchef', params: { recipe: [step] } };
        const prefix =
          binaryOps.includes(select.value) && inputFormat.value !== 'utf8'
            ? [
                {
                  adapter: 'cyberchef',
                  params: {
                    recipe: [{ op: inputFormat.value === 'hex' ? 'From Hex' : 'From Base64' }],
                  },
                },
                selectedStep,
              ]
            : [selectedStep];
        if (['BSON deserialise', 'Avro to JSON', 'Parse TLV'].includes(select.value)) {
          run([
            {
              adapter: 'binary-record/' + select.value,
              params: { recipe: structuredClone(prefix.flatMap((item) => item.params.recipe)) },
            },
          ]);
        } else if (
          ['P-list Viewer', 'Parse ASN.1 hex string', 'Hex to Object Identifier'].includes(
            select.value,
          )
        ) {
          run([
            { adapter: 'chef-puzzle/' + select.value, params: { recipe: [structuredClone(step)] } },
          ]);
        } else run(structuredClone(prefix));
      },
    },
  });
  const root = Disclosure({
    children: [
      element('summary', { text: '已知编码、游戏文字、算法或密钥设置' }),
      element('p', {
        text: '按题目给出的规则填写字表、符号格式或算法参数。得到原始字节后，可继续尝试字符集转换或解压。这里不会猜造密钥、IV 或转子设置。',
      }),
      Field({ label: '已知编码或算法', control: select }),
      sourceField,
      fields,
      Box({ children: [execute] }),
    ],
  });
  async function refresh() {
    codecForm?.dispose();
    codecForm = null;
    step = null;
    fields.replaceChildren();
    invalidate();
    execute.disabled = true;
    execute.textContent =
      select.value === 'XOR Brute Force' ? '按条件列出试解结果' : '按这些条件解密并继续分析';
    sourceField.hidden = !binaryOps.includes(select.value);
    try {
      if (select.value.startsWith('codec/')) {
        codecForm = parameterForm({
          parent: fields,
          id: select.value.slice(6),
          prefix: 'analysis-codec',
          decode: true,
          condition: true,
          onChange: invalidate,
        });
        step = { adapter: select.value };
        execute.textContent = '按这些条件解码并继续分析';
        execute.disabled = false;
        return;
      }
      if (select.value.startsWith('native:')) {
        const cipher = CLASSICAL_CIPHERS.find((item) => 'native:' + item.id === select.value);
        step = { adapter: 'puzzle/classical:' + cipher.id, params: { options: {} } };
        fields.replaceChildren(
          ...cipher.fields.map((field) => {
            const control = parameter(
              'analysis-native-' + field.id,
              field.label,
              field.default,
              field.type,
              field.options,
            );
            step.params.options[field.id] = control.node.value;
            control.node.addEventListener('input', () => {
              step.params.options[field.id] = control.node.value;
              invalidate();
            });
            control.node.addEventListener('change', () => {
              step.params.options[field.id] = control.node.value;
              invalidate();
            });
            return control.field;
          }),
        );
        fields.append(element('p', { text: cipher.limitation }));
        execute.disabled = false;
        return;
      }
      const selectedOperation = select.value;
      loading ||= fetch(new URL('../vendor/cyberchef/catalogue.json', import.meta.url))
        .then(async (response) => {
          if (!response.ok) throw Error('原操作目录加载失败。');
          return (await response.json()).operations;
        })
        .catch((error) => {
          loading = null;
          throw error;
        });
      const operations = await loading;
      if (disposed || select.value !== selectedOperation) return;
      definition = operations[select.value];
      if (!definition) throw Error('原引擎未登记此操作。');
      step = { op: select.value, args: defaults(definition) };
      renderParameters(fields, definition, step, invalidate);
      if (select.value === 'XOR Brute Force')
        fields.append(
          element('p', {
            text: '可用已知明文片段筛选 1–2 字节密钥。结果按所选样本长度和偏移列出，作为观察记录保留。',
          }),
        );
      execute.disabled = false;
    } catch (error) {
      if (!disposed) showError(error.message);
    }
  }
  select.addEventListener('change', refresh);
  root.addEventListener('toggle', () => {
    if (root.open && !step) refresh();
  });
  return {
    root,
    busy: (value) => {
      execute.disabled = value || !step;
    },
    dispose: () => {
      disposed = true;
      codecForm?.dispose();
    },
  };
}
