// Motor do simulador de VPN. Quatro modos: IKEv2 (negociação), ESP (proteção dos dados), WireGuard e operação (comparação).
// Cada modo monta o trace e registra em tr.raw as associações de segurança, a janela antirrepetição, a tabela de pares e o
// encapsulamento de cada pacote do túnel, usados pelas abas e pelo texto do Experimento.
import { COLORS as C0, hex, newTrace, type Column, type Field, type Message, type StateDef, type Trace } from '../../sim-core';
import {
  authP, certP, COOKIE_THRESHOLD, delP, ESP, espPad, espTransport, espTunnel, ETH, EXCH, ident, IKE_RETRY, IKE_TRIES, ikeLen, IP, ipFields, IPH, ke, lookupPeer, maxInner, MTU,
  NAT_KEEPALIVE, natD, nonce, notify, ReplayWindow, SA_LIFE, saEsp, saIke, saIkeOld, spi4, spi8, T_LAN, T_NET, tsP, UDPH, udpFields, wgData, WG_LEN, WG_MTU, WG_T, wgPad, ZERO_SPI,
  type Exchange, type Payload, type PeerRow,
} from './model';

export interface IkeParams { iev: 'ok' | 'grupo' | 'proposta' | 'auth' | 'ts' | 'cookie'; iauth: 'psk' | 'cert' }
export interface EspParams { eev: 'tunel' | 'transporte' | 'repetido' | 'alterado' | 'nat' | 'chaves'; esize: number }
export interface WgParams { wev: 'ok' | 'rota' | 'origem' | 'mudo' | 'rede' | 'carga' }
export interface OpParams { oev: 'ping' | 'divisao' | 'mtu' | 'caido'; oproto: 'ipsec' | 'wg'; osplit: 'total' | 'dividido' }

// ---- registros para as abas ----
export interface SaRow { t: number; end?: number; proto: 'IKE' | 'ESP' | 'WG'; gw: string; dir: string; id: string; nota: string }
export interface WinRow { t: number; seq: number; res: 'ok' | 'repetido' | 'antigo' | 'icv'; left: number; right: number }
/** Parte de um pacote do túnel: nome, bytes e o que um observador da Internet consegue ler. */
export type Part = [string, number, 'visivel' | 'autenticado' | 'cifrado'];
export interface CapRow { t: number; titulo: string; inner: number; parts: Part[]; ve: string }
export interface PeerLog { t: number; gw: string; rows: { peer: string; ips: string; end: string }[] }

const COL: Record<string, Omit<Column, 'key'>> = {
  pca: { label: 'PC-A', sub: 'rede 10.1.0.0/24', addr: IP.pca },
  gwa: { label: 'GW-A', sub: 'gateway da rede A', addr: IP.gwa },
  gwb: { label: 'GW-B', sub: 'gateway da rede B', addr: IP.gwb },
  gwc: { label: 'GW-C', sub: 'gateway da rede C', addr: IP.gwc },
  srv: { label: 'Servidor B', sub: 'rede 10.2.0.0/24', addr: IP.srv },
  nat: { label: 'NAT', sub: 'NAPT no caminho', addr: IP.nat },
  nb: { label: 'Notebook', sub: 'acesso remoto', addr: IP.nb1 },
  web: { label: 'Site externo', sub: 'na Internet', addr: IP.web },
  dns: { label: 'DNS externo', sub: 'resolvedor público', addr: IP.dns },
  att: { label: 'Terceiro', sub: 'fora do controle da VPN', addr: IP.att },
};
const STATES: StateDef[] = [
  { key: 'phase', label: 'Fase' },
  { key: 'tunel', label: 'Túnel' },
  { key: 'res', label: 'Resultado' },
];

interface Ctx { tr: Trace; R: Trace['raw'] }

function ctx(sub: string, cols: string[], over: Record<string, Partial<Column>> = {}, extra: Record<string, unknown> = {}): Ctx {
  const tr = newTrace(cols.map((k) => ({ key: k, ...COL[k], ...(over[k] || {}) })), STATES, 2 * T_NET);
  tr.raw = { sub, res: '', sas: [] as SaRow[], win: [] as WinRow[], caps: [] as CapRow[], peers: [] as PeerLog[], ...extra };
  tr.st(0, 'phase', 'início', 'warn');
  tr.st(0, 'tunel', 'não existe', 'closed');
  tr.st(0, 'res', 'em andamento', 'warn');
  return { tr, R: tr.raw };
}

const phase = (c: Ctx, label: string, key: string) => {
  c.tr.phase(label, key);
  c.tr.st(c.tr.t, 'phase', label.toLowerCase(), 'warn');
};
const tunnel = (c: Ctx, text: string, cls: 'est' | 'closed' | 'warn') => c.tr.st(c.tr.t, 'tunel', text, cls);

function finish(c: Ctx, res: string, text: string, cls: 'est' | 'bad' | 'warn') {
  c.R.res = res;
  c.tr.phase('Resultado', 'resultado');
  c.tr.st(c.tr.t, 'phase', 'concluído', cls === 'bad' ? 'bad' : 'est');
  c.tr.st(c.tr.t, 'res', text, cls);
  c.tr.mile(c.tr.t, text.length > 32 ? text.slice(0, 30) + '...' : text, '');
}

interface TxO { label: string; proto: string; len: number; fields: Field[]; info: string; about: string; color?: string; enc?: boolean; lost?: boolean; at?: number; par?: boolean; dur?: number }
const LAN = new Set(['pca', 'srv']);
function tx(c: Ctx, from: string, to: string, o: TxO): Message {
  const lan = LAN.has(from) || LAN.has(to);
  return c.tr.add(from, to, { ...o, dur: o.dur ?? (lan ? T_LAN : T_NET), proc: 0.2, color: o.lost ? C0.bad : (o.color ?? C0.plain) });
}

// ---- pacotes internos ----
interface Inner { src: string; dst: string; size: number; name: string; seq?: number }
const ping = (src: string, dst: string, reply = false, size = 84, seq = 1): Inner => ({ src, dst, size, name: reply ? 'ICMP Echo Reply' : 'ICMP Echo Request', seq });

function plain(c: Ctx, from: string, to: string, p: Inner, o: Partial<TxO> = {}) {
  return tx(c, from, to, {
    label: p.name,
    proto: 'ICMP',
    len: ETH + p.size,
    color: C0.tcp,
    fields: [...ipFields(p.src, p.dst, 'ICMP (1)', p.size), { sec: 'ICMP' }, ['Tipo', p.name, ''], ['Sequência', String(p.seq ?? 1), '']],
    info: p.src + ' > ' + p.dst + ', ' + p.size + ' bytes',
    about: 'O pacote original, em claro, na rede interna.',
    ...o,
  });
}

/** Processamento após uma decisão: também dá à anotação uma linha própria no diagrama. */
const T_PROC = 0.3;
function drop(c: Ctx, who: string, text: string) {
  c.tr.ev(c.tr.t, who, text, 'bad');
  c.tr.lg(c.tr.t, text, 'warn');
  c.tr.wait(T_PROC);
}
function note(c: Ctx, who: string, text: string) {
  c.tr.ev(c.tr.t, who, text, 'ok');
  c.tr.lg(c.tr.t, text, 'sys');
  c.tr.wait(T_PROC);
}

const addSa = (c: Ctx, proto: SaRow['proto'], gw: string, dir: string, id: string, nota: string) => (c.R.sas as SaRow[]).push({ t: c.tr.t, proto, gw, dir, id, nota });
const endSa = (c: Ctx, id: string) => (c.R.sas as SaRow[]).filter((s) => s.id === id).forEach((s) => (s.end = c.tr.t));
const label = (c: Ctx, k: string) => c.tr.cols.find((x) => x.key === k)?.label ?? k;

/** As duas SAs de uma Child SA: cada SPI é escolhido por quem recebe (RFC 4301, seção 4.1). */
function childSas(c: Ctx, a: string, b: string, inA: string, inB: string, nota = 'Child SA') {
  addSa(c, 'ESP', label(c, a), 'saída', inB, nota);
  addSa(c, 'ESP', label(c, b), 'entrada', inB, nota);
  addSa(c, 'ESP', label(c, b), 'saída', inA, nota);
  addSa(c, 'ESP', label(c, a), 'entrada', inA, nota);
}

