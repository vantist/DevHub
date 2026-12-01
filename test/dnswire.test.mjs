import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, parseResponse, queryLocalA } from '../src/server/dnswire.mjs';

/** 組一個 DNS 回應（含問題段）。rr 為 { type, ttl, rdata:Buffer }，名稱一律用壓縮指標指回問題段。 */
function response({ id, rcode = 0, name = 'me.duckdns.org', answers = [], authority = [] }) {
  const q = buildQuery(name, 1, id), body = q.subarray(12);
  const head = Buffer.from(q.subarray(0, 12)); head.writeUInt16BE(0x8180 | rcode, 2); head.writeUInt16BE(answers.length, 6); head.writeUInt16BE(authority.length, 8);
  const rr = ({ type, ttl, rdata }) => { const b = Buffer.alloc(12 + rdata.length); b.writeUInt16BE(0xc00c, 0); b.writeUInt16BE(type, 2); b.writeUInt16BE(1, 4); b.writeUInt32BE(ttl, 6); b.writeUInt16BE(rdata.length, 10); rdata.copy(b, 12); return b; };
  return Buffer.concat([head, body, ...answers.map(rr), ...authority.map(rr)]);
}
const name = (s) => Buffer.concat([...s.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
const soa = (ttl, minimum) => { const nums = Buffer.alloc(20); nums.writeUInt32BE(minimum, 16); return { type: 6, ttl, rdata: Buffer.concat([name('ns1.duckdns.org'), name('hostmaster.duckdns.org'), nums]) }; };

test('buildQuery／parseResponse：A 紀錄答案、SOA（含名稱壓縮）與 rcode', () => {
  const q = buildQuery('me.duckdns.org', 1, 0x1234);
  assert.equal(q.readUInt16BE(0), 0x1234); assert.equal(q.readUInt16BE(4), 1);
  const a = parseResponse(response({ id: 0x1234, answers: [{ type: 1, ttl: 60, rdata: Buffer.from([127, 0, 0, 1]) }] }));
  assert.equal(a.rcode, 0); assert.deepEqual(a.answers.map((x) => x.address), ['127.0.0.1']); assert.equal(a.authority.length, 0);
  const n = parseResponse(response({ id: 1, authority: [soa(432, 600)] }));
  assert.deepEqual(n.answers, []); assert.equal(n.authority[0].type, 6); assert.equal(n.authority[0].ttl, 432); assert.equal(n.authority[0].minimum, 600);
  assert.equal(parseResponse(response({ id: 1, rcode: 3, authority: [soa(10, 600)] })).rcode, 3);
  assert.throws(() => parseResponse(Buffer.alloc(5)), /太短/);
});

test('queryLocalA：負面快取（NOERROR、無答案、帶 SOA）、有答案、換下一個解析器、全部失敗回 null；不碰網路', async () => {
  const seen = [];
  const send = (map) => async (server, packet) => { seen.push(server); const r = map[server]; if (r instanceof Error) throw r; return r(packet.readUInt16BE(0)); };
  const neg = await queryLocalA('me.duckdns.org', { servers: ['10.0.0.1'], send: send({ '10.0.0.1': (id) => response({ id, authority: [soa(432, 600)] }) }) });
  assert.deepEqual(neg, { rcode: 0, addrs: [], soa: { ttl: 432, minimum: 600 } });
  const ok = await queryLocalA('me.duckdns.org', { servers: ['10.0.0.2', '10.0.0.3'], send: send({ '10.0.0.2': new Error('timeout'), '10.0.0.3': (id) => response({ id, answers: [{ type: 1, ttl: 60, rdata: Buffer.from([127, 0, 0, 1]) }] }) }) });
  assert.deepEqual(ok, { rcode: 0, addrs: ['127.0.0.1'], soa: null }); assert.deepEqual(seen.slice(-2), ['10.0.0.2', '10.0.0.3']);
  assert.equal(await queryLocalA('x.test', { servers: ['10.0.0.9'], send: send({ '10.0.0.9': new Error('timeout') }) }), null);
  assert.equal(await queryLocalA('x.test', { servers: [], send: send({}) }), null);
});

test('udpQuery：逾時後又收到訊息或錯誤，不會重複關閉 socket 而丟未捕獲例外', async () => {
  const { udpQuery } = await import('../src/server/dnswire.mjs');
  const packet = buildQuery('x.test', 1, 7);
  await assert.rejects(udpQuery('127.0.0.1:9', packet, 30), /逾時|ECONNREFUSED|ENETUNREACH/);
  await new Promise((r) => setTimeout(r, 80)); // 等晚到的事件；若有重複 close 會變成 uncaughtException 讓測試失敗
});
