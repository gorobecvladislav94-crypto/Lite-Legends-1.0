// Минимальный WebSocket-сервер (RFC 6455) без внешних пакетов: только текстовые кадры.
'use strict';
const crypto = require('crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD = 4096; // клиент шлёт только короткие команды

function encode(op, payload) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}

// Принимает соединение после проверок вызывающего. Возвращает { send, close }.
function accept(req, socket, { onMessage, onClose }) {
  const key = req.headers['sec-websocket-key'];
  if (!key || String(req.headers.upgrade).toLowerCase() !== 'websocket') { socket.destroy(); return null; }
  const acc = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + acc + '\r\n\r\n');
  socket.setNoDelay(true);
  let buf = Buffer.alloc(0), closed = false;

  function close(code = 1000) {
    if (closed) return;
    closed = true;
    const p = Buffer.alloc(2); p.writeUInt16BE(code);
    try { socket.write(encode(0x8, p)); } catch (e) { /* уже закрыт */ }
    socket.end();
    onClose();
  }
  function send(text) {
    if (closed || socket.destroyed) return;
    if (socket.writableLength > 48 * 1024) return; // клиент не успевает читать — пропускаем кадр
    socket.write(encode(0x1, Buffer.from(text, 'utf8')));
  }
  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2 && !closed) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; const big = buf.readBigUInt64BE(2); if (big > BigInt(MAX_PAYLOAD)) return close(1009); len = Number(big); off = 10; }
      if (len > MAX_PAYLOAD) return close(1009);
      if (!masked) return close(1002); // клиент обязан маскировать данные
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      if (!fin || op === 0x0) return close(1003);      // фрагментацию не поддерживаем
      if (op === 0x8) return close(1000);
      if (op === 0x9) socket.write(encode(0xA, data)); // ping → pong
      else if (op === 0x1) onMessage(data.toString('utf8'));
    }
  });
  socket.on('close', () => { if (!closed) { closed = true; onClose(); } });
  socket.on('error', () => socket.destroy());
  return { send, close };
}

module.exports = { accept };
