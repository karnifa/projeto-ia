// Visium — anunciador mDNS (zero deps): responde no grupo 224.0.0.251:5353
// com o IPv4 desta máquina para <nome>.local (e para o nome puro). É o que
// faz "http://visium.local" funcionar em qualquer aparelho da rede sem
// config — Windows e Apple resolvem .local nativo. Só o protocolo DNS, na
// mão: question parseado, resposta = header ecoado + questão + RR tipo A.
import { createSocket } from "node:dgram";
import { networkInterfaces } from "node:os";

const GROUP = "224.0.0.251";
const PORT = 5353;
const TTL_S = 120;
const QTYPE_A = 1;
const QTYPE_ANY = 255;
const CLASS_IN = 1;
const CLASS_ANY = 255;

/** Primeiro IPv4 não-loopback — o endereço que os outros veem. */
function lanIpv4(): string | null {
  for (const nets of Object.values(networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === "IPv4" && !net.internal && net.address) return net.address;
    }
  }
  return null;
}

/** Questão do pacote: nome (labels até a raiz) + offset de QTYPE/QCLASS. */
function parseQuestion(buf: Buffer): { name: string; end: number } | null {
  const labels: string[] = [];
  let i = 12; // header DNS tem 12 bytes fixos
  for (;;) {
    if (i >= buf.length) return null;
    const len = buf[i] as number;
    if (len === 0) {
      i += 1;
      break;
    }
    if (len > 63) return null; // ponteiro/compressão — não aparece em query
    if (i + 1 + len > buf.length) return null;
    labels.push(buf.subarray(i + 1, i + 1 + len).toString("ascii"));
    i += 1 + len;
  }
  return { name: labels.join(".").toLowerCase(), end: i };
}

/** Resposta: header (ID ecoado, QR+AA+RA) + questão de volta + RR A. */
function buildResponse(question: Buffer, ip: string, id: Buffer): Buffer {
  const head = Buffer.alloc(12);
  id.copy(head, 0, 0, 2);
  head.writeUInt16BE(0x8400, 2);
  head.writeUInt16BE(1, 4); // qdcount
  head.writeUInt16BE(1, 6); // ancount
  const rr = Buffer.alloc(16);
  rr.writeUInt16BE(0xc00c, 0); // ponteiro para o nome na questão
  rr.writeUInt16BE(QTYPE_A, 2);
  rr.writeUInt16BE(0x8001, 4); // classe IN + cache-flush
  rr.writeUInt32BE(TTL_S, 6);
  rr.writeUInt16BE(4, 10);
  Buffer.from(ip.split(".").map(Number)).copy(rr, 12);
  return Buffer.concat([head, question, rr]);
}

/** Announcement (ID 0, sem consulta): questão sintética + mesmo RR A. */
function buildAnnouncement(name: string, ip: string): Buffer {
  const parts = name.split(".");
  const nameLen = parts.reduce((n, p) => n + 1 + p.length, 1);
  const question = Buffer.alloc(nameLen + 4);
  let o = 0;
  for (const p of parts) {
    question.writeUInt8(p.length, o);
    o += 1;
    question.write(p, o, "ascii");
    o += p.length;
  }
  question.writeUInt8(0, o); // raiz
  o += 1;
  question.writeUInt16BE(QTYPE_A, o);
  o += 2;
  question.writeUInt16BE(CLASS_IN, o);
  return buildResponse(question, ip, Buffer.alloc(2));
}

/**
 * Sobe o responder: bind 5353 (share com o mDNS do Windows via reuseAddr),
// entra no grupo na interface do LAN, anuncia 2x e responde consultas.
 * Falha aqui é logada — o app segue sem mDNS.
 */
export function startMdns(name: string, log: (msg: string) => void = (m) => console.log(m)): void {
  const full = `${name.toLowerCase()}.local`;
  const wanted = new Set([full, name.toLowerCase()]); // nome puro também (alguns resolvem)
  const socket = createSocket({ type: "udp4", reuseAddr: true });

  socket.on("message", (msg: Buffer, rinfo) => {
    if (msg.length < 12) return;
    if ((msg.readUInt16BE(2) & 0x8000) !== 0) return; // é resposta, não consulta
    if (msg.readUInt16BE(4) !== 1) return; // só consultas simples
    const q = parseQuestion(msg);
    if (!q || !wanted.has(q.name)) return;
    const qtype = msg.readUInt16BE(q.end);
    const qclass = msg.readUInt16BE(q.end + 2);
    if (qtype !== QTYPE_A && qtype !== QTYPE_ANY) return;
    if (qclass !== CLASS_IN && qclass !== CLASS_ANY) return;
    const ip = lanIpv4(); // reconsulta a cada resposta — IP DHCP pode ter mudado
    if (!ip) return;
    const answer = buildResponse(msg.subarray(12, q.end + 4), ip, msg.subarray(0, 2));
    socket.send(answer, 0, answer.length, PORT, rinfo.address);
  });

  socket.on("error", (err: Error) => {
    log(`[visium] mdns: ${err.message} — seguindo sem`);
    socket.close();
  });

  socket.bind(PORT, "0.0.0.0", () => {
    const ip = lanIpv4();
    if (ip) {
      try {
        socket.addMembership(GROUP, ip);
      } catch {
        // sem membership ninguém pergunta — respostas unicast ainda valeriam
      }
    }
    socket.setMulticastLoopback(false); // não ecoar os próprios announcements
    if (ip) {
      const announcement = buildAnnouncement(full, ip);
      socket.send(announcement, 0, announcement.length, PORT, GROUP);
      setTimeout(() => socket.send(announcement, 0, announcement.length, PORT, GROUP), 1000).unref();
    }
    log(`[visium] mdns: ${full} -> ${ip ?? "?"} (grupo ${GROUP}:${PORT})`);
  });
}