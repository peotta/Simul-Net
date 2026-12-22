// Modelo do simulador de VPN: endereços, tamanhos, temporizadores, janela antirrepetição e tabela de pares, com os construtores
// dos campos do IKEv2 (RFC 7296), do ESP (RFC 4303 e RFC 4106) e do WireGuard (artigo oficial, seção 5.4).
// Simplificações (detalhadas na aba Referência): valores criptográficos ilustrativos e determinísticos, sem criptografia real.
import { hex, type Field } from '../../sim-core';

/** Redes internas privadas e endereços externos de documentação (RFC 5737). */
export const IP = {
  pca: '10.1.0.10',
  srv: '10.2.0.20',
  srvc: '10.3.0.30',
  gwa: '192.0.2.1',
  gwb: '203.0.113.1',
  gwc: '198.51.100.33',
  hosta: '192.0.2.10',
  hostb: '203.0.113.20',
  /** GW-A atrás de NAT: endereço privado e o endereço público do NAT. */
  gwaPriv: '192.168.50.2',
  nat: '198.51.100.7',
  /** Notebook do acesso remoto: endereço interno do túnel e os endereços externos em cada rede. */
  nbTun: '10.8.0.2',
  nb1: '192.0.2.50',
  nb2: '198.51.100.77',
  web: '198.51.100.80',
  dns: '198.51.100.53',
  att: '198.51.100.66',
};

// ---- temporização (ms) ----
/** Atraso de ida na Internet e na rede local, ilustrativos. */
export const T_NET = 20;
export const T_LAN = 0.5;
/** Temporizadores do WireGuard (artigo, seção 6.1). */
export const WG_T = { rekeyAfter: 120000, rejectAfter: 180000, rekeyAttempt: 90000, rekeyTimeout: 5000, keepalive: 10000 };
/** NAT-keepalive: 20 s por padrão (RFC 3948, seção 4). */
export const NAT_KEEPALIVE = 20000;
/** Retransmissão do IKE: a RFC 7296 (seção 2.1) só exige espera crescente; o valor inicial e o número de envios são ilustrativos. */
export const IKE_RETRY = 1000;
export const IKE_TRIES = 6;
/** Vida da Child SA: política local de cada lado (RFC 7296, seção 2.8); valor ilustrativo de 1 h. */
export const SA_LIFE = 3600000;
/** Negociações abertas a partir das quais o respondedor exige o cookie: política local, valor ilustrativo. */
export const COOKIE_THRESHOLD = 4;

const f1 = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', ',');
/** Tempo simulado em escala humana. */
export function fmtTime(ms: number): string {
  if (ms < 1000) return f1(ms) + ' ms';
  if (ms < 60000) return f1(ms / 1000) + ' s';
  if (ms < 3600000) return f1(ms / 60000) + ' min';
  return f1(ms / 3600000) + ' h';
}

// ---- tamanhos (bytes) ----
export const ETH = 14;
export const IPH = 20;
export const UDPH = 8;
export const MTU = 1500;
/** ESP com AES-GCM: SPI e sequência 8, IV 8 (RFC 4106, seção 3.1), Pad Length e Next Header 2, ICV 16 (seção 6). */
export const ESP = { hdr: 8, iv: 8, trailer: 2, icv: 16 };

/** Preenchimento do ESP: Pad Length e Next Header terminam em múltiplo de 4 bytes (RFC 4303, seção 2.4). */
export const espPad = (n: number): number => (4 - ((n + ESP.trailer) % 4)) % 4;
const espBody = (n: number) => ESP.hdr + ESP.iv + n + espPad(n) + ESP.trailer + ESP.icv;
/** Pacote IPv4 externo do ESP em modo túnel; com natt, o cabeçalho UDP da RFC 3948. */
export const espTunnel = (inner: number, natt = false): number => IPH + (natt ? UDPH : 0) + espBody(inner);
/** Modo transporte: o cabeçalho IP original fica de fora e só o conteúdo é cifrado. */
export const espTransport = (packet: number): number => IPH + espBody(packet - IPH);

