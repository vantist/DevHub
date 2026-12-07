// 本機自簽 CA（tls.mode = "local-ca"）與自備憑證（"custom"）。
// 只用 Node 內建 crypto：X.509 以最小的 DER 編碼器組出（ECDSA P-256 + SHA-256），不新增依賴、不呼叫 openssl。
// 根 CA 私鑰只存在 CA 目錄（0600），絕不進 log、API 回應或 repo；對外只提供根憑證路徑與指紋。
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto, { X509Certificate } from 'node:crypto';
import { ensurePrivateDir, writeSecret } from './certs.mjs';

export const MODES = ['letsencrypt', 'local-ca', 'custom'];
export const CA_DAYS = 3650;
export const LEAF_DAYS = 365;
const DAY_MS = 86_400_000;

/** 目前的憑證模式；未設定視為 letsencrypt（舊設定檔不需修改）。 */
export function tlsMode(tls = {}) {
  const m = tls.mode ?? 'letsencrypt';
  if (!MODES.includes(m)) throw new Error(`不支援的 tls.mode：${m}（支援：${MODES.join('、')}）`);
  return m;
}

// ---------- 最小 DER 編碼 ----------
const derLen = (n) => {
  if (n < 128) return Buffer.from([n]);
  const b = []; for (let x = n; x > 0; x = Math.floor(x / 256)) b.unshift(x & 255);
  return Buffer.from([0x80 | b.length, ...b]);
};
const tlv = (tag, ...c) => { const body = Buffer.concat(c); return Buffer.concat([Buffer.from([tag]), derLen(body.length), body]); };
const seq = (...c) => tlv(0x30, ...c);
const oid = (s) => {
  const p = s.split('.').map(Number), out = [p[0] * 40 + p[1]];
  for (const n of p.slice(2)) { const e = [n & 127]; for (let x = n >> 7; x > 0; x >>= 7) e.unshift((x & 127) | 128); out.push(...e); }
  return tlv(0x06, Buffer.from(out));
};
const posInt = (buf) => { let b = buf; while (b.length > 1 && b[0] === 0) b = b.subarray(1); return tlv(0x02, b[0] & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b); };
const utf8 = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
const bitString = (bytes, unused = 0) => tlv(0x03, Buffer.from([unused]), bytes);
const octet = (b) => tlv(0x04, b);
const time = (d) => {
  const p = (n, w = 2) => String(n).padStart(w, '0'), y = d.getUTCFullYear();
  const body = `${y < 2050 ? p(y % 100) : p(y, 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
  return tlv(y < 2050 ? 0x17 : 0x18, Buffer.from(body, 'ascii'));
};
const name = (cn, org) => seq(...[['2.5.4.10', org], ['2.5.4.3', cn]].filter(([, v]) => v).map(([o, v]) => tlv(0x31, seq(oid(o), utf8(v)))));
const ext = (o, value, critical = false) => seq(oid(o), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), octet(value));
const SIG_ALG = seq(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256

/** SKI：未壓縮 EC 公鑰點（0x04‖X‖Y）的 SHA-1，依 RFC 5280 的 subjectPublicKey 內容計算。 */
function keyId(publicKey) {
  const { x, y } = publicKey.export({ format: 'jwk' });
  return crypto.createHash('sha1').update(Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')])).digest();
}

const pem = (label, der) => `-----BEGIN ${label}-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;
const genKey = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

/** SAN 清單：主機、其萬用子網域、額外網域（proxy.domains）與它們的萬用子網域、localhost 與 loopback（去重）。 */
export function sanList(host, domains = []) {
  return [...new Set([host, `*.${host}`, ...domains.flatMap((d) => [d, `*.${d}`]), 'localhost', '*.localhost', '127.0.0.1', '::1'])];
}
const generalName = (v) => (net.isIP(v) ? tlv(0x87, Buffer.from(v.includes(':') ? ipv6Bytes(v) : v.split('.').map(Number))) : tlv(0x82, Buffer.from(v, 'ascii')));
function ipv6Bytes(v) {
  const [h, t = ''] = v.split('::'), a = h ? h.split(':') : [], b = t ? t.split(':') : [];
  const g = [...a, ...Array(8 - a.length - b.length).fill('0'), ...b].map((x) => parseInt(x, 16));
  return g.flatMap((x) => [x >> 8, x & 255]);
}

/** 組 TBSCertificate、簽章並輸出 PEM。 */
function buildCert({ subject, issuer, publicKey, signKey, issuerPublicKey, days, now, extensions }) {
  const serial = crypto.randomBytes(16); serial[0] &= 0x7f; serial[0] |= 0x01;
  const tbs = seq(
    tlv(0xa0, tlv(0x02, Buffer.from([2]))), posInt(serial), SIG_ALG, issuer,
    seq(time(new Date(now - 5 * 60_000)), time(new Date(now.getTime() + days * DAY_MS))), // notBefore 留 5 分鐘時鐘誤差
    subject, publicKey.export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(...extensions(keyId(publicKey), keyId(issuerPublicKey)))),
  );
  const sig = crypto.sign('sha256', tbs, signKey); // EC 預設輸出 DER 格式的 ECDSA-Sig-Value
  return pem('CERTIFICATE', seq(tbs, SIG_ALG, bitString(sig)));
}

