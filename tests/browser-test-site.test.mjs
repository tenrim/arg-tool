import test from 'node:test';
import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { startBrowserTestSite, usableTestPort } from '../scripts/browser-test-site.mjs';

test('HTTP tests avoid restricted ports including SIP', () => {
  for (const port of [80, 5060, 5061, 6667]) assert.equal(usableTestPort(port), false);
  assert.equal(usableTestPort(8080), true);
});

test('a browser-blocked allocation is released before handing out the test site', async (t) => {
  const address = Server.prototype.address;
  let first;
  const probe = t.mock.method(Server.prototype, 'address', function () {
    const result = address.call(this);
    if (result && (!first || first === this)) {
      first = this;
      return { ...result, port: 6667 };
    }
    return result;
  });
  const site = await startBrowserTestSite();
  try {
    probe.mock.restore();
    assert.equal(first.listening, false);
    assert.notEqual(new URL(site.base).port, '6667');
    assert.equal((await fetch(site.base)).status, 200);
  } finally {
    await site.close();
  }
});

test('browser sites use distinct ephemeral ports and close their own resources', async () => {
  const first = await startBrowserTestSite(),
    second = await startBrowserTestSite();
  try {
    assert.notEqual(first.base, second.base);
    assert.equal((await fetch(first.base)).status, 200);
    assert.equal((await fetch(second.base)).status, 200);
    await first.close();
    await assert.rejects(fetch(first.base));
    assert.equal((await fetch(second.base)).status, 200);
  } finally {
    await first.close();
    await second.close();
  }
});