/** Mensagens do WireGuard, sem UDP e IP: soma dos campos das seções 5.4.2, 5.4.3, 5.4.7 e 5.4.6 (dados sem conteúdo). */
export const WG_LEN = { init: 4 + 4 + 32 + 48 + 28 + 16 + 16, resp: 4 + 4 + 4 + 32 + 16 + 16 + 16, cookie: 4 + 4 + 24 + 32, data0: 4 + 4 + 8 + 16 };
/** Preenchimento até múltiplo de 16 (seção 5.4.6), sem passar da MTU do túnel. */
export const wgPad = (inner: number, mtu = 1420): number => Math.min(Math.ceil(inner / 16) * 16, Math.max(mtu, inner)) - inner;
/** Pacote IP externo de uma mensagem de dados do WireGuard. */
export const wgData = (inner: number, v6 = false, mtu = 1420): number => (v6 ? 40 : IPH) + UDPH + WG_LEN.data0 + inner + wgPad(inner, mtu);

/** Maior pacote interno que cabe num enlace de 1500 bytes. */
export function maxInner(k: 'esp' | 'esp-natt' | 'wg' | 'wg-v6'): number {
  const f = { esp: (n: number) => espTunnel(n), 'esp-natt': (n: number) => espTunnel(n, true), wg: (n: number) => wgData(n, false, n), 'wg-v6': (n: number) => wgData(n, true, n) }[k];
  let m = 0;
  for (let n = 1; n <= MTU; n++) if (f(n) <= MTU) m = n;
  return m;
}
/** MTU da interface do WireGuard: cabe mesmo com IPv6 externo (é a do exemplo do artigo, seção 4). */
export const WG_MTU = maxInner('wg-v6');

// ---- janela antirrepetição (RFC 4303, seção 3.4.3) ----
export class ReplayWindow {
  readonly size: number;
  right = 0;
  private seen = new Set<number>();
  constructor(size = 64) {
    if (size < 32) throw new Error('a janela mínima é de 32 pacotes');
    this.size = size;
  }
  get left(): number {
    return Math.max(1, this.right - this.size + 1);
  }
  /** Conferência preliminar, antes da integridade: não altera a janela. */
  check(seq: number): 'ok' | 'repetido' | 'antigo' {
    if (seq < this.left) return 'antigo';
    return this.seen.has(seq) ? 'repetido' : 'ok';
  }
  /** Só depois de o ICV conferir. */
  accept(seq: number): void {
    this.seen.add(seq);
    this.right = Math.max(this.right, seq);
  }
}

// ---- tabela de pares do WireGuard (artigo, seção 2) ----
export interface PeerRow {
  peer: string;
  ips: string[];
}
const toInt = (ip: string): number => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
export const inNet = (ip: string, cidr: string): boolean => {
  const [n, l] = cidr.split('/');
  const size = 2 ** (32 - Number(l));
  return Math.floor(toInt(ip) / size) === Math.floor(toInt(n) / size);
};
/** Par escolhido pelo prefixo mais específico, ou undefined se nenhum contém o endereço. */
export function lookupPeer(t: PeerRow[], ip: string): string | undefined {
  let best: { peer: string; len: number } | undefined;
  t.forEach((r) => r.ips.forEach((c) => {
    const len = Number(c.split('/')[1]);
    if (inNet(ip, c) && (!best || len > best.len)) best = { peer: r.peer, len };
  }));
  return best?.peer;
}

// ---- IKEv2: cargas com tamanho (RFC 7296, seção 3) ----
/** Uma carga do IKE: a linha mostrada e o tamanho em bytes. */
export interface Payload {
  f: Field;
  n: number;
}
/** Cabeçalho IKE de 28 bytes (seção 3.1); com sk, a carga cifrada: cabeçalho 4, IV 8, Pad Length 1 e ICV 16 (RFC 5282, seção 3). */
export const ikeLen = (p: Payload[], sk = false): number => 28 + (sk ? 4 + 8 + 1 + 16 : 0) + p.reduce((a, x) => a + x.n, 0);

const short = (s: string) => (s.length > 20 ? s.slice(0, 16) + '...' : s);
export const ZERO_SPI = '0x' + '0'.repeat(16);
export const spi8 = (k: string) => '0x' + hex('ikespi' + k, 8);
export const spi4 = (k: string) => '0x' + hex('espspi' + k, 4);

/** Tamanho do valor público por grupo: MODP de 2048 e 1024 bits; P-256 com x e y (RFC 5903). */
const KE_LEN: Record<number, number> = { 2: 128, 14: 256, 19: 64 };