/** 產生根 CA。 @returns {{cert:string, key:string}} PEM */
export function createRootCa({ now = new Date(), days = CA_DAYS } = {}) {
  const { publicKey, privateKey } = genKey();
  const n = name(`devhub Local CA ${crypto.randomBytes(2).toString('hex')}`, 'devhub');
  const cert = buildCert({
    subject: n, issuer: n, publicKey, signKey: privateKey, issuerPublicKey: publicKey, days, now,
    extensions: (ski) => [
      ext('2.5.29.19', seq(tlv(0x01, Buffer.from([0xff]))), true), // CA:TRUE
      ext('2.5.29.15', bitString(Buffer.from([0x06]), 1), true), // keyCertSign、cRLSign
      ext('2.5.29.14', octet(ski)),
    ],
  });
  return { cert, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** 用 CA 簽發伺服器憑證（含 SAN）。 @returns {{cert:string, key:string}} PEM */
export function issueLeaf({ ca, host, domains = [], now = new Date(), days = LEAF_DAYS }) {
  const caCert = new X509Certificate(ca.cert), caKey = crypto.createPrivateKey(ca.key);
  const { publicKey, privateKey } = genKey();
  const cert = buildCert({
    subject: name(host), issuer: extractSubject(caCert.raw),
    publicKey, signKey: caKey, issuerPublicKey: caCert.publicKey, days, now,
    extensions: (ski, aki) => [
      ext('2.5.29.19', seq(), true),
      ext('2.5.29.15', bitString(Buffer.from([0x80]), 7), true), // digitalSignature
      ext('2.5.29.37', seq(oid('1.3.6.1.5.5.7.3.1'))), // serverAuth
      ext('2.5.29.17', seq(...sanList(host, domains).map(generalName))),
      ext('2.5.29.14', octet(ski)),
      ext('2.5.29.35', seq(tlv(0x80, aki))),
    ],
  });
  return { cert, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}

/** 讀 DER 單一 TLV：回傳 {start, end, hdr}。 */
function readTlv(buf, at) {
  let l = buf[at + 1], hdr = 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + buf[at + 2 + i]; hdr = 2 + n; }
  return { start: at, hdr, end: at + hdr + l };
}
/** 取憑證 DER 內的 issuer／subject 原始位元組（簽發時 issuer 必須與 CA 的 subject 完全一致）。 */
function extractSubject(der) {
  const cert = readTlv(der, 0), tbs = readTlv(der, cert.start + cert.hdr);
  let at = tbs.start + tbs.hdr;
  if (der[at] === 0xa0) at = readTlv(der, at).end; // version
  at = readTlv(der, at).end; // serial
  at = readTlv(der, at).end; // signature alg
  at = readTlv(der, at).end; // issuer
  at = readTlv(der, at).end; // validity
  const s = readTlv(der, at);
  return der.subarray(s.start, s.end);
}

// ---------- CA 目錄 ----------
const CA_CERT = 'rootCA.pem', CA_KEY = 'rootCA-key.pem';
export const caCertPath = (dir) => path.join(dir, CA_CERT);

/**
 * 載入根 CA；不存在就建立（私鑰 0600、目錄 0700）。只有一半檔案時丟錯，
 * 不自動重建——重建會讓已安裝信任的舊根失效而且沒有任何提示。
 * @returns {{cert:string, key:string, created:boolean}}
 */
export function ensureLocalCa(dir, now = new Date()) {
  ensurePrivateDir(dir);
  const certFile = caCertPath(dir), keyFile = path.join(dir, CA_KEY);
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  let cert = read(certFile), key = read(keyFile), created = false;
  if (!cert && !key) {
    ({ cert, key } = createRootCa({ now }));
    try { fs.writeFileSync(keyFile, key, { mode: 0o600, flag: 'wx' }); } // wx：兩個程序同時建立時，後到者改讀先到者的
    catch (e) { if (e.code !== 'EEXIST') throw e; ({ cert, key } = { cert: read(certFile), key: read(keyFile) }); }
    if (key && !fs.existsSync(certFile)) fs.writeFileSync(certFile, cert, { mode: 0o644 });
    created = true;
  }
  if (!cert || !key) throw new Error(`本機 CA 檔案不完整：${dir} 需要同時有 ${CA_CERT} 與 ${CA_KEY}。若要重建請先刪除兩者（已安裝信任的舊根會失效）`);
  const x = new X509Certificate(cert);
  if (!x.checkPrivateKey(crypto.createPrivateKey(key))) throw new Error(`本機 CA 的憑證與私鑰不成對：${dir}`);
  if (new Date(x.validTo) <= now) throw new Error(`本機 CA 已過期（${x.validTo}）：請刪除 ${dir} 內的 ${CA_CERT}、${CA_KEY} 重建，並重新安裝信任`);
  return { cert, key, created };
}

/** 伺服器憑證是否由該 CA 簽發且涵蓋主機與每個額外網域（CA 重建、主機更名或新增網域後需重簽）。 */
export function leafMatchesCa(leafPem, caCertPem, host, domains = []) {
  try {
    const leaf = new X509Certificate(leafPem);
    return leaf.verify(new X509Certificate(caCertPem).publicKey) && [host, ...domains].every((h) => !!leaf.checkHost(h));
  } catch { return false; }
}

/** 憑證（PEM）沒涵蓋的主機名稱；自備憑證用來標示哪些額外網域「憑證未涵蓋」。 */
export function uncoveredHosts(certPem, hosts) {
  const x = new X509Certificate(certPem);
  return hosts.filter((h) => !x.checkHost(h));
}

/** 面板／CLI 顯示用的根 CA 資訊（只含路徑與指紋，不含私鑰）。 */
export function caInfo(dir) {
  const file = caCertPath(dir);
  try {
    const x = new X509Certificate(fs.readFileSync(file));
    return { dir, file, exists: true, notAfter: new Date(x.validTo).toISOString(), fingerprint: x.fingerprint256 };
  } catch (e) {
    if (e.code === 'ENOENT') return { dir, file, exists: false };
    throw e;
  }
}

/** 各平台把根 CA 加入系統信任的指令。只回傳文字，由使用者自行執行（需要 sudo 或系統確認視窗的步驟不自動提權）。 */
export function trustGuide(file, platform = process.platform) {
  const q = (s) => `"${s}"`;
  const guides = [
    { platform: 'macOS', id: 'darwin', steps: [
      { label: '加入系統鑰匙圈並信任（需要 sudo）', cmd: `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain ${q(file)}` },
      { label: '或只加入登入鑰匙圈（不需 sudo，會跳出授權視窗）', cmd: `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db ${q(file)}` },
      { label: '移除', cmd: `sudo security remove-trusted-cert -d ${q(file)}` },
    ] },
    { platform: 'Linux', id: 'linux', steps: [
      { label: 'Debian／Ubuntu（需要 sudo）', cmd: `sudo cp ${q(file)} /usr/local/share/ca-certificates/devhub-local-ca.crt && sudo update-ca-certificates` },
      { label: 'Fedora／RHEL（需要 sudo）', cmd: `sudo cp ${q(file)} /etc/pki/ca-trust/source/anchors/devhub-local-ca.pem && sudo update-ca-trust` },
      { label: 'Chrome／Firefox（NSS 資料庫，不需 sudo）', cmd: `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n devhub-local-ca -i ${q(file)}` },
    ] },
    { platform: 'Windows', id: 'win32', steps: [
      { label: '加入目前使用者的受信任根（不需系統管理員，會跳出確認視窗）', cmd: `certutil -addstore -user Root ${q(file)}` },
      { label: '加入本機電腦的受信任根（需要系統管理員的終端機）', cmd: `certutil -addstore Root ${q(file)}` },
    ] },
  ];
  guides.sort((a, b) => (b.id === platform) - (a.id === platform)); // 目前平台排最前面
  return { platform: guides.find((g) => g.id === platform)?.platform ?? platform, guides, node: `NODE_EXTRA_CA_CERTS=${q(file)}` };
}

// ---------- 自備憑證 ----------
/**
 * 讀取並驗證自備的 cert／key：金鑰要與憑證成對、尚未過期、涵蓋主機名稱（SAN）。
 * @returns {{key:string, cert:string, notAfter:Date, renewed:boolean}}
 */
export function loadCustomCert({ certFile, keyFile, host, now = new Date() }) {
  if (!certFile || !keyFile) throw new Error('tls.mode 為 custom 時必須設定 tls.certFile 與 tls.keyFile');
  const read = (f, what) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { throw new Error(`無法讀取${what}（${f}）：${e.code || e.message}`); } };
  const cert = read(certFile, '憑證'), key = read(keyFile, '私鑰');
  let x, k;
  try { x = new X509Certificate(cert); } catch { throw new Error(`憑證不是有效的 PEM：${certFile}`); }
  try { k = crypto.createPrivateKey(key); } catch { throw new Error(`私鑰不是有效的未加密 PEM：${keyFile}`); }
  if (!x.checkPrivateKey(k)) throw new Error('私鑰與憑證不成對');
  const notAfter = new Date(x.validTo);
  if (notAfter <= now) throw new Error(`憑證已過期（${x.validTo}）`);
  if (host && !x.checkHost(host)) throw new Error(`憑證不涵蓋 ${host}（SAN：${x.subjectAltName || '無'}）`);
  return { key, cert, notAfter, renewed: true };
}