// ---- IKEv2 ----
interface IkeO {
  x: Exchange; mid: number; resp?: boolean; init?: boolean; sk?: boolean; p: Payload[]; label: string; info: string; about: string;
  src: string; dst: string; sp?: number; dp?: number; spiR?: string; lost?: boolean; at?: number; par?: boolean; color?: string; spiI?: string;
}
function ike(c: Ctx, from: string, to: string, o: IkeO): Message {
  const sp = o.sp ?? 500;
  const dp = o.dp ?? 500;
  const n4500 = sp === 4500 || dp === 4500;
  const l = ikeLen(o.p, o.sk);
  const total = IPH + UDPH + (n4500 ? 4 : 0) + l;
  return tx(c, from, to, {
    label: o.label, proto: 'IKEv2', len: ETH + total, enc: !!o.sk, lost: o.lost, at: o.at, par: o.par, color: o.color ?? (o.sk ? C0.enc : C0.plain),
    fields: [
      ...ipFields(o.src, o.dst, 'UDP (17)', total),
      ...udpFields(sp, dp, n4500 ? 'porta 4500: IKE e ESP em UDP' : 'porta 500: IKE'),
      ...(n4500 ? ([['Non-ESP Marker', '0x00000000', 'quatro zeros: distinguem o IKE do ESP, cujo SPI nunca é zero (RFC 3948, seção 2.2)']] as Field[]) : []),
      { sec: 'Cabeçalho IKE (em claro)' },
      ['SPI do iniciador', o.spiI ?? spi8('i'), 'identifica a IKE SA no lado do iniciador'],
      ['SPI do respondedor', o.spiR ?? spi8('r'), o.spiR === ZERO_SPI ? 'zero: o respondedor ainda não criou estado' : 'identifica a IKE SA no lado do respondedor'],
      ['Exchange Type', o.x + ' (' + EXCH[o.x] + ')', 'o tipo da troca'],
      ['Flags', 'Initiator=' + (o.init === false ? 0 : 1) + '; Response=' + (o.resp ? 1 : 0), 'todo pedido tem uma resposta'],
      ['Message ID', String(o.mid), 'liga a resposta ao pedido e impede repetições'],
      ['Length', String(l), 'cabeçalho e cargas, sem o marcador da porta 4500'],
      { sec: o.sk ? 'Cargas (dentro da carga cifrada SK)' : 'Cargas (em claro)' },
      ...(o.p.length ? o.p.map((x) => x.f) : ([['(nenhuma)', 'mensagem vazia', 'só pergunta ou confirma que o outro lado está ativo']] as Field[])),
    ],
    info: o.info, about: o.about,
  });
}

interface NegO { cert?: boolean; groups?: number[]; g?: number; a?: string; b?: string; tsA?: string; tsB?: string }
const NET_A = '10.1.0.0/24';
const NET_B = '10.2.0.0/24';
const SPI_A = spi4('a-in');
const SPI_B = spi4('b-in');

function initPair(c: Ctx, o: NegO = {}) {
  const g = o.g ?? 19;
  const groups = o.groups ?? [19];
  ike(c, 'gwa', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, src: IP.gwa, dst: IP.gwb, p: [saIke(groups), ke(g, 'a'), nonce('a')], label: 'IKE_SA_INIT (pedido)', info: 'propõe algoritmos, grupo ' + g, about: 'O GW-A propõe os algoritmos e já envia o valor Diffie-Hellman do grupo que supõe aceito. Nada está cifrado ainda.' });
  ike(c, 'gwb', 'gwa', { x: 'IKE_SA_INIT', mid: 0, resp: true, init: false, src: IP.gwb, dst: IP.gwa, p: [saIke([g]), ke(g, 'b'), nonce('b')], label: 'IKE_SA_INIT (resposta)', info: 'escolhe a proposta, grupo ' + g, about: 'O GW-B escolhe uma proposta e envia o próprio valor. A partir daqui os dois calculam SKEYSEED e as chaves da IKE SA (RFC 7296, seção 2.14).' });
  note(c, 'gwa', 'Chaves da IKE SA calculadas dos dois lados: o que vem a seguir vai cifrado.');
}

const authReq = (cert: boolean, tsA = NET_A, tsB = NET_B, ca = 'CA da empresa'): Payload[] => [ident('i', 'gw-a.example'), ...(cert ? [certP('gw-a.example', ca)] : []), authP(cert, 'a'), saEsp(SPI_A, 'GW-A'), tsP('i', tsA), tsP('r', tsB)];
const authRes = (cert: boolean): Payload[] => [ident('r', 'gw-b.example'), ...(cert ? [certP('gw-b.example', 'CA da empresa')] : []), authP(cert, 'b'), saEsp(SPI_B, 'GW-B'), tsP('i', NET_A), tsP('r', NET_B)];

function authPair(c: Ctx, cert: boolean) {
  ike(c, 'gwa', 'gwb', { x: 'IKE_AUTH', mid: 1, sk: true, src: IP.gwa, dst: IP.gwb, p: authReq(cert), label: 'IKE_AUTH (pedido)', info: 'identidade, prova e proposta da Child SA', about: 'O GW-A prova quem é e, na mesma mensagem, propõe a Child SA: algoritmos do ESP, o SPI em que quer receber e as redes a proteger.' });
  ike(c, 'gwb', 'gwa', { x: 'IKE_AUTH', mid: 1, resp: true, init: false, sk: true, src: IP.gwb, dst: IP.gwa, p: authRes(cert), label: 'IKE_AUTH (resposta)', info: 'autenticado; Child SA aceita', about: 'O GW-B confere a prova, prova a própria identidade e devolve o SPI em que quer receber.' });
  addSa(c, 'IKE', 'GW-A e GW-B', 'os dois sentidos', spi8('i') + ' / ' + spi8('r'), 'controle: negocia, renova e apaga as outras');
  childSas(c, 'gwa', 'gwb', SPI_A, SPI_B);
  tunnel(c, 'IPsec ativo: IKE SA e Child SA', 'est');
}

// ---- ESP ----
interface EspO { p: Inner; spi: string; seq: number; src: string; dst: string; natt?: [number, number]; transport?: boolean; lost?: boolean; about?: string; label?: string; bad?: boolean; icv?: string; color?: string; at?: number; par?: boolean }
function espParts(o: EspO): Part[] {
  const n = o.transport ? o.p.size - IPH : o.p.size;
  return [
    [o.transport ? 'IPv4 original' : 'IPv4 externo', IPH, 'visivel'],
    ...(o.natt ? ([['UDP', UDPH, 'visivel']] as Part[]) : []),
    ['ESP: SPI e Sequence Number', ESP.hdr, 'autenticado'],
    ['IV', ESP.iv, 'autenticado'],
    [o.transport ? 'Conteúdo do pacote (ICMP)' : 'Pacote IPv4 original inteiro', n, 'cifrado'],
    ['Preenchimento, Pad Length e Next Header', espPad(n) + ESP.trailer, 'cifrado'],
    ['ICV', ESP.icv, 'autenticado'],
  ];
}
function esp(c: Ctx, from: string, to: string, o: EspO): Message {
  const total = o.transport ? espTransport(o.p.size) : espTunnel(o.p.size, !!o.natt);
  const pad = espPad(o.transport ? o.p.size - IPH : o.p.size);
  const m = tx(c, from, to, {
    label: o.label ?? 'ESP seq ' + o.seq, proto: 'ESP', len: ETH + total, enc: true, lost: o.lost, color: o.bad ? C0.bad : (o.color ?? C0.data), at: o.at, par: o.par,
    fields: [
      ...ipFields(o.src, o.dst, o.natt ? 'UDP (17)' : 'ESP (50)', total, o.transport ? 'cabeçalho original' : 'cabeçalho externo'),
      ...(o.natt ? udpFields(o.natt[0], o.natt[1], 'ESP dentro de UDP (RFC 3948)') : []),
      { sec: 'ESP (autenticado, não cifrado)' },
      ['SPI', o.spi, 'diz ao receptor qual SA usar'],
      ['Sequence Number', String(o.seq), 'cresce de 1 em 1; base da antirrepetição'],
      ['IV', hex('iv' + o.spi + o.seq, 8), 'nunca se repete com a mesma chave (RFC 4106, seção 3.1)'],
      { sec: 'Dentro da cifra (só as pontas leem)' },
      ...(o.transport ? [] : ([['Origem e destino internos', o.p.src + ' > ' + o.p.dst, 'o cabeçalho IP original vai escondido']] as Field[])),
      ['Conteúdo', o.p.name + ', ' + (o.transport ? o.p.size - IPH : o.p.size) + ' bytes', ''],
      ['Preenchimento', pad + ' bytes', 'alinha o fim em múltiplo de 4 (RFC 4303, seção 2.4)'],
      ['Next Header', o.transport ? '1 (ICMP)' : '4 (IPv4)', o.transport ? 'modo transporte: o que vem é o conteúdo' : 'modo túnel: o que vem é um pacote IP inteiro'],
      { sec: 'Verificação' },
      ['ICV', o.icv ?? hex('icv' + o.spi + o.seq, 16), 'cobre o cabeçalho ESP e a parte cifrada'],
    ],
    info: 'SPI ' + o.spi + ', seq ' + o.seq + ', ' + total + ' bytes',
    about: o.about ?? (o.transport ? 'Modo transporte: os endereços originais continuam visíveis; o conteúdo vai cifrado.' : 'Modo túnel: o pacote original vai inteiro dentro da cifra. Quem está no caminho só vê os dois gateways.'),
  });
  (c.R.caps as CapRow[]).push({ t: m.tSend, titulo: 'ESP em modo ' + (o.transport ? 'transporte' : 'túnel') + (o.natt ? ', dentro de UDP' : '') + ', seq ' + o.seq, inner: o.p.size, parts: espParts(o), ve: (o.transport ? 'os endereços reais dos dois hosts' : 'os endereços dos dois gateways') + ', o SPI, o contador, o tamanho e o horário' });
  return m;
}

