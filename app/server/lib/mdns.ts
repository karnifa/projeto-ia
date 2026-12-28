// Visium — anunciador mDNS (zero deps): responde no grupo 224.0.0.251:5353
// com o IPv4 desta máquina para <nome>.local (e para o nome puro). É o que
// permite resolver "http://visium.local" em clientes com mDNS sem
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
      if (net.family === "IPv4" && !net.internal && net.address && !net.address.startsWith("169.254.")) return net.address;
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
  if(i+4>buf.length) return null;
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
 * entra no grupo na interface do LAN, anuncia e responde consultas.
 * Self-heal: re-join IGMP a cada 30s + re-anuncia a cada 60s (membership pode
 * morrer em silêncio) e socket que erra reboota em 30s. Falha é logada — o
 * app segue sem mDNS.
 */
export function startMdns(name: string, log: (msg: string) => void = (m) => console.log(m)): void {
  const full = `${name.toLowerCase()}.local`;
  const wanted = new Set([full, name.toLowerCase()]); // nome puro também (alguns resolvem)
  const socket = createSocket({ type: "udp4", reuseAddr: true });
  let timers: ReturnType<typeof setInterval>[] = [];

  socket.on("message", (msg: Buffer, rinfo) => {
    if (msg.length < 12) return;
    if ((msg.readUInt16BE(2) & 0x8000) !== 0) return; // é resposta, não consulta
    if (msg.readUInt16BE(4) !== 1) return; // só consultas simples
    const q = parseQuestion(msg);
    if (!q || !wanted.has(q.name)) return;
    const qtype = msg.readUInt16BE(q.end);
    const rawClass = msg.readUInt16BE(q.end + 2);
    const qclass = rawClass & 0x7fff;
    if (qtype !== QTYPE_A && qtype !== QTYPE_ANY) return;
    if (qclass !== CLASS_IN && qclass !== CLASS_ANY) return;
    const ip = lanIpv4(); // reconsulta a cada resposta — IP DHCP pode ter mudado
    if (!ip) return;
    const answer = buildResponse(msg.subarray(12, q.end + 4), ip, msg.subarray(0, 2));
    // RFC 6762: consultas legacy e QU recebem resposta unicast.
    if(rinfo.port!==PORT){
      answer.writeUInt16BE(CLASS_IN, q.end+8);
      answer.writeUInt32BE(10,q.end+10);
      socket.send(answer,rinfo.port,rinfo.address);
    } else if(rawClass & 0x8000) socket.send(answer,rinfo.port,rinfo.address);
    else {socket.setMulticastInterface(ip);socket.send(answer,PORT,GROUP);}
  });

  socket.on("error", (err: Error) => {
    log(`[visium] mdns: ${err.message} — reboot em 30s`);
    for (const t of timers) clearInterval(t);
    try {
      socket.close();
    } catch {
      // já fechado
    }
    setTimeout(() => startMdns(name, log), 30_000).unref();
  });

  socket.bind(PORT, "0.0.0.0", () => {
    // Sem setMulticastLoopback(false) de propósito: no Windows esse flag
    // mata a RECEPÇÃO multicast do socket (A/B comprovado — com a linha,
    // surdo mesmo com join OK; sem ela, recebe). O eco próprio é inofensivo:
    // announcements e respostas têm QR=1 e o handler já descarta.
    const ip = lanIpv4();
    if (ip) {
      socket.setMulticastInterface(ip);
      socket.setMulticastTTL(255);
      try {
        socket.addMembership(GROUP, ip);
      } catch {
        // o re-join periódico tenta de novo
      }
      const announcement = buildAnnouncement(full, ip);
      socket.send(announcement, 0, announcement.length, PORT, GROUP);
      log(`[visium] mdns: ${full} -> ${ip} (grupo ${GROUP}:${PORT})`);
    }
    // Self-heal: a membership do grupo pode ser perdida em silêncio pelo
    // adaptador/driver (o socket fica bound e surdo — capturado na primeira
    // noite), e os caches dos resolvers não podem envelhecer (TTL 120s).
    // Re-join IGMP a cada 30s + re-anuncia a cada 60s; IP reconsultado a
    // cada tick (DHCP).
    timers = [
      setInterval(() => {
        const cur = lanIpv4();
        if (!cur) return;
        try {
          socket.addMembership(GROUP, cur);
        } catch {
          // próximo tick
        }
      }, 30_000),
      setInterval(() => {
        const cur = lanIpv4();
        if (!cur) return;
        const a = buildAnnouncement(full, cur);
        try {
          socket.send(a, 0, a.length, PORT, GROUP);
        } catch {
          // próximo tick
        }
      }, 60_000),
    ];
  });
}
export function startLlmnr(name:string):void {
 const socket=createSocket({type:"udp4",reuseAddr:true});
 socket.on("error",e=>console.warn("[visium] llmnr:",e.message));
 socket.on("message",(msg,remote)=>{
  if(msg.length<12 || (msg.readUInt16BE(2)&0x8000) || msg.readUInt16BE(4)!==1)return;
  const q=parseQuestion(msg);if(!q || q.name!==name.toLowerCase() || msg.readUInt16BE(q.end)!==1)return;
  const ip=lanIpv4();if(!ip)return;
  const question=msg.subarray(12,q.end+4), answer=buildResponse(question,ip,msg.subarray(0,2));
  answer.writeUInt16BE(0x8000,2);answer.writeUInt16BE(1,q.end+8);answer.writeUInt32BE(30,q.end+10);
  socket.send(answer,remote.port,remote.address);
 });
 socket.bind(5355,"0.0.0.0",()=>{const ip=lanIpv4();if(ip){try{socket.addMembership("224.0.0.252",ip);}catch(e){console.warn(e);}}});
}
