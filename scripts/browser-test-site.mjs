import { createDevServer, closeDevServer } from './server.mjs';

// Windows may assign a low dynamic port. Keep the OS allocator, but never
// hand a browser a privileged port or a port forbidden for HTTP by Fetch.
// https://fetch.spec.whatwg.org/#port-blocking
const blockedPorts = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
]);

export function usableTestPort(port) {
  return port >= 1024 && !blockedPorts.has(port);
}

// Each test owns a fresh loopback server, without SMTP, online queries or a
// dependency on a developer's existing port. Browser contexts remain isolated.
export async function startBrowserTestSite({ env = {} } = {}) {
  for (let i = 0; i < 12; i++) {
    const server = await listen(env);
    const { port } = server.address();
    if (usableTestPort(port))
      return {
        base: `http://127.0.0.1:${port}`,
        close: () => closeDevServer(server),
      };
    await closeDevServer(server);
  }
  throw Error('未获得浏览器可用的本机测试端口。');
}

async function listen(env) {
  const server = createDevServer({
    env,
    feedbackStarter: async () => ({ state: 'unconfigured', close: async () => {} }),
    onlineQueryFactory: () => ({ handle: () => false, close() {} }),
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
  } catch (error) {
    await closeDevServer(server);
    throw error;
  }
  return server;
}
