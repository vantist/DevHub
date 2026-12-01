// 最小的 DNS 線上格式（UDP）查詢：只為了看本機解析器對 A 查詢的完整回應（rcode 與 authority 的 SOA）。
// Node 的 dns 模組不回傳 authority 段，所以無法分辨「本機 DNS 的負面快取」與「DNS rebinding 防護」，這裡自己組封包與解析。
import dgram from 'node:dgram';
import dns from 'node:dns';
import net from 'node:net';

const TYPE_A = 1, TYPE_SOA = 6;

/** 組 DNS 查詢封包：RD=1、一個問題（IN）。 */
export function buildQuery(name, qtype = TYPE_A, id = Math.floor(Math.random() * 0x10000)) {
  const parts = [Buffer.from([id >> 8, id & 255, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0])];
  for (const label of name.replace(/\.$/, '').split('.')) { const b = Buffer.from(label, 'ascii'); parts.push(Buffer.from([b.length]), b); }
  parts.push(Buffer.from([0, qtype >> 8, qtype & 255, 0, 1]));
  return Buffer.concat(parts);
}

/** 讀網域名稱（含壓縮指標），回傳 [名稱, 下一個欄位的位置]。 */
function readName(buf, off) {
  const labels = []; let next = -1, p = off;
  for (let hops = 0; hops < 32; hops++) {
    if (p >= buf.length) throw new Error('DNS 回應格式不正確');
    const len = buf[p];
    if (len === 0) return [labels.join('.'), next < 0 ? p + 1 : next];
    if ((len & 0xc0) === 0xc0) { if (next < 0) next = p + 2; p = ((len & 0x3f) << 8) | buf[p + 1]; continue; }
    labels.push(buf.toString('ascii', p + 1, p + 1 + len)); p += 1 + len;
  }
  throw new Error('DNS 回應的名稱壓縮迴圈');
}

/** 解析 DNS 回應：id、rcode、answer 與 authority 段（A 紀錄的位址；SOA 的 ttl 與 minimum）。 */
export function parseResponse(buf) {
  if (buf.length < 12) throw new Error('DNS 回應太短');
  const flags = buf.readUInt16BE(2), counts = [4, 6, 8].map((o) => buf.readUInt16BE(o));
  let off = 12;
  for (let i = 0; i < counts[0]; i++) off = readName(buf, off)[1] + 4;
  const section = (n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      let name; [name, off] = readName(buf, off);
      const type = buf.readUInt16BE(off), ttl = buf.readUInt32BE(off + 4), len = buf.readUInt16BE(off + 8), rd = off + 10, rr = { name, type, ttl };
      if (type === TYPE_A && len === 4) rr.address = [...buf.subarray(rd, rd + 4)].join('.');
      if (type === TYPE_SOA) rr.minimum = buf.readUInt32BE(readName(buf, readName(buf, rd)[1])[1] + 16); // MNAME、RNAME 之後依序是 serial、refresh、retry、expire、minimum
      out.push(rr); off = rd + len;
    }
    return out;
  };
  return { id: buf.readUInt16BE(0), rcode: flags & 15, answers: section(counts[1]), authority: section(counts[2]) };
}

/** 送出 UDP 查詢並等對應 id 的回應。server 為 dns.getServers() 的格式（IPv4、IPv6、`[v6]:port`、`v4:port`）。 */
export function udpQuery(server, packet, timeoutMs = 3000) {
  const m = /^\[(.+)\]:(\d+)$/.exec(server) || /^(\d+\.\d+\.\d+\.\d+):(\d+)$/.exec(server);
  const host = m ? m[1] : server, port = m ? Number(m[2]) : 53;
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket(net.isIPv6(host) ? 'udp6' : 'udp4');
    let settled = false; // timeout、error、message、send 回呼可能重複觸發；重複 close() 會丟出未捕獲例外
    const done = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); try { sock.close(); } catch { /* 已關閉 */ } fn(v); };
    const timer = setTimeout(() => done(reject, new Error(`DNS 查詢逾時（${server}）`)), timeoutMs);
    sock.on('error', (e) => done(reject, e));
    sock.on('message', (msg) => { if (msg.length >= 2 && msg.readUInt16BE(0) === packet.readUInt16BE(0)) done(resolve, msg); });
    sock.send(packet, port, host, (e) => { if (e) done(reject, e); });
  });
}

/**
 * 直接問本機設定的 DNS 解析器 A 紀錄（走它的快取）。依序試每個解析器，第一個有回應的為準；全部失敗回 null。
 * @returns {Promise<null | {rcode:number, addrs:string[], soa:null | {ttl:number, minimum:number}}>}
 *   soa：authority 段的 SOA；解析器的負面快取會帶它，ttl 是剩餘的快取秒數，minimum 是區域的負面 TTL。
 */
export async function queryLocalA(name, { servers = dns.getServers(), timeoutMs = 3000, send = udpQuery } = {}) {
  for (const server of servers) {
    try {
      const r = parseResponse(await send(server, buildQuery(name, TYPE_A), timeoutMs));
      const soa = r.authority.find((x) => x.type === TYPE_SOA);
      return { rcode: r.rcode, addrs: r.answers.filter((a) => a.type === TYPE_A).map((a) => a.address), soa: soa ? { ttl: soa.ttl, minimum: soa.minimum } : null };
    } catch { /* 這個解析器沒回應或格式不對，換下一個 */ }
  }
  return null;
}
