// Fresh dedicated Worker per run. User JavaScript runs ONLY inside QuickJS.
// Trusted runtime loading finishes before exposed worker capabilities are removed.
const send = postMessage.bind(self),
  listen = addEventListener.bind(self),
  delay = setTimeout.bind(self),
  sleep = (ms) => new Promise((r) => delay(r, ms));
const base = new URL('../vendor/coderunner/', self.location.href).href;
let language,
  engine,
  stepper,
  paused = false,
  ended = false,
  steps = 0,
  output = '',
  stderr = '',
  locationRange = null,
  workingCode = '',
  state = {},
  running = false,
  elapsed = 0;
const OUTPUT_LIMIT = 262144,
  STEP_LIMIT = 2000000,
  encoder = new TextEncoder();
let outputBytes = 0,
  lastFlush = 0;
function append(text, isError = false) {
  text = String(text);
  outputBytes += encoder.encode(text).length;
  if (outputBytes > OUTPUT_LIMIT) throw Error('输出超过 256 KB，已停止。');
  if (isError) stderr += text;
  else output += text;
  if (performance.now() - lastFlush > 250) {
    lastFlush = performance.now();
    send({ kind: 'progress', output, stderr, steps, elapsed: Math.round(elapsed) });
  }
}
function harden() {
  // Remove inherited entry points too; an own-property shadow alone is insufficient.
  // Block host code generation, including constructor-chain and string-timer paths.
  // Python's FFI is deliberately unavailable; JS execution belongs in QuickJS.
  const blockedFunction = new Proxy(Function, {
    apply() {
      throw Error('此运行环境不开放 JavaScript 动态执行。');
    },
    construct() {
      throw Error('此运行环境不开放 JavaScript 动态执行。');
    },
  });
  for (const fn of [function () {}, async function () {}, function* () {}, async function* () {}]) {
    Object.defineProperty(Object.getPrototypeOf(fn), 'constructor', {
      value: undefined,
      writable: false,
      configurable: false,
    });
  }
  Object.defineProperty(self, 'Function', {
    value: blockedFunction,
    writable: false,
    configurable: false,
  });
  const denied = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'WebTransport',
    'EventSource',
    'Worker',
    'SharedWorker',
    'importScripts',
    'indexedDB',
    'caches',
    'navigator',
    'BroadcastChannel',
    'RTCPeerConnection',
    'eval',
    'setTimeout',
    'setInterval',
    'postMessage',
  ];
  for (const key of denied) {
    for (let obj = self; obj; obj = Object.getPrototypeOf(obj)) {
      const d = Object.getOwnPropertyDescriptor(obj, key);
      if (d?.configurable)
        try {
          delete obj[key];
        } catch {}
    }
    try {
      Object.defineProperty(self, key, { value: undefined, writable: false, configurable: false });
    } catch {}
  }
}
function snapshot(kind = 'progress') {
  let view = {};
  if (language === 'brainfuck' || language === 'ook') {
    const pointer = state.pointer || 0;
    view = {
      pointer,
      cells: Array.from({ length: 17 }, (_, i) => {
        const n = Math.max(0, pointer - 8) + i;
        return [n, state.tape?.[n] || 0];
      }),
    };
  } else if (language === 'befunge')
    view = {
      stack: state.stack?.slice(-40) || [],
      direction: state.direction,
      strMode: state.strMode,
      grid: workingCode,
    };
  else if (language === 'deadfish') view = { value: state.value };
  else if (language === 'whitespace')
    view = {
      stack: engine.state.stack.slice(-40),
      heap: Object.entries(engine.state.heap).slice(0, 40),
      pc: engine.state.progCount,
    };
  else if (language === 'malbolge')
    view = {
      a: engine.a,
      c: engine.c,
      d: engine.d,
      memory: engine.mem.slice(Math.max(0, engine.d - 4), Math.max(0, engine.d - 4) + 9),
    };
  send({
    kind,
    output,
    stderr,
    steps,
    range: ended ? null : locationRange,
    state: view,
    elapsed: Math.round(elapsed),
  });
}
function fail(e) {
  ended = true;
  send({
    kind: 'error',
    output,
    stderr,
    error: String(e?.message || e).slice(0, 8000),
    range: e?.range || null,
    steps,
  });
}
function check() {
  if (steps >= STEP_LIMIT) throw Error('超过 2,000,000 步，已停止。');
  if (elapsed > 10000) throw Error('执行超过 10 秒，已停止。');
  if (state.stack?.length > 100000 || engine?._stack?.length > 100000)
    throw Error('栈超过 100,000 项，已停止。');
  if ((state.pointer || 0) > 100000) throw Error('内存带超过 100,000 格，已停止。');
}
async function tick() {
  const t = performance.now();
  await stepper();
  steps++;
  elapsed += performance.now() - t;
  check();
}
async function run() {
  if (running || ended) return;
  running = true;
  paused = false;
  send({ kind: 'running' });
  try {
    while (!paused && !ended) {
      for (let n = 0; n < 1000 && !paused && !ended; n++) await tick();
      snapshot(ended ? 'done' : 'progress');
      if (!ended) await sleep(0);
    }
    if (paused && !ended) snapshot('paused');
  } catch (e) {
    fail(e);
  } finally {
    running = false;
  }
}
async function prepareEsoteric(code, input) {
  const mod = await import(base + 'esoteric.js');
  if (['brainfuck', 'ook', 'befunge', 'deadfish'].includes(language)) {
    const ctor =
      language === 'befunge' ? mod.Befunge : language === 'deadfish' ? mod.Deadfish : mod.Brainfuck;
    engine = new ctor();
    engine.prepare(code, input);
    workingCode = code;
    const accept = (r) => {
      if (r.output !== undefined) append(r.output);
      state = r.rendererState;
      locationRange = r.nextStepLocation;
      if (language === 'befunge') workingCode = engine._ast.join('\n');
      ended = !locationRange;
    };
    accept(engine.executeStep()); // Upstream first step prepares the instruction pointer only.
    stepper = () => accept(engine.executeStep());
  } else if (language === 'malbolge') {
    const mb = mod.malbolge;
    engine = mb.load(code);
    let index = 0;
    stepper = () => {
      let r;
      try {
        r = mb.step(engine);
      } catch (e) {
        if (e !== mb.WANTS_INPUT) throw e;
        r = mb.step(engine, index < input.length ? input.charCodeAt(index++) : 59048);
      }
      if (r === mb.EXIT) ended = true;
      else if (r !== null && r !== undefined) append(String.fromCharCode(r));
    };
  } else {
    const ws = mod.whitespace;
    let index = 0;
    const prog = ws.inst.compile(ws.parser.ws('代码', code));
    engine = new ws.vm.VM(
      prog,
      () =>
        index < input.length
          ? Promise.resolve(input[index++])
          : Promise.reject(Error('程序输入已用尽。')),
      (s) => append(s),
      () => {
        ended = true;
      },
    );
    const updateLocation = () => {
      const next = prog[engine.state.progCount]?.pos;
      locationRange = next ? { startLine: next.line - 1, startCol: next.column - 1 } : null;
    };
    updateLocation();
    stepper = async () => {
      if (engine.state.progCount >= prog.length) throw Error('Whitespace 缺少结束指令 LF LF LF。');
      const instr = engine.proceed();
      await instr.do(engine);
      // Jumps, calls and returns can change the counter as part of do().
      updateLocation();
      if (engine.state.stack.length > 100000 || Object.keys(engine.state.heap).length > 100000)
        throw Error('栈或堆超过 100,000 项，已停止。');
    };
  }
  harden();
}
// Each worker is still dedicated to one run. Only bootstrap trusted runtimes
// here; stdin, databases, VM globals and player code belong to execution.
const loaders = new Map([
  ['javascript', async () => (await import(base + 'quickjs.js')).load(base + 'quickjs.wasm')],
  [
    'lua',
    async () => {
      const { LuaFactory } = await import(base + 'lua.js');
      return new LuaFactory(base + 'lua.wasm');
    },
  ],
  [
    'sql',
    () => {
      importScripts(base + 'sql.js');
      return initSqlJs({ locateFile: () => base + 'sql-wasm.wasm' });
    },
  ],
  [
    'python',
    () => {
      importScripts(base + 'python/pyodide.js');
      return loadPyodide({
        indexURL: base + 'python/',
        jsglobals: Object.create(null),
        stdout: (s) => append(s + '\n'),
        stderr: (s) => append(s + '\n', true),
      });
    },
  ],
]);
let runtimeReady;
function readyRuntime(id) {
  return (runtimeReady ??= Promise.resolve()
    .then(loaders.get(id))
    .catch((error) => {
      runtimeReady = undefined;
      throw error;
    }));
}
// Installed entirely inside QuickJS. Quote strings on both sides of its
// zero-terminated C string API. The host never evaluates the user's input.
function installQuickJSIO(write, encodedInput) {
  const stringify = JSON.stringify;
  const input = JSON.parse(encodedInput);
  delete globalThis.__argInput;
  delete globalThis.__write;
  globalThis.stdin = input;
  let pos = 0;
  globalThis.readline = () => {
    if (pos >= input.length) return null;
    const n = input.indexOf('\n', pos),
      line = input.slice(pos, n < 0 ? input.length : n).replace(/\r$/, '');
    pos = n < 0 ? input.length : n + 1;
    return line;
  };
  function scalar(value) {
    if (typeof value === 'bigint') return String(value) + 'n';
    if (Object.is(value, -0)) return '-0';
    return String(value);
  }
  function format(value) {
    try {
      if (value === null || typeof value !== 'object') return scalar(value);
      const parents = [];
      return (
        stringify(value, function (_, item) {
          if (item === null || typeof item === 'string' || typeof item === 'boolean') return item;
          if (typeof item === 'number' && Number.isFinite(item) && !Object.is(item, -0))
            return item;
          if (typeof item !== 'object') return scalar(item);
          // A shared child is not circular unless it is also an ancestor.
          while (parents.length && parents[parents.length - 1] !== this) parents.pop();
          if (parents.includes(item)) return '[Circular]';
          parents.push(item);
          return item;
        }) ?? scalar(value)
      );
    } catch {
      return '[无法显示的值]';
    }
  }
  const line = (args, error) => write(stringify(args.map(format).join(' ') + '\n'), error);
  globalThis.console = {
    log: (...args) => line(args, false),
    error: (...args) => line(args, true),
  };
  globalThis.print = console.log;
}
async function executeJS(code, input) {
  const module = await readyRuntime('javascript');
  harden();
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = Date.now() + 10000;
  runtime.setInterruptHandler(() => Date.now() > deadline);
  const vm = runtime.newContext();
  try {
    const write = vm.newFunction('__write', (line, isError) => {
      append(JSON.parse(vm.getString(line)), !!vm.dump(isError));
    });
    vm.setProp(vm.global, '__write', write);
    write.dispose();
    const stdin = vm.newString(JSON.stringify(input));
    vm.setProp(vm.global, '__argInput', stdin);
    stdin.dispose();
    vm.unwrapResult(vm.evalCode(`(${installQuickJSIO})(__write, __argInput);`)).dispose();
    send({ kind: 'running' });
    const res = vm.evalCode(code, '代码.js');
    if (res.error) {
      const e = vm.dump(res.error);
      res.error.dispose();
      throw Error([e.name, e.message, e.stack].filter(Boolean).join('\n') || String(e));
    }
    res.value.dispose();
    while (runtime.hasPendingJob()) {
      const j = runtime.executePendingJobs();
      if (j.error) {
        const e = vm.dump(j.error);
        j.error.dispose();
        throw Error([e.name, e.message, e.stack].filter(Boolean).join('\n') || String(e));
      }
    }
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}
async function executePython(code, input) {
  const py = await readyRuntime('python');
  // Preload trusted stdlib I/O before removing host APIs. No package installation or auto-loading.
  py.runPython('import sys, io, traceback');
  py.globals.set('__arg_stdin', input);
  py.runPython('sys.stdin = io.StringIO(__arg_stdin)\ndel __arg_stdin');
  const outDecoder = new TextDecoder('utf-8', { ignoreBOM: true }),
    errDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
  py.setStdout({
    write: (b) => {
      append(outDecoder.decode(b, { stream: true }));
      return b.length;
    },
  });
  py.setStderr({
    write: (b) => {
      append(errDecoder.decode(b, { stream: true }), true);
      return b.length;
    },
  });
  const streams = [
    [py.runPython('sys.stdout'), outDecoder, false],
    [py.runPython('sys.stderr'), errDecoder, true],
  ];
  harden();
  send({ kind: 'running' });
  let failure;
  try {
    py.runPython(code, { filename: '代码.py' });
  } catch (error) {
    failure = error;
  } finally {
    // Flush Python's own buffers before finishing each UTF-8 decoder. A
    // secondary stream error must not mask the program's original exception.
    for (const [stream, decoder, isError] of streams) {
      try {
        if (!stream.closed) stream.flush();
      } catch (error) {
        failure ??= error;
      } finally {
        stream.destroy();
      }
      try {
        append(decoder.decode(), isError);
      } catch (error) {
        failure ??= error;
      }
    }
  }
  if (failure) throw failure;
}
async function executeLua(code, input) {
  const factory = await readyRuntime('lua');
  await factory.mountFile('/input.txt', new TextEncoder().encode(input));
  const lua = await factory.createEngine({
    injectObjects: false,
    enableProxy: false,
    traceAllocations: true,
    functionTimeout: 10000,
  });
  lua.global.setMemoryMax(32 * 1024 * 1024);
  // Wasmoon's callback strings also stop at NUL. Quote '%' as well so a
  // literal "%00" in output cannot be confused with an encoded zero byte.
  lua.global.set('__arg_write', (s) =>
    append(String(s).replace(/%(00|25)/g, (_, hex) => (hex === '00' ? '\0' : '%'))),
  );
  lua.doStringSync(
    String.raw`
      io.input('/input.txt')
      local send, quote = __arg_write, { ['\0'] = '%00', ['%'] = '%25' }
      __arg_write = nil
      local function write(text)
        send((string.gsub(text, '[%z%%]', quote)))
      end
      print = function(...)
        local t = {}
        for i = 1, select('#', ...) do t[i] = tostring(select(i, ...)) end
        write(table.concat(t, '\t') .. '\n')
      end
      io.write = function(...)
        for i = 1, select('#', ...) do write(tostring(select(i, ...))) end
      end
      os.execute = nil
      io.popen = nil
    `,
  );
  harden();
  send({ kind: 'running' });
  try {
    lua.doStringSync(code);
  } finally {
    lua.global.close();
  }
}
async function executeSQL(code, dbBytes) {
  const SQL = await readyRuntime('sql');
  harden();
  const db = dbBytes ? new SQL.Database(new Uint8Array(dbBytes)) : new SQL.Database();
  const decodeText = new TextDecoder('utf-8', { ignoreBOM: true });
  const tables = [];
  let rowsCount = 0;
  send({ kind: 'running' });
  try {
    for (const stmt of db.iterateStatements(code)) {
      const columns = stmt.getColumnNames(),
        rows = [];
      while (stmt.step()) {
        if (++rowsCount > 10000) throw Error('查询结果超过 10,000 行，请用 LIMIT 缩小范围。');
        const row = stmt.get(null, { useBigInt: true }).map((v, index) => {
          if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : String(v);
          // get() identifies SQLite TEXT, but its string conversion stops at
          // NUL. The pinned getBlob(index) reads the full byte count.
          if (typeof v === 'string') return decodeText.decode(stmt.getBlob(index));
          if (v instanceof Uint8Array)
            return '0x' + Array.from(v, (x) => x.toString(16).padStart(2, '0')).join('');
          return v;
        });
        append(JSON.stringify(row) + '\n');
        rows.push(row);
      }
      if (columns.length) tables.push({ columns, rows });
      if (tables.length > 100) throw Error('结果表超过 100 个，请减少语句。');
    }
    const bytes = db.export();
    if (bytes.length > 16 * 1024 * 1024) throw Error('数据库超过 16 MB，无法导出。');
    send({ kind: 'database', bytes: bytes.buffer, tables }, [bytes.buffer]);
    if (!output) append('语句执行完成。\n');
  } finally {
    db.close();
  }
}
listen('message', async ({ data }) => {
  if (data.kind === 'prepare-runtime') {
    if (loaders.has(data.language)) await readyRuntime(data.language).catch(() => {});
    return;
  }
  try {
    if (data.kind === 'init') {
      language = data.language;
      if (
        typeof data.code !== 'string' ||
        typeof data.input !== 'string' ||
        encoder.encode(data.code).length > 262144 ||
        encoder.encode(data.input).length > 262144
      )
        throw Error('代码和输入分别最多 256 KB。');
      send({ kind: 'loading' });
      if (['javascript', 'python', 'lua', 'sql'].includes(language)) {
        const start = performance.now();
        await {
          javascript: executeJS,
          python: executePython,
          lua: executeLua,
          sql: (c) => executeSQL(c, data.database),
        }[language](data.code, data.input);
        elapsed = performance.now() - start;
        ended = true;
        snapshot('done');
        return;
      }
      if (!['brainfuck', 'ook', 'befunge', 'deadfish', 'whitespace', 'malbolge'].includes(language))
        throw Error('不支持的语言。');
      await prepareEsoteric(data.code, data.input);
      // A pause can arrive while the language module loads. Honour it before
      // run() clears the pause flag for a normal resume.
      if (ended || paused) {
        snapshot(ended ? 'done' : 'paused');
        return;
      }
      if (data.mode === 'step') {
        await tick();
        snapshot(ended ? 'done' : 'paused');
      } else await run();
    } else if (data.kind === 'pause') {
      paused = true;
    } else if (data.kind === 'run') await run();
    else if (data.kind === 'step' && !running && !ended) {
      await tick();
      snapshot(ended ? 'done' : 'paused');
    }
  } catch (e) {
    fail(e);
  }
});