/** Ida e volta de um ping pelo túnel IPsec entre os gateways. */
function espPing(c: Ctx, o: { size?: number; seq?: number; inA?: string; inB?: string } = {}) {
  const seq = o.seq ?? 1;
  const q = ping(IP.pca, IP.srv, false, o.size, seq);
  const r = ping(IP.srv, IP.pca, true, o.size, seq);
  plain(c, 'pca', 'gwa', q);
  esp(c, 'gwa', 'gwb', { p: q, spi: o.inB ?? SPI_B, seq, src: IP.gwa, dst: IP.gwb });
  plain(c, 'gwb', 'srv', q);
  plain(c, 'srv', 'gwb', r);
  esp(c, 'gwb', 'gwa', { p: r, spi: o.inA ?? SPI_A, seq, src: IP.gwb, dst: IP.gwa });
  plain(c, 'gwa', 'pca', r);
}

/** Túnel já negociado: ponto de partida dos modos ESP e operação. */
function ready(c: Ctx, a = 'gwa', b = 'gwb', nota = 'Child SA, negociada antes') {
  addSa(c, 'IKE', label(c, a) + ' e ' + label(c, b), 'os dois sentidos', spi8('i') + ' / ' + spi8('r'), 'controle, negociada antes');
  childSas(c, a, b, SPI_A, SPI_B, nota);
  tunnel(c, 'IPsec ativo: IKE SA e Child SA', 'est');
}

// ==== modo IKEv2 ====
export function buildIke(P: IkeParams): Trace {
  const cert = P.iauth === 'cert';
  const att = P.iev === 'cookie';
  const c = ctx('ike', ['pca', 'gwa', 'gwb', 'srv', ...(att ? ['att'] : [])], {}, { ev: P.iev, cert });
  phase(c, 'Tráfego interessante', 'gatilho');
  if (att) {
    for (let i = 0; i < COOKIE_THRESHOLD; i++) {
      const src = '198.51.100.' + (101 + i);
      ike(c, 'att', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, spiI: spi8('f' + i), src, dst: IP.gwb, p: [saIke([19]), ke(19, 'f' + i), nonce('f' + i)], label: 'IKE_SA_INIT (origem forjada)', color: C0.bad, info: 'origem ' + src, about: 'Pedidos com endereços de origem inventados. Cada um faria o GW-B guardar estado e calcular um Diffie-Hellman.' });
    }
    drop(c, 'gwb', COOKIE_THRESHOLD + ' negociações abertas sem conclusão: o GW-B passa a exigir o cookie (limite ilustrativo).');
  }
  const q = ping(IP.pca, IP.srv);
  plain(c, 'pca', 'gwa', q);
  note(c, 'gwa', 'O destino 10.2.0.20 casa com uma política de proteção e não há SA: o GW-A inicia o IKEv2.');
  phase(c, 'IKE_SA_INIT', 'init');

  if (P.iev === 'proposta') {
    ike(c, 'gwa', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, src: IP.gwa, dst: IP.gwb, p: [saIkeOld, ke(2, 'a'), nonce('a')], label: 'IKE_SA_INIT (pedido)', info: 'só 3DES, SHA-1 e grupo 2', about: 'O GW-A só tem algoritmos antigos configurados.' });
    ike(c, 'gwb', 'gwa', { x: 'IKE_SA_INIT', mid: 0, resp: true, init: false, spiR: ZERO_SPI, src: IP.gwb, dst: IP.gwa, color: C0.bad, p: [notify('NO_PROPOSAL_CHOSEN (14)', 'nenhuma proposta é aceitável')], label: 'IKE_SA_INIT: NO_PROPOSAL_CHOSEN', info: 'nenhuma proposta aceita', about: 'O GW-B não aceita nenhum dos algoritmos. A resposta vai em claro, pois não há chaves: o iniciador não pode confiar cegamente nela.' });
    drop(c, 'gwa', 'Sem algoritmo em comum: nenhuma SA foi criada e o pacote do PC-A é descartado.');
    finish(c, 'proposta', 'sem proposta em comum', 'bad');
    return c.tr;
  }
  if (P.iev === 'grupo') {
    ike(c, 'gwa', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, src: IP.gwa, dst: IP.gwb, p: [saIke([14, 19]), ke(14, 'a'), nonce('a')], label: 'IKE_SA_INIT (pedido)', info: 'aceita os grupos 14 e 19; valor do 14', about: 'O GW-A aceita dois grupos, mas só pode enviar o valor de um. Supôs o 14.' });
    ike(c, 'gwb', 'gwa', { x: 'IKE_SA_INIT', mid: 0, resp: true, init: false, spiR: ZERO_SPI, src: IP.gwb, dst: IP.gwa, p: [notify('INVALID_KE_PAYLOAD (17): grupo 19', 'o grupo que o respondedor escolheu', 2)], label: 'IKE_SA_INIT: INVALID_KE_PAYLOAD', info: 'use o grupo 19', about: 'A proposta serve, mas o valor enviado é de outro grupo. O GW-B informa o grupo escolhido.' });
    note(c, 'gwa', 'Repete o pedido com o grupo 19 e com a lista completa de propostas: a recusa veio sem autenticação e não pode reduzir a oferta.');
    initPair(c, { groups: [14, 19], g: 19 });
  } else if (att) {
    const p = [saIke([19]), ke(19, 'a'), nonce('a')];
    const ck = notify('COOKIE (16390): ' + hex('cookie' + IP.gwa, 8) + '...', 'calculado do nonce, do endereço e do SPI do pedido, com um segredo do GW-B', 32);
    ike(c, 'gwa', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, src: IP.gwa, dst: IP.gwb, p, label: 'IKE_SA_INIT (pedido)', info: 'pedido legítimo', about: 'O pedido legítimo chega enquanto o GW-B está com muitas negociações abertas.' });
    ike(c, 'gwb', 'gwa', { x: 'IKE_SA_INIT', mid: 0, resp: true, init: false, spiR: ZERO_SPI, src: IP.gwb, dst: IP.gwa, p: [ck], label: 'IKE_SA_INIT: COOKIE', info: 'repita com este cookie', about: 'O GW-B não guarda nada nem calcula o Diffie-Hellman: devolve um cookie que ele mesmo sabe reconferir.' });
    ike(c, 'gwa', 'gwb', { x: 'IKE_SA_INIT', mid: 0, spiR: ZERO_SPI, src: IP.gwa, dst: IP.gwb, p: [ck, ...p], label: 'IKE_SA_INIT (pedido com COOKIE)', info: 'cookie devolvido', about: 'O mesmo pedido, com o cookie na frente. Só quem recebe pacotes no endereço de origem consegue devolvê-lo.' });
    ike(c, 'gwb', 'gwa', { x: 'IKE_SA_INIT', mid: 0, resp: true, init: false, src: IP.gwb, dst: IP.gwa, p: [saIke([19]), ke(19, 'b'), nonce('b')], label: 'IKE_SA_INIT (resposta)', info: 'cookie válido', about: 'O cookie confere: agora vale a pena gastar memória e processamento.' });
    note(c, 'gwb', 'Os pedidos forjados nunca devolvem o cookie: não ocupam mais estado.');
  } else initPair(c);

  phase(c, 'IKE_AUTH', 'auth');
  if (P.iev === 'auth') {
    ike(c, 'gwa', 'gwb', { x: 'IKE_AUTH', mid: 1, sk: true, src: IP.gwa, dst: IP.gwb, p: authReq(cert, NET_A, NET_B, 'CA desconhecida'), label: 'IKE_AUTH (pedido)', info: cert ? 'certificado de uma CA desconhecida' : 'prova feita com outra chave', about: cert ? 'O certificado do GW-A foi emitido por uma CA em que o GW-B não confia.' : 'A chave pré-compartilhada do GW-A é diferente da do GW-B.' });
    ike(c, 'gwb', 'gwa', { x: 'IKE_AUTH', mid: 1, resp: true, init: false, sk: true, color: C0.bad, src: IP.gwb, dst: IP.gwa, p: [notify('AUTHENTICATION_FAILED (24)', 'não diz o motivo exato')], label: 'IKE_AUTH: AUTHENTICATION_FAILED', info: 'autenticação recusada', about: 'A mensagem vai cifrada, mas o GW-A ainda não autenticou o GW-B: deve tratá-la com cautela (RFC 7296, seção 2.21.2).' });
    drop(c, 'gwa', 'Autenticação recusada: nem a IKE SA nem a Child SA foram criadas.');
    finish(c, 'auth', 'autenticação recusada', 'bad');
    return c.tr;
  }
  if (P.iev === 'ts') {
    ike(c, 'gwa', 'gwb', { x: 'IKE_AUTH', mid: 1, sk: true, src: IP.gwa, dst: IP.gwb, p: authReq(cert, NET_A, '10.9.0.0/24'), label: 'IKE_AUTH (pedido)', info: 'quer proteger 10.1.0.0/24 e 10.9.0.0/24', about: 'A rede remota foi digitada errada no GW-A: 10.9.0.0/24 no lugar de 10.2.0.0/24.' });
    const p = [ident('r', 'gw-b.example'), ...(cert ? [certP('gw-b.example', 'CA da empresa')] : []), authP(cert, 'b'), notify('TS_UNACCEPTABLE (38)', 'nenhuma parte das redes propostas é aceita')];
    ike(c, 'gwb', 'gwa', { x: 'IKE_AUTH', mid: 1, resp: true, init: false, sk: true, color: C0.bad, src: IP.gwb, dst: IP.gwa, p, label: 'IKE_AUTH: TS_UNACCEPTABLE', info: 'autenticado, mas sem Child SA', about: 'A resposta traz a identidade e a prova do GW-B: a autenticação deu certo. Só a Child SA foi recusada.' });
    addSa(c, 'IKE', 'GW-A e GW-B', 'os dois sentidos', spi8('i') + ' / ' + spi8('r'), 'existe, mas sem nenhuma Child SA');
    tunnel(c, 'IKE SA ativa, sem Child SA', 'warn');
    drop(c, 'gwa', 'Sem Child SA, não há ESP: o pacote do PC-A é descartado.');
    finish(c, 'ts', 'IKE SA sem Child SA', 'bad');
    return c.tr;
  }
  authPair(c, cert);
  phase(c, 'Dados no túnel', 'dados');
  esp(c, 'gwa', 'gwb', { p: q, spi: SPI_B, seq: 1, src: IP.gwa, dst: IP.gwb });
  plain(c, 'gwb', 'srv', q);
  const r = ping(IP.srv, IP.pca, true);
  plain(c, 'srv', 'gwb', r);
  esp(c, 'gwb', 'gwa', { p: r, spi: SPI_A, seq: 1, src: IP.gwb, dst: IP.gwa });
  plain(c, 'gwa', 'pca', r);
  finish(c, P.iev, 'túnel ativo e ping respondido', 'est');
  return c.tr;
}