/** Proposta do IKE. Com AES-GCM não há transform de integridade (RFC 5282, seção 8). */
export function saIke(groups: number[]): Payload {
  return { f: ['SA', 'IKE: ENCR_AES_GCM_16 (256 bits), PRF_HMAC_SHA2_256, ' + (groups.length > 1 ? 'grupos ' + groups.join(' e ') : 'grupo ' + groups[0]), 'os algoritmos da IKE SA'], n: 4 + 8 + 12 + 8 + 8 * groups.length };
}
export const saIkeOld: Payload = { f: ['SA', 'IKE: ENCR_3DES, PRF_HMAC_SHA1, AUTH_HMAC_SHA1_96, grupo 2', 'só algoritmos antigos'], n: 4 + 8 + 8 * 4 };
export function saEsp(spi: string, who: string): Payload {
  return { f: ['SA', 'ESP: ENCR_AES_GCM_16 (256 bits), sem ESN; SPI ' + spi, 'o SPI foi escolhido por ' + who + ', que vai receber com ele'], n: 4 + 8 + 4 + 12 + 8 };
}
export const ke = (g: number, k: string): Payload => ({ f: ['KE', 'grupo ' + g + '; valor público ' + short(hex('ke' + k + g, 16)), 'valor público Diffie-Hellman, novo a cada troca'], n: 8 + KE_LEN[g] });
export const nonce = (k: string): Payload => ({ f: ['Nonce', short(hex('nonce' + k, 32)), 'número aleatório de uso único, entrada das chaves'], n: 4 + 32 });
export const notify = (text: string, what: string, data = 0, spi = 0): Payload => ({ f: ['Notify', text, what], n: 8 + spi + data });
export const natD = (dir: 'SOURCE' | 'DESTINATION', ip: string, port: number): Payload => ({
  f: ['Notify (' + (dir === 'SOURCE' ? 'origem' : 'destino') + ')', 'NAT_DETECTION_' + dir + '_IP (' + (dir === 'SOURCE' ? 16388 : 16389) + '): ' + short(hex('nat' + ip + port, 20)), 'SHA-1 dos SPIs com ' + ip + ' e a porta ' + port],
  n: 8 + 20,
});
export const ident = (r: 'i' | 'r', name: string): Payload => ({ f: ['ID' + r, name, r === 'i' ? 'identidade do iniciador, já cifrada' : 'identidade do respondedor'], n: 8 + name.length });
export const authP = (cert: boolean, k: string): Payload =>
  cert
    ? { f: ['AUTH', 'assinatura digital (método 14): ' + short(hex('sig' + k, 32)), 'prova a posse da chave privada do certificado (RFC 7427)'], n: 8 + 1 + 12 + 71 }
    : { f: ['AUTH', 'código com a chave pré-compartilhada (método 2): ' + short(hex('auth' + k, 32)), 'prova o conhecimento da chave, sem enviá-la'], n: 8 + 32 };
export const certP = (name: string, ca: string): Payload => ({ f: ['CERT', 'X.509 de ' + name + ', emitido por ' + ca, 'tamanho ilustrativo'], n: 5 + 500 });
export const tsP = (r: 'i' | 'r', net: string): Payload => ({ f: ['TS' + r, net, r === 'i' ? 'endereços do lado do iniciador' : 'endereços do lado do respondedor'], n: 8 + 16 });
export const delP = (spi: string): Payload => ({ f: ['Delete', 'ESP; SPI ' + spi, 'a SA de entrada de quem envia; o outro lado apaga a do sentido contrário'], n: 8 + 4 });

export const EXCH = { IKE_SA_INIT: 34, IKE_AUTH: 35, CREATE_CHILD_SA: 36, INFORMATIONAL: 37 } as const;
export type Exchange = keyof typeof EXCH;

// ---- partes comuns dos campos ----
export const ipFields = (src: string, dst: string, proto: string, total: number, what = ''): Field[] => [
  { sec: 'IPv4' + (what ? ' (' + what + ')' : '') },
  ['IP de origem', src, ''],
  ['IP de destino', dst, ''],
  ['Protocolo', proto, ''],
  ['Total Length', String(total), 'bytes do pacote IP inteiro'],
];
export const udpFields = (s: number, d: number, what = ''): Field[] => [{ sec: 'UDP' }, ['Portas UDP', s + ' > ' + d, what]];
