// ローカル中継プロキシ (raw socket 版): 認証なしで受けて、env の egress プロキシへ Basic 認証付きでチェーンする
// 認証情報は実行時に env から読む (ファイルには書かない)。1 リクエストの異常で落ちないよう握りつぶす。
import net from 'node:net';

process.on('uncaughtException', (e) => console.error('uncaught:', e.message));

const up = new URL(process.env.https_proxy || process.env.HTTPS_PROXY);
const AUTH = 'Basic ' + Buffer.from(`${decodeURIComponent(up.username)}:${decodeURIComponent(up.password)}`).toString('base64');
const UP_HOST = up.hostname;
const UP_PORT = Number(up.port);

function handleConnect(client, target, rest) {
  const upstream = net.connect(UP_PORT, UP_HOST, () => {
    upstream.write(
      `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: ${AUTH}\r\nProxy-Connection: Keep-Alive\r\n\r\n`
    );
  });
  // ハングしたトンネルが溜まらないよう、上流応答が無ければ切る
  upstream.setTimeout(20000, () => upstream.destroy());
  client.setTimeout(20000, () => client.destroy());
  let buf = Buffer.alloc(0);
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const idx = buf.indexOf('\r\n\r\n');
    if (idx === -1) return;
    upstream.off('data', onData);
    const statusLine = buf.subarray(0, buf.indexOf('\r\n')).toString('latin1');
    if (!/ 200 /.test(statusLine)) {
      client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
      upstream.end();
      return;
    }
    upstream.setTimeout(0);
    client.setTimeout(0);
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    const extra = buf.subarray(idx + 4);
    if (extra.length) client.write(extra);
    if (rest.length) upstream.write(rest);
    upstream.pipe(client);
    client.pipe(upstream);
  };
  upstream.on('data', onData);
  upstream.on('error', () => client.end());
  client.on('error', () => upstream.end());
}

function handlePlainHttp(client, headText, rest) {
  const lines = headText.split('\r\n');
  const newHead = [lines[0], ...lines.slice(1), `Proxy-Authorization: ${AUTH}`].join('\r\n') + '\r\n\r\n';
  const upstream = net.connect(UP_PORT, UP_HOST, () => {
    upstream.write(newHead, 'latin1');
    if (rest.length) upstream.write(rest);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on('error', () => client.end());
  client.on('error', () => upstream.end());
}

const server = net.createServer((client) => {
  client.on('error', () => {});
  let buf = Buffer.alloc(0);
  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    const idx = buf.indexOf('\r\n\r\n');
    if (idx === -1) return;
    client.off('data', onData);
    const headText = buf.subarray(0, idx).toString('latin1');
    const rest = buf.subarray(idx + 4);
    const firstLine = headText.split('\r\n')[0];
    const [method, target] = firstLine.split(' ');
    try {
      if (method === 'CONNECT') handleConnect(client, target, rest);
      else handlePlainHttp(client, headText, rest);
    } catch (e) {
      console.error('handle error:', e.message);
      client.end();
    }
  };
  client.on('data', onData);
});

server.listen(18080, '127.0.0.1', () => console.log('local proxy on 127.0.0.1:18080'));