// ==== modo ESP ====
export function buildEsp(P: EspParams): Trace {
  const size = Number(P.esize);
  const ev = P.eev;
  if (ev === 'transporte') {
    const c = ctx('esp', ['gwa', 'gwb'], { gwa: { label: 'Host A', sub: 'fala direto com o Host B', addr: IP.hosta }, gwb: { label: 'Host B', sub: 'fala direto com o Host A', addr: IP.hostb } }, { ev, size });
    phase(c, 'Dados em modo transporte', 'dados');
    ready(c, 'gwa', 'gwb', 'modo transporte (USE_TRANSPORT_MODE aceito)');
    esp(c, 'gwa', 'gwb', { p: ping(IP.hosta, IP.hostb, false, size), spi: SPI_B, seq: 1, src: IP.hosta, dst: IP.hostb, transport: true });
    esp(c, 'gwb', 'gwa', { p: ping(IP.hostb, IP.hosta, true, size), spi: SPI_A, seq: 1, src: IP.hostb, dst: IP.hosta, transport: true });
    finish(c, ev, 'conteúdo cifrado, IPs visíveis', 'est');
    return c.tr;
  }
  if (ev === 'nat') return buildNat(size);

  const att = ev === 'repetido' || ev === 'alterado';
  const c = ctx('esp', ['pca', 'gwa', ...(att ? ['att'] : []), 'gwb', 'srv'], {}, { ev, size });
  phase(c, 'Dados no túnel', 'dados');
  ready(c);
  if (ev === 'tunel') {
    espPing(c, { size });
    finish(c, ev, 'pacote inteiro protegido', 'est');
    return c.tr;
  }
  if (ev === 'chaves') {
    espPing(c, { size, seq: 1 });
    note(c, 'gwa', 'A Child SA fica em uso. Perto do fim da vida (política local, 1 h neste exemplo), o GW-A renova.');
    c.tr.t = SA_LIFE - 60000;
    phase(c, 'CREATE_CHILD_SA', 'renova');
    const nA = spi4('a-in2');
    const nB = spi4('b-in2');
    const rk = notify('REKEY_SA (16393): ESP, SPI ' + SPI_A, 'a SA a substituir, pelo SPI em que o GW-A recebe', 0, 4);
    ike(c, 'gwa', 'gwb', { x: 'CREATE_CHILD_SA', mid: 2, sk: true, src: IP.gwa, dst: IP.gwb, p: [rk, saEsp(nA, 'GW-A'), nonce('a2'), ke(19, 'a2'), tsP('i', NET_A), tsP('r', NET_B)], label: 'CREATE_CHILD_SA (pedido)', info: 'substitui o SPI ' + SPI_A, about: 'A troca vai dentro da IKE SA existente. O novo valor Diffie-Hellman dá sigilo futuro às chaves novas.' });
    ike(c, 'gwb', 'gwa', { x: 'CREATE_CHILD_SA', mid: 2, resp: true, init: false, sk: true, src: IP.gwb, dst: IP.gwa, p: [saEsp(nB, 'GW-B'), nonce('b2'), ke(19, 'b2'), tsP('i', NET_A), tsP('r', NET_B)], label: 'CREATE_CHILD_SA (resposta)', info: 'nova Child SA aceita', about: 'O GW-B já aceita pacotes na SA nova antes de enviar esta resposta (RFC 7296, seção 2.8).' });
    childSas(c, 'gwa', 'gwb', nA, nB, 'Child SA nova');
    note(c, 'gwa', 'As duas SAs convivem por um instante: nenhum pacote se perde na troca.');
    phase(c, 'Dados na SA nova', 'dados2');
    espPing(c, { size, seq: 1, inA: nA, inB: nB });
    phase(c, 'Remoção da SA antiga', 'apaga');
    ike(c, 'gwa', 'gwb', { x: 'INFORMATIONAL', mid: 3, sk: true, src: IP.gwa, dst: IP.gwb, p: [delP(SPI_A)], label: 'INFORMATIONAL: Delete (pedido)', info: 'apaga o SPI ' + SPI_A, about: 'Cada lado apaga a SA em que recebe e avisa o outro.' });
    ike(c, 'gwb', 'gwa', { x: 'INFORMATIONAL', mid: 3, resp: true, init: false, sk: true, src: IP.gwb, dst: IP.gwa, p: [delP(SPI_B)], label: 'INFORMATIONAL: Delete (resposta)', info: 'apaga o SPI ' + SPI_B, about: 'O GW-B responde com a SA do sentido contrário: o par inteiro deixa de existir.' });
    endSa(c, SPI_A);
    endSa(c, SPI_B);
    finish(c, ev, 'chaves trocadas sem interrupção', 'est');
    return c.tr;
  }

  // Pacote repetido ou alterado: tráfego num sentido só, para acompanhar a janela do GW-B.
  const w = new ReplayWindow();
  const rec = (seq: number, res: WinRow['res']) => (c.R.win as WinRow[]).push({ t: c.tr.t, seq, res, left: w.left, right: w.right });
  const arrive = (seq: number, icvOk = true): boolean => {
    const r = w.check(seq);
    if (r !== 'ok') {
      rec(seq, r);
      drop(c, 'gwb', 'Seq ' + seq + (r === 'repetido' ? ' já foi recebido' : ' está à esquerda da janela') + ': descartado antes de decifrar.');
      return false;
    }
    if (!icvOk) {
      rec(seq, 'icv');
      drop(c, 'gwb', 'O ICV não confere: pacote descartado. A janela não avança, pois o número de sequência não é confiável.');
      return false;
    }
    w.accept(seq);
    rec(seq, 'ok');
    c.tr.lg(c.tr.t, 'Seq ' + seq + ' aceito; janela de ' + w.left + ' a ' + w.right + '.', 'sys');
    return true;
  };
  const send = (seq: number, dst = 'gwb', extra: Partial<EspO> = {}) => esp(c, 'gwa', dst, { p: ping(IP.pca, IP.srv, false, size, seq), spi: SPI_B, seq, src: IP.gwa, dst: IP.gwb, ...extra });
  const good = (seq: number) => {
    send(seq);
    if (arrive(seq)) plain(c, 'gwb', 'srv', ping(IP.pca, IP.srv, false, size, seq));
  };
  if (ev === 'repetido') {
    good(1);
    good(2);
    // o 4 chega antes do 3: fora de ordem, mas dentro da janela
    const t0 = c.tr.t;
    send(3, 'gwb', { at: t0, par: true });
    c.tr.msgs[c.tr.msgs.length - 1].tArr = t0 + T_NET + 6;
    send(4, 'gwb', { at: t0 + 1 });
    if (arrive(4)) plain(c, 'gwb', 'srv', ping(IP.pca, IP.srv, false, size, 4));
    c.tr.t = Math.max(c.tr.t, t0 + T_NET + 6) + 0.2;
    if (arrive(3)) plain(c, 'gwb', 'srv', ping(IP.pca, IP.srv, false, size, 3));
    note(c, 'gwb', 'O 3 chegou depois do 4 e foi aceito: a janela tolera a troca de ordem.');
    phase(c, 'Repetição por um terceiro', 'ataque');
    c.tr.wait(500);
    esp(c, 'att', 'gwb', { p: ping(IP.pca, IP.srv, false, size, 2), spi: SPI_B, seq: 2, src: IP.gwa, dst: IP.gwb, label: 'ESP seq 2 (cópia)', bad: true, about: 'Uma cópia exata do pacote 2. O ICV confere, pois nada mudou: só o número de sequência revela a repetição.' });
    arrive(2);
    finish(c, ev, 'cópia descartada pela janela', 'est');
  } else {
    good(1);
    good(2);
    phase(c, 'Alteração no caminho', 'ataque');
    send(3, 'att');
    esp(c, 'att', 'gwb', { p: ping(IP.pca, IP.srv, false, size, 3), spi: SPI_B, seq: 900, src: IP.gwa, dst: IP.gwb, icv: hex('icv' + SPI_B + 3, 16), label: 'ESP seq 900 (alterado)', bad: true, about: 'Alguém no caminho trocou o número de sequência de 3 para 900. Sem a chave, não consegue recalcular o ICV.' });
    arrive(900, false);
    phase(c, 'O tráfego legítimo segue', 'segue');
    good(4);
    note(c, 'gwb', 'Se a janela tivesse avançado para 900, o pacote 4 seria recusado como antigo.');
    finish(c, ev, 'alteração detectada pelo ICV', 'est');
  }
  return c.tr;
}

