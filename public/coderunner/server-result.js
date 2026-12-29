// The sandbox and the browser both consume the phase reports from runner.py.
// An empty stdout is valid. A missing phase or a contradictory exit status is not.
function phase(value) {
  return (
    value &&
    typeof value.stdout === 'string' &&
    typeof value.stderr === 'string' &&
    Number.isInteger(value.exitCode) &&
    Number.isInteger(value.elapsed) &&
    value.elapsed >= 0 &&
    [null, 'timeout', 'output_limit'].includes(value.reason)
  );
}

const failed = (value) => value.exitCode !== 0 || value.reason !== null;

export function validCodeResult(result) {
  if (typeof result?.version !== 'string' || !result.version) return false;
  if (result.compile !== null) {
    if (!phase(result.compile)) return false;
    if (failed(result.compile)) return result.status === 'compile_error' && result.run === null;
  }
  return Boolean(
    phase(result.run) && result.status === (failed(result.run) ? 'runtime_error' : 'ok'),
  );
}
