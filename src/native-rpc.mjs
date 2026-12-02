import http from 'node:http';
import https from 'node:https';

const methods = new Set(['ForkConversation', 'UpdateConversationAnnotations']);

export function nativeRpc(environment = process.env) {
  const address = environment.ANTIGRAVITY_LS_ADDRESS?.trim();
  const token = environment.ANTIGRAVITY_CSRF_TOKEN?.trim();
  if (!address || !token || /[\r\n]/.test(token)) return null;
  let url;
  try { url = new URL(address.includes('://') ? address : 'http://' + address); }
  catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      !url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  const transport = url.protocol === 'https:' ? https : http;
  const hostname = url.hostname === '[::1]' ? '::1' : url.hostname === 'localhost' ? '127.0.0.1' : url.hostname;
  return (method, params) => {
    if (!methods.has(method)) throw Error('method');
    const body = JSON.stringify(params);
    return new Promise((resolve, reject) => {
      const end = (kind) => reject(Error(kind));
      const req = transport.request({
        hostname, port: url.port, path: '/exa.language_server_pb.LanguageServerService/' + method,
        method: 'POST', signal: AbortSignal.timeout(35000), agent: false,
        ...(url.protocol === 'https:' && url.hostname === 'localhost' ? { servername: 'localhost' } : {}),
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
          'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': token },
      }, (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.destroy();
          end('native_rejected');
          return;
        }
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (part) => {
          text += part;
          if (text.length > 65536) { res.destroy(); end('native_ambiguous'); }
        });
        res.on('error', () => end('native_ambiguous'));
        res.once('end', () => {
          try { resolve(JSON.parse(text)); } catch { end('native_ambiguous'); }
        });
      });
      req.on('error', () => end('native_ambiguous'));
      req.end(body);
    });
  };
}