const NAT_PORT = 41234;
function buildNat(size: number): Trace {
  const c = ctx('esp', ['pca', 'gwa', 'nat', 'gwb', 'srv'], { gwa: { addr: IP.gwaPriv, sub: 'atrás de NAT' } }, { ev: 'nat', size });
  phase(c, 'Detecção do NAT', 'init');
  const pq = [saIke([19]), ke(19, 'a'), nonce('a'), natD('SOURCE', IP.gwaPriv, 500), natD('DESTINATION', IP.gwb, 500)];
  const q = { x: 'IKE_SA_INIT' as const, mid: 0, spiR: ZERO_SPI, p: pq, dst: IP.gwb, label: 'IKE_SA_INIT (pedido)' };
  ike(c, 'gwa', 'nat', { ...q, src: IP.gwaPriv, info: 'resumos dos endereços como o GW-A os vê', about: 'O GW-A inclui dois resumos: do endereço e da porta de origem e dos de destino.' });
  ike(c, 'nat', 'gwb', { ...q, src: IP.nat, sp: 1025, info: 'origem traduzida para ' + IP.nat + ':1025', about: 'O NAT trocou o endereço e a porta do cabeçalho, mas não os resumos dentro do IKE.' });
  note(c, 'gwb', 'O resumo da origem não corresponde a ' + IP.nat + ':1025: o GW-A está atrás de NAT.');
  const pr = [saIke([19]), ke(19, 'b'), nonce('b'), natD('SOURCE', IP.gwb, 500), natD('DESTINATION', IP.nat, 1025)];
  const r = { x: 'IKE_SA_INIT' as const, mid: 0, resp: true, init: false, p: pr, src: IP.gwb, label: 'IKE_SA_INIT (resposta)' };
  ike(c, 'gwb', 'nat', { ...r, dst: IP.nat, dp: 1025, info: 'resposta para a porta de onde veio', about: 'A resposta vai para o endereço e a porta de onde o pedido chegou.' });
  ike(c, 'nat', 'gwa', { ...r, dst: IP.gwaPriv, info: 'destino revertido pelo NAT', about: 'O resumo do destino foi feito com o endereço do NAT.' });
  note(c, 'gwa', 'O resumo do destino não corresponde a ' + IP.gwaPriv + ':500: há NAT deste lado. IKE e ESP passam para a porta 4500.');
  phase(c, 'IKE_AUTH na porta 4500', 'auth');
  const aq = { x: 'IKE_AUTH' as const, mid: 1, sk: true, p: authReq(false), dst: IP.gwb, dp: 4500, label: 'IKE_AUTH (pedido)', info: 'UDP 4500, com o Non-ESP Marker', about: 'Na porta 4500, quatro zeros antes do cabeçalho IKE o distinguem do ESP.' };
  ike(c, 'gwa', 'nat', { ...aq, src: IP.gwaPriv, sp: 4500 });
  ike(c, 'nat', 'gwb', { ...aq, src: IP.nat, sp: NAT_PORT });
  const ar = { x: 'IKE_AUTH' as const, mid: 1, resp: true, init: false, sk: true, p: authRes(false), src: IP.gwb, sp: 4500, label: 'IKE_AUTH (resposta)', info: 'autenticado; Child SA aceita', about: 'O GW-B responde para a porta que o NAT criou.' };
  ike(c, 'gwb', 'nat', { ...ar, dst: IP.nat, dp: NAT_PORT });
  ike(c, 'nat', 'gwa', { ...ar, dst: IP.gwaPriv, dp: 4500 });
  addSa(c, 'IKE', 'GW-A e GW-B', 'os dois sentidos', spi8('i') + ' / ' + spi8('r'), 'na porta 4500');
  childSas(c, 'gwa', 'gwb', SPI_A, SPI_B, 'ESP dentro de UDP 4500');
  tunnel(c, 'IPsec ativo, em UDP 4500', 'est');
  phase(c, 'Dados: ESP dentro de UDP', 'dados');
  const p = ping(IP.pca, IP.srv, false, size);
  const b = ping(IP.srv, IP.pca, true, size);
  plain(c, 'pca', 'gwa', p);
  esp(c, 'gwa', 'nat', { p, spi: SPI_B, seq: 1, src: IP.gwaPriv, dst: IP.gwb, natt: [4500, 4500] });
  esp(c, 'nat', 'gwb', { p, spi: SPI_B, seq: 1, src: IP.nat, dst: IP.gwb, natt: [NAT_PORT, 4500], about: 'O NAT traduz a porta UDP, como em qualquer outro tráfego. O ESP lá dentro não muda e o ICV continua válido.' });
  plain(c, 'gwb', 'srv', p);
  plain(c, 'srv', 'gwb', b);
  esp(c, 'gwb', 'nat', { p: b, spi: SPI_A, seq: 1, src: IP.gwb, dst: IP.nat, natt: [4500, NAT_PORT] });
  esp(c, 'nat', 'gwa', { p: b, spi: SPI_A, seq: 1, src: IP.gwb, dst: IP.gwaPriv, natt: [4500, 4500] });
  const last = c.tr.t;
  plain(c, 'gwa', 'pca', b);
  phase(c, 'Manter o mapeamento do NAT', 'ka');
  c.tr.t = last + NAT_KEEPALIVE;
  const total = IPH + UDPH + 1;
  tx(c, 'gwa', 'nat', { label: 'NAT-keepalive', proto: 'UDP', len: ETH + total, color: C0.tcp, fields: [...ipFields(IP.gwaPriv, IP.gwb, 'UDP (17)', total), ...udpFields(4500, 4500), ['Conteúdo', '0xff', 'um byte; o receptor ignora (RFC 3948, seção 2.3)']], info: 'um byte 0xff, após 20 s sem tráfego', about: 'Só serve para o NAT não apagar o mapeamento. Não prova que o outro lado está ativo.' });
  finish(c, 'nat', 'túnel ativo através do NAT', 'est');
  return c.tr;
}

// ==== WireGuard ====
const WGP = 51820;
const pub = (k: string) => 'chave pública de ' + k;
const zeros = '0'.repeat(32);
interface WgO { src: string; dst: string; at?: number; lost?: boolean; par?: boolean; k?: string; mac2?: string; about?: string; bad?: boolean; label?: string }
const wgHead = (o: WgO, n: number): Field[] => [...ipFields(o.src, o.dst, 'UDP (17)', IPH + UDPH + n), ...udpFields(WGP, WGP, 'a porta é configurável; 51820 é a deste exemplo')];

function wgInit(c: Ctx, from: string, to: string, o: WgO) {
  const k = o.k ?? '1';
  return tx(c, from, to, {
    label: o.label ?? 'Handshake Initiation', proto: 'WireGuard', len: ETH + IPH + UDPH + WG_LEN.init, color: o.bad ? C0.bad : C0.plain, at: o.at, lost: o.lost, par: o.par,
    fields: [
      ...wgHead(o, WG_LEN.init), { sec: 'WireGuard: Handshake Initiation (148 bytes)' },
      ['type', '1', ''], ['sender_index', '0x' + hex('wsi' + from + k, 4), 'o iniciador quer receber com este índice'],
      ['unencrypted_ephemeral', hex('eph' + from + k, 16), 'chave pública efêmera, nova a cada tentativa'],
      ['encrypted_static', hex('est' + from + k, 16), 'a ' + pub('quem inicia') + ', cifrada: só o destinatário a lê'],
      ['encrypted_timestamp', hex('ets' + from + k, 14), 'instante TAI64N: um valor antigo ou repetido é recusado'],
      ['mac1', hex('mac1' + from + k, 16), 'prova que o remetente conhece a chave pública do destinatário'],
      ['mac2', o.mac2 ?? zeros, o.mac2 ? 'calculado com o cookie recebido' : 'zero: nenhum cookie recebido'],
    ],
    info: 'efêmera nova, estática cifrada' + (o.mac2 ? ', com mac2' : ''),
    about: o.about ?? 'A primeira mensagem já autentica o iniciador. Não há algoritmos a negociar.',
  });
}
/** Sessão entre o iniciador e o respondedor: cada lado recebe com o índice que escolheu. */
function wgSession(c: Ctx, ini: string, resp: string, k = '1') {
  addSa(c, 'WG', label(c, ini), 'entrada', '0x' + hex('wsi' + ini + k, 4), 'sessão com ' + label(c, resp));
  addSa(c, 'WG', label(c, resp), 'entrada', '0x' + hex('wsr' + resp, 4), 'sessão com ' + label(c, ini));
}
function wgResp(c: Ctx, from: string, to: string, o: WgO) {
  const m = tx(c, from, to, {
    label: 'Handshake Response', proto: 'WireGuard', len: ETH + IPH + UDPH + WG_LEN.resp, color: C0.plain,
    fields: [
      ...wgHead(o, WG_LEN.resp), { sec: 'WireGuard: Handshake Response (92 bytes)' },
      ['type', '2', ''], ['sender_index', '0x' + hex('wsr' + from, 4), 'o respondedor quer receber com este índice'], ['receiver_index', '0x' + hex('wsi' + to + (o.k ?? '1'), 4), 'o índice recebido na iniciação'],
      ['unencrypted_ephemeral', hex('ephr' + from, 16), 'chave pública efêmera do respondedor'], ['encrypted_nothing', hex('en' + from, 16), 'só a etiqueta: prova que as chaves conferem'],
      ['mac1', hex('mac1r' + from, 16), ''], ['mac2', zeros, 'zero: nenhum cookie recebido'],
    ],
    info: 'efêmera do respondedor', about: 'Com esta resposta, os dois lados calculam as chaves da sessão. O respondedor ainda espera o primeiro pacote do iniciador para usá-las.',
  });
  wgSession(c, to, from, o.k);
  tunnel(c, 'sessão WireGuard criada', 'est');
  return m;
}
interface WgD extends WgO { p?: Inner; n: number }
function wgDt(c: Ctx, from: string, to: string, o: WgD) {
  const inner = o.p?.size ?? 0;
  const mtu = c.R.ev === 'mtu' ? WG_MTU : 1420;
  const total = o.p ? wgData(inner, false, mtu) : IPH + UDPH + WG_LEN.data0;
  const pad = o.p ? wgPad(inner, mtu) : 0;
  const m = tx(c, from, to, {
    label: o.label ?? (o.p ? 'Dados, contador ' + o.n : 'Keepalive, contador ' + o.n), proto: 'WireGuard', len: ETH + total, enc: true, color: o.bad ? C0.bad : C0.data, at: o.at, lost: o.lost, par: o.par,
    fields: [
      ...ipFields(o.src, o.dst, 'UDP (17)', total, 'cabeçalho externo'), ...udpFields(WGP, WGP), { sec: 'WireGuard: dados (cabeçalho em claro)' },
      ['type', '4', ''], ['receiver_index', '0x' + hex(from === 'gwb' ? 'wsi' + to + '1' : 'wsr' + to, 4), 'diz ao receptor qual sessão usar'], ['counter', String(o.n), 'cresce a cada pacote; base da antirrepetição e do nonce'],
      { sec: 'Dentro da cifra (só as pontas leem)' },
      ...(o.p ? ([['Origem e destino internos', o.p.src + ' > ' + o.p.dst, 'conferidos com os endereços permitidos do par'], ['Conteúdo', o.p.name + ', ' + inner + ' bytes', ''], ['Preenchimento', pad + ' bytes', 'até múltiplo de 16, sem passar da MTU do túnel']] as Field[]) : ([['Conteúdo', 'vazio', 'mantém ou confirma a sessão']] as Field[])),
      { sec: 'Verificação' }, ['Etiqueta Poly1305', hex('tag' + from + o.n, 16), 'autentica o conteúdo; o contador entra como nonce'],
    ],
    info: (o.p ? o.p.name + ' dentro, ' : '') + total + ' bytes', about: o.about ?? 'O pacote original vai inteiro dentro da cifra. Quem está no caminho vê os endereços externos, o tipo, o índice e o contador.',
  });
  if (o.p) (c.R.caps as CapRow[]).push({ t: m.tSend, titulo: 'WireGuard, contador ' + o.n, inner, ve: 'os endereços externos dos dois pares, o índice, o contador, o tamanho e o horário', parts: [['IPv4 externo', IPH, 'visivel'], ['UDP', UDPH, 'visivel'], ['Tipo, reservado e receiver_index', 8, 'visivel'], ['Contador', 8, 'autenticado'], ['Pacote IPv4 original inteiro', inner, 'cifrado'], ...(pad ? ([['Preenchimento', pad, 'cifrado']] as Part[]) : []), ['Etiqueta Poly1305', 16, 'autenticado']] });
  return m;
}
const peers = (c: Ctx, gw: string, rows: PeerLog['rows']) => (c.R.peers as PeerLog[]).push({ t: c.tr.t, gw, rows });
const PEERS_A = [{ peer: 'GW-B', ips: NET_B, end: IP.gwb + ':' + WGP }];
const PEERS_B = [{ peer: 'GW-A', ips: NET_A, end: IP.gwa + ':' + WGP }];

/** Handshake e ping completos entre os gateways. */
function wgPing(c: Ctx) {
  const q = ping(IP.pca, IP.srv);
  const r = ping(IP.srv, IP.pca, true);
  plain(c, 'pca', 'gwa', q);
  note(c, 'gwa', 'O destino 10.2.0.20 pertence ao par GW-B e não há sessão: o pacote espera o handshake.');
  phase(c, 'Handshake', 'hs');
  wgInit(c, 'gwa', 'gwb', { src: IP.gwa, dst: IP.gwb });
  wgResp(c, 'gwb', 'gwa', { src: IP.gwb, dst: IP.gwa });
  phase(c, 'Dados no túnel', 'dados');
  wgDt(c, 'gwa', 'gwb', { p: q, n: 0, src: IP.gwa, dst: IP.gwb });
  note(c, 'gwb', 'Primeiro pacote da sessão: confirma as chaves. Só agora o GW-B pode enviar dados nela.');
  plain(c, 'gwb', 'srv', q);
  plain(c, 'srv', 'gwb', r);
  wgDt(c, 'gwb', 'gwa', { p: r, n: 0, src: IP.gwb, dst: IP.gwa });
  plain(c, 'gwa', 'pca', r);
}

export function buildWg(P: WgParams): Trace {
  const ev = P.wev;
  if (ev === 'ok') {
    const c = ctx('wg', ['pca', 'gwa', 'gwb', 'srv'], {}, { ev });
    phase(c, 'Tráfego para o par', 'gatilho');
    peers(c, 'GW-A', PEERS_A);
    peers(c, 'GW-B', PEERS_B);
    wgPing(c);
    finish(c, ev, 'sessão ativa e ping respondido', 'est');
    return c.tr;
  }
  if (ev === 'carga') {
    const c = ctx('wg', ['pca', 'gwa', 'gwb', 'srv'], {}, { ev });
    peers(c, 'GW-B', PEERS_B);
    phase(c, 'GW-B sob carga', 'carga');
    drop(c, 'gwb', 'Muitos pedidos de handshake ao mesmo tempo: o GW-B passa a exigir o mac2.');
    const q = ping(IP.pca, IP.srv);
    plain(c, 'pca', 'gwa', q);
    const i = wgInit(c, 'gwa', 'gwb', { src: IP.gwa, dst: IP.gwb, about: 'O mac1 é válido, mas o mac2 está zerado: o GW-B não gasta processamento com a mensagem.' });
    tx(c, 'gwb', 'gwa', { label: 'Cookie Reply', proto: 'WireGuard', len: ETH + IPH + UDPH + WG_LEN.cookie, color: C0.enc, fields: [...wgHead({ src: IP.gwb, dst: IP.gwa }, WG_LEN.cookie), { sec: 'WireGuard: Cookie Reply (64 bytes)' }, ['type', '3', ''], ['receiver_index', '0x' + hex('wsigwa1', 4), ''], ['nonce', hex('ckn', 12), 'aleatório, 24 bytes'], ['encrypted_cookie', hex('cke', 16), 'cookie ligado ao endereço de origem; muda a cada 2 minutos']], info: 'cookie cifrado, 64 bytes', about: 'A resposta é menor que o pedido: não serve para amplificar tráfego.' });
    note(c, 'gwa', 'Guarda o cookie e espera o temporizador de 5 s: não reenvia de imediato (artigo, seção 6.6).');
    phase(c, 'Nova tentativa com mac2', 'hs');
    wgInit(c, 'gwa', 'gwb', { src: IP.gwa, dst: IP.gwb, k: '2', mac2: hex('mac2', 16), at: i.tSend + WG_T.rekeyTimeout, label: 'Handshake Initiation (com mac2)', about: 'Outra chave efêmera e, agora, o mac2 calculado com o cookie: prova que o GW-A recebe no endereço de origem.' });
    wgResp(c, 'gwb', 'gwa', { src: IP.gwb, dst: IP.gwa, k: '2' });
    phase(c, 'Dados no túnel', 'dados');
    wgDt(c, 'gwa', 'gwb', { p: q, n: 0, src: IP.gwa, dst: IP.gwb });
    plain(c, 'gwb', 'srv', q);
    finish(c, ev, 'handshake concluído sob carga', 'est');
    return c.tr;
  }
  if (ev === 'mudo') {
    const c = ctx('wg', ['att', 'gwb'], {}, { ev });
    peers(c, 'GW-B', PEERS_B);
    phase(c, 'Tentativas sem autenticação', 'mudo');
    const o = { src: IP.att, dst: IP.gwb, bad: true };
    tx(c, 'att', 'gwb', { label: 'UDP qualquer', proto: 'UDP', len: ETH + IPH + UDPH + 32, color: C0.bad, fields: [...wgHead(o, 32), ['Conteúdo', '32 bytes sem significado', '']], info: 'porta 51820', about: 'Um pacote qualquer para a porta do WireGuard.' });
    drop(c, 'gwb', 'Não é uma mensagem do WireGuard: descarte silencioso.');
    c.tr.wait(1000);
    wgInit(c, 'att', 'gwb', { ...o, k: 'x', label: 'Handshake Initiation (mac1 inválido)', about: 'Quem não conhece a chave pública do GW-B não consegue calcular o mac1.' });
    drop(c, 'gwb', 'mac1 inválido: descarte silencioso, sem calcular nada caro.');
    c.tr.wait(1000);
    wgInit(c, 'att', 'gwb', { ...o, k: 'y', label: 'Handshake Initiation (chave não cadastrada)', about: 'O mac1 está certo, mas a chave pública de quem inicia não está na tabela de pares.' });
    drop(c, 'gwb', 'A chave pública decifrada não pertence a nenhum par: descarte silencioso.');
    finish(c, ev, 'nenhuma resposta enviada', 'est');
    return c.tr;
  }
  if (ev === 'rede') {
    const c = ctx('wg', ['nb', 'gwb', 'srv'], {}, { ev });
    const row = (ip: string) => [{ peer: 'Notebook', ips: IP.nbTun + '/32', end: ip + ':' + WGP }];
    phase(c, 'Rede de casa', 'r1');
    peers(c, 'GW-B', row(IP.nb1));
    wgSession(c, 'nb', 'gwb');
    tunnel(c, 'sessão WireGuard ativa', 'est');
    const go = (ext: string, n: number) => {
      const q = ping(IP.nbTun, IP.srv, false, 84, n + 1);
      const r = ping(IP.srv, IP.nbTun, true, 84, n + 1);
      wgDt(c, 'nb', 'gwb', { p: q, n, src: ext, dst: IP.gwb });
      if (n) {
        peers(c, 'GW-B', row(ext));
        note(c, 'gwb', 'Pacote autêntico vindo de ' + ext + ': o GW-B atualiza o endereço externo do par.');
      }
      plain(c, 'gwb', 'srv', q);
      plain(c, 'srv', 'gwb', r);
      wgDt(c, 'gwb', 'nb', { p: r, n, src: IP.gwb, dst: ext });
    };
    go(IP.nb1, 0);
    phase(c, 'Rede móvel', 'r2');
    c.tr.wait(3000);
    note(c, 'nb', 'O Notebook troca de rede: o endereço externo passa a ser ' + IP.nb2 + '. A sessão e o endereço interno continuam.');
    go(IP.nb2, 1);
    finish(c, ev, 'mudou de rede sem novo handshake', 'est');
    return c.tr;
  }

  // rota e origem: três gateways
  const T: PeerRow[] = [{ peer: 'gwb', ips: [NET_B] }, { peer: 'gwc', ips: ['10.3.0.0/24'] }];
  const rows = [...PEERS_A, { peer: 'GW-C', ips: '10.3.0.0/24', end: IP.gwc + ':' + WGP }];
  const c = ctx('wg', ['pca', 'gwa', 'gwb', 'gwc'], {}, { ev });
  peers(c, 'GW-A', rows);
  wgSession(c, 'gwa', 'gwb');
  wgSession(c, 'gwa', 'gwc', '2');
  tunnel(c, 'sessões ativas com GW-B e GW-C', 'est');
  if (ev === 'rota') {
    phase(c, 'O destino escolhe o par', 'rota');
    const cnt: Record<string, number> = { gwb: 0, gwc: 0 };
    [IP.srv, IP.srvc, '10.9.0.9'].forEach((dst) => {
      const p = ping(IP.pca, dst);
      plain(c, 'pca', 'gwa', p);
      const k = lookupPeer(T, dst);
      if (k) {
        note(c, 'gwa', dst + ' pertence ao par ' + COL[k].label + ': cifra com a sessão dele.');
        wgDt(c, 'gwa', k, { p, n: cnt[k]++, src: IP.gwa, dst: k === 'gwb' ? IP.gwb : IP.gwc });
      } else {
        drop(c, 'gwa', dst + ' não pertence a nenhum par: pacote descartado.');
        tx(c, 'gwa', 'pca', { label: 'ICMP: sem rota', proto: 'ICMP', len: ETH + 56, color: C0.bad, fields: [...ipFields('10.1.0.1', IP.pca, 'ICMP (1)', 56), { sec: 'ICMP' }, ['Tipo', 'Destination Unreachable (3)', 'o artigo (seção 3) descreve o aviso como "no route to host"']], info: 'destino sem par', about: 'O WireGuard avisa o remetente de que não há par para o destino.' });
      }
    });
    finish(c, ev, 'dois entregues, um sem par', 'est');
  } else {
    phase(c, 'Origem que não é do par', 'origem');
    const falso = ping(IP.srvc, IP.pca);
    wgDt(c, 'gwb', 'gwa', { p: falso, n: 0, src: IP.gwb, dst: IP.gwa, bad: true, label: 'Dados com origem ' + IP.srvc, about: 'O GW-B é um par legítimo e o pacote é autêntico, mas a origem interna é um endereço da rede C.' });
    note(c, 'gwa', 'O pacote decifra e autentica com a sessão do GW-B.');
    if (lookupPeer(T, falso.src) !== 'gwb') drop(c, 'gwa', 'A origem ' + falso.src + ' pertence ao par GW-C, não ao GW-B: pacote descartado.');
    phase(c, 'Origem correta', 'certo');
    const bom = ping(IP.srv, IP.pca);
    wgDt(c, 'gwb', 'gwa', { p: bom, n: 1, src: IP.gwb, dst: IP.gwa });
    if (lookupPeer(T, bom.src) === 'gwb') plain(c, 'gwa', 'pca', bom);
    finish(c, ev, 'origem falsa descartada', 'est');
  }
  return c.tr;
}

// ==== operação e comparação ====
export function buildOp(P: OpParams): Trace {
  const wg = P.oproto === 'wg';
  if (P.oev === 'ping') {
    const c = ctx('op', ['pca', 'gwa', 'gwb', 'srv'], {}, { ev: 'ping' });
    phase(c, 'IPsec: negociação', 'ip1');
    plain(c, 'pca', 'gwa', ping(IP.pca, IP.srv));
    initPair(c);
    authPair(c, false);
    phase(c, 'IPsec: dados', 'ip2');
    const q = ping(IP.pca, IP.srv);
    const r = ping(IP.srv, IP.pca, true);
    esp(c, 'gwa', 'gwb', { p: q, spi: SPI_B, seq: 1, src: IP.gwa, dst: IP.gwb });
    plain(c, 'gwb', 'srv', q);
    plain(c, 'srv', 'gwb', r);
    esp(c, 'gwb', 'gwa', { p: r, spi: SPI_A, seq: 1, src: IP.gwb, dst: IP.gwa });
    plain(c, 'gwa', 'pca', r);
    const sum = (proto: string) => c.tr.msgs.filter((m) => m.proto === proto).reduce((a, m) => a + m.len, 0);
    const n = (proto: string, f: (m: Message) => boolean = () => true) => c.tr.msgs.filter((m) => m.proto === proto && f(m)).length;
    (c.R.sas as SaRow[]).forEach((s) => (s.end = c.tr.t));
    c.tr.wait(1000);
    tunnel(c, 'IPsec desligado; agora o WireGuard', 'closed');
    phase(c, 'WireGuard: o mesmo ping', 'wg');
    peers(c, 'GW-A', PEERS_A);
    wgPing(c);
    const wgCtl = c.tr.msgs.filter((m) => m.proto === 'WireGuard' && String(m.label).startsWith('Handshake'));
    c.R.cmp = { ikeN: n('IKEv2'), ikeB: sum('IKEv2'), wgN: wgCtl.length, wgB: wgCtl.reduce((a, m) => a + m.len, 0), esp: espTunnel(84), wg: wgData(84) };
    finish(c, 'ping', 'mesmo ping nos dois túneis', 'est');
    return c.tr;
  }
  const send = (c: Ctx, from: string, to: string, p: Inner, n: number, src: string, dst: string, o: { lost?: boolean; at?: number } = {}) =>
    wg ? wgDt(c, from, to, { p, n: n - 1, src, dst, ...o }) : esp(c, from, to, { p, spi: from === 'gwb' ? SPI_A : SPI_B, seq: n, src, dst, ...o });
  const up = (c: Ctx, a = 'gwa') => {
    if (wg) {
      wgSession(c, a, 'gwb');
      tunnel(c, 'sessão WireGuard ativa', 'est');
    } else ready(c, a);
  };

  if (P.oev === 'divisao') {
    const total = P.osplit === 'total';
    const c = ctx('op', ['nb', 'gwb', 'srv', 'web', 'dns'], {}, { ev: 'divisao', total, wg });
    phase(c, 'Acesso à rede da empresa', 'emp');
    up(c, 'nb');
    if (wg) peers(c, 'Notebook', [{ peer: 'GW-B', ips: total ? '0.0.0.0/0' : NET_B, end: IP.gwb + ':' + WGP }]);
    let n = 1;
    send(c, 'nb', 'gwb', { ...ping(IP.nbTun, IP.srv), name: 'HTTPS para o Servidor B', size: 576 }, n++, IP.nb1, IP.gwb);
    plain(c, 'gwb', 'srv', { ...ping(IP.nbTun, IP.srv), name: 'HTTPS para o Servidor B', size: 576 }, { proto: 'TCP', fields: ipFields(IP.nbTun, IP.srv, 'TCP (6)', 576) });
    phase(c, total ? 'Internet pelo túnel' : 'Internet fora do túnel', 'int');
    const casos: [string, string, string, string, string, number][] = [['dns', IP.dns, 'Consulta DNS (UDP 53)', 'DNS', 'UDP (17)', 72], ['web', IP.web, 'HTTPS para o site', 'TCP', 'TCP (6)', 576]];
    casos.forEach(([k, dst, name, proto, ipp, size]) => {
      const clear = (from: string, src: string, about: string) => tx(c, from, k, { label: name, proto, len: ETH + size, color: proto === 'DNS' ? C0.bad : C0.tcp, fields: ipFields(src, dst, ipp, size), info: src + ' > ' + dst, about });
      if (total) {
        send(c, 'nb', 'gwb', { src: IP.nbTun, dst, name, size }, n++, IP.nb1, IP.gwb);
        clear('gwb', IP.gwb, 'O GW-B decifra, traduz a origem e envia à Internet. A partir daqui, a VPN não protege mais.');
      } else clear('nb', IP.nb1, proto === 'DNS' ? 'A consulta sai em claro: a rede local e o provedor veem quais nomes o Notebook procura.' : 'Sai direto, sem VPN. O HTTPS protege o conteúdo, mas o endereço do site fica visível.');
    });
    finish(c, total ? 'total' : 'dividido', total ? 'tudo passa pelo GW-B' : 'só a rede da empresa no túnel', total ? 'est' : 'warn');
    return c.tr;
  }
  if (P.oev === 'mtu') {
    const c = ctx('op', ['pca', 'gwa', 'gwb', 'srv'], {}, { ev: 'mtu', wg });
    const mtu = wg ? WG_MTU : maxInner('esp');
    c.R.mtu = mtu;
    phase(c, 'Pacote de 1500 bytes', 'grande');
    up(c);
    if (wg) peers(c, 'GW-A', PEERS_A);
    const big = ping(IP.pca, IP.srv, false, MTU);
    plain(c, 'pca', 'gwa', big, { about: 'Cabe na rede local, com o bit DF ligado: ninguém pode fragmentá-lo.' });
    drop(c, 'gwa', 'Com o cabeçalho do túnel, o pacote passaria de 1500 bytes: não cabe e não pode ser fragmentado.');
    tx(c, 'gwa', 'pca', { label: 'ICMP 3/4: fragmentação necessária', proto: 'ICMP', len: ETH + 56, color: C0.bad, fields: [...ipFields('10.1.0.1', IP.pca, 'ICMP (1)', 56), { sec: 'ICMP' }, ['Tipo e código', '3/4 (Fragmentation Needed)', 'RFC 792 e RFC 1191'], ['MTU do próximo salto', String(mtu), wg ? 'a MTU da interface do WireGuard' : 'o maior pacote que cabe no ESP']], info: 'MTU ' + mtu, about: 'Se um firewall bloquear este aviso, o PC-A continua enviando pacotes que somem.' });
    phase(c, 'Pacote ajustado', 'ajuste');
    const ok = ping(IP.pca, IP.srv, false, mtu, 2);
    plain(c, 'pca', 'gwa', ok);
    send(c, 'gwa', 'gwb', ok, 1, IP.gwa, IP.gwb);
    plain(c, 'gwb', 'srv', ok);
    finish(c, 'mtu', 'MTU do túnel: ' + mtu + ' bytes', 'est');
    return c.tr;
  }
  // par fora do ar
  const c = ctx('op', ['pca', 'gwa', 'gwb'], { gwb: { sub: 'desligado' } }, { ev: 'caido', wg });
  phase(c, 'O GW-B desligou', 'caiu');
  up(c);
  if (wg) peers(c, 'GW-A', PEERS_A);
  const q = ping(IP.pca, IP.srv);
  plain(c, 'pca', 'gwa', q);
  const d = send(c, 'gwa', 'gwb', q, 1, IP.gwa, IP.gwb, { lost: true });
  if (wg) {
    phase(c, 'Novos handshakes', 'tenta');
    const n = WG_T.rekeyAttempt / WG_T.rekeyTimeout;
    const t0 = d.tSend + WG_T.keepalive + WG_T.rekeyTimeout;
    c.tr.lg(t0, 'Enviou dados e nada voltou em 15 s: o GW-A inicia outro handshake.', 'warn');
    for (let i = 0; i < n; i++) wgInit(c, 'gwa', 'gwb', { src: IP.gwa, dst: IP.gwb, k: 'r' + i, at: t0 + i * WG_T.rekeyTimeout, lost: true, about: 'Nova tentativa, com outra chave efêmera, a cada 5 s.' });
    c.tr.t = t0 + WG_T.rekeyAttempt;
    drop(c, 'gwa', '90 s de tentativas: o GW-A desiste e descarta a fila. Um novo pacote do PC-A recomeça o processo.');
    c.R.tent = n;
  } else {
    phase(c, 'Verificação de atividade', 'tenta');
    let t = c.tr.t + 10000;
    c.tr.lg(t, 'Só há tráfego de saída: o GW-A precisa confirmar se o GW-B está ativo.', 'warn');
    for (let i = 0; i < IKE_TRIES; i++) {
      ike(c, 'gwa', 'gwb', { x: 'INFORMATIONAL', mid: 2, sk: true, p: [], src: IP.gwa, dst: IP.gwb, at: t, lost: true, label: 'INFORMATIONAL vazio' + (i ? ' (repetido)' : ''), info: i ? 'mesma mensagem, espera dobrada' : 'está ativo?', about: 'Um pedido vazio que exige resposta. A repetição usa o mesmo Message ID e uma espera cada vez maior.' });
      t += IKE_RETRY * 2 ** i;
    }
    c.tr.t = t;
    (c.R.sas as SaRow[]).forEach((s) => (s.end = c.tr.t));
    drop(c, 'gwa', 'Sem resposta: o GW-A conclui que o GW-B caiu e apaga a IKE SA e as Child SAs.');
    c.R.tent = IKE_TRIES;
  }
  tunnel(c, wg ? 'sessão sem resposta' : 'SAs apagadas', 'closed');
  finish(c, wg ? 'caido-wg' : 'caido-ipsec', 'par considerado fora do ar', 'bad');
  return c.tr;
}

