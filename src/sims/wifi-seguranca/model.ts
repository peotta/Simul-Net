// Modelo do simulador de segurança Wi-Fi (RSNA, IEEE 802.11-2024, cláusula 12): endereços, temporizadores, tamanhos e
// construtores dos campos dos frames (cabeçalho 802.11, EAPOL-Key, SAE, Deauthentication, SA Query e EAP).
// Simplificações (detalhadas na aba Referência): valores de chaves, nonces e MICs ilustrativos (determinísticos, sem
// criptografia real), sem ACKs nem disputa do meio (assunto do simulador Wi-Fi: operação), cifra CCMP-128 e grupo 19 do SAE.
import { hex, type Field } from '../../sim-core';

export const GREEN = '#7BD88F';
export const SSID = 'LabRedes';

/** Endereços MAC da faixa de documentação (RFC 9542) e IPs de documentação (RFC 5737). */
export const MAC = {
  sta: '00:00:5e:00:53:21',
  ap: '00:00:5e:00:53:a1',
  /** Equipamento de terceiro nos cenários de risco: um AP falso usa outro BSSID; a desautenticação forjada imita o do AP. */
  att: '00:00:5e:00:53:66',
};
export const IP = { ap: '192.0.2.2', srv: '192.0.2.10' };
export const BROADCAST = 'ff:ff:ff:ff:ff:ff';

// ---- temporização ----
/** Tempo no ar de um frame de gerência ou EAPOL a 6 Mb/s (aproximação) e intervalo entre frames sucessivos. */
export const T_FRAME = 0.15;
export const GAP = 0.06;
/** Retransmissão do 4-way handshake: 100 ms na primeira espera, metade do Listen Interval na segunda e o Listen Interval nas seguintes (12.7.6.6). */
export const T_RETRY1 = 100;
/** Listen Interval de 10 beacons de 102,4 ms (o mesmo do simulador de operação). */
export const LISTEN_MS = 1024;
/** dot11RSNAConfigPairwiseUpdateCount: valor padrão 3 (anexo C). */
export const PAIRWISE_UPDATE_COUNT = 3;
/** dot11RSNASAERetransPeriod: valor padrão 2000 ms (anexo C). */
export const SAE_RETRANS = 2000;
/** dot11RSNASAESync e dot11RSNASAEAntiCloggingThreshold são capacidades do equipamento; o padrão não fixa valor. Valores ilustrativos. */
export const SAE_SYNC = 2;
export const SAE_CLOG_THRESHOLD = 5;
/** dot11AssociationSAQueryRetryTimeout (201 TU) e dot11AssociationSAQueryMaximumTimeout (1000 TU), valores padrão (anexo C). */
export const TU = 1.024;
export const SAQ_RETRY = 201 * TU;
export const SAQ_MAX = 1000 * TU;
/** Trecho entre o AP e o servidor RADIUS (rede cabeada) e tempo de processamento do servidor, ilustrativos. */
export const T_WIRE = 1;
export const T_SRV = 2;

const f1 = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', ',');

/** Tempo simulado em escala humana, de microssegundos a horas. */
export function fmtTime(ms: number): string {
  if (ms < 1) return f1(ms * 1000) + ' µs';
  if (ms < 1000) return f1(ms) + ' ms';
  if (ms < 60000) return f1(ms / 1000) + ' s';
  if (ms < 3600000) return f1(ms / 60000) + ' min';
  return f1(ms / 3600000) + ' h';
}

// ---- tamanhos (frame 802.11 inteiro, com o FCS de 4 bytes; convenção em docs/arquitetura.md) ----
/** Cabeçalho MAC de 24 bytes, LLC/SNAP de 8, cabeçalho EAPOL de 4 e descritor de chave de 95 bytes com MIC de 16 (Figura 12-35). */
export const EAPOL_KEY_BASE = 24 + 8 + 4 + 95 + 4;
/** RSNE com uma cifra de grupo, uma par a par, uma AKM e as RSN Capabilities: 22 bytes. */
export const RSNE_LEN = 22;
/** GTK KDE: cabeçalho de 6 bytes, 2 de Key ID e 16 da GTK (CCMP-128). */
export const GTK_KDE_LEN = 24;
/** IGTK KDE: cabeçalho de 6, Key ID 2, IPN 6 e IGTK 16 (BIP-CMAC-128). */
export const IGTK_KDE_LEN = 30;
/** PMKID KDE: cabeçalho de 6 e PMKID de 16. */
export const PMKID_KDE_LEN = 22;
/** Key Data cifrado com AES Key Wrap: completado a múltiplo de 8 e acrescido de 8 bytes (RFC 3394). */
export const wrap = (n: number): number => Math.ceil(n / 8) * 8 + 8;

export const LEN = {
  auth: 34,
  /** SAE Commit, grupo 19: cabeçalho 24, algoritmo, sequência e status 6, grupo 2, escalar 32, elemento 64 e FCS 4. */
  saeCommit: 24 + 6 + 2 + 32 + 64 + 4,
  /** Pedido de token: grupo 2 e o token (32 bytes, ilustrativo). */
  saeTokenReq: 24 + 6 + 2 + 32 + 4,
  saeToken: 32,
  /** SAE Confirm: Send-Confirm 2 e Confirm 32 (SHA-256). */
  saeConfirm: 24 + 6 + 2 + 32 + 4,
  assocReq: 140,
  assocResp: 90,
  /** Diffie-Hellman Parameter element do OWE, grupo 19: cabeçalho 3, grupo 2 e chave pública 32 (representação compacta, RFC 8110, seção 4.3). */
  owePar: 3 + 2 + 32,
  deauth: 24 + 2 + 4,
  /** Frame protegido com CCMP: cabeçalho CCMP de 8 e MIC de 8 bytes. */
  ccmp: 16,
  saQuery: 24 + 1 + 1 + 2 + 4,
  data: 1528,
};

// ---- cabeçalho 802.11 ----

export interface Hdr {
  type: 'mgmt' | 'data';
  sub: string;
  subNum: number;
  ra: string;
  ta: string;
  a3: string;
  toDs?: boolean;
  fromDs?: boolean;
  protectedFrame?: boolean;
  retry?: boolean;
  seq: number;
}

export function hdrFields(h: Hdr, what3: string): Field[] {
  const flags = [h.toDs ? 'To DS=1' : 'To DS=0', h.fromDs ? 'From DS=1' : 'From DS=0', 'Retry=' + (h.retry ? 1 : 0), 'Protected Frame=' + (h.protectedFrame ? 1 : 0)].join('; ');
  return [
    { sec: 'IEEE 802.11: cabeçalho MAC' },
    ['Tipo', h.type === 'mgmt' ? 'Gerência (0)' : 'Dados (2)', h.type === 'mgmt' ? 'gerencia a autenticação e a associação' : 'carrega dados; o EAPOL também viaja em frames de dados'],
    ['Subtipo', h.sub + ' (' + h.subNum + ')', ''],
    ['Flags', flags, h.protectedFrame ? 'Protected Frame=1: o corpo vai cifrado e autenticado com a chave temporal (CCMP)' : 'Protected Frame=0: o corpo vai em claro'],
    ['Address 1 (RA)', h.ra, 'receptor'],
    ['Address 2 (TA)', h.ta, 'transmissor: quem diz ter enviado o frame'],
    ['Address 3', h.a3, what3],
    ['Sequence Control', 'número ' + h.seq + ', fragmento 0', ''],
  ];
}

export const fcs = (seed: string): Field[] => [{ sec: 'Verificação' }, ['FCS', hex('fcs' + seed, 4), 'CRC-32: detecta erros de transmissão, mas não prova quem enviou']];

// ---- RSNE ----

export type Akm = 'psk' | 'sae' | 'eap' | 'owe' | 'psk+sae';
const AKM_TXT: Record<Akm, string> = {
  psk: '00-0F-AC:2 (PSK)',
  sae: '00-0F-AC:8 (SAE)',
  eap: '00-0F-AC:1 (802.1X)',
  owe: '00-0F-AC:18 (OWE)',
  'psk+sae': '00-0F-AC:2 (PSK) e 00-0F-AC:8 (SAE)',
};

export function rsneField(akm: Akm, mfpc: boolean, mfpr: boolean, pmkid?: string): Field {
  return ['RSN (IE 48)', 'cifras de grupo e par a par 00-0F-AC:4 (CCMP-128); AKM ' + AKM_TXT[akm] + '; MFPC=' + (mfpc ? 1 : 0) + ', MFPR=' + (mfpr ? 1 : 0) + (pmkid ? '; PMKID ' + pmkid : ''), 'a política de segurança (9.4.2.23). MFPC e MFPR negociam a proteção dos frames de gerência (Tabela 12-5)' + (pmkid ? '. O PMKID pede o reuso de uma PMKSA em cache (12.6.8.3)' : '')];
}

// ---- EAPOL-Key ----

export interface KeyInfo {
  /** Key Descriptor Version: 2 (HMAC-SHA-1-128 e AES Key Wrap) com a AKM 2; 0 com as AKMs que definem os algoritmos (SAE, OWE). */
  ver: number;
  pairwise: boolean;
  install: boolean;
  ack: boolean;
  mic: boolean;
  secure: boolean;
  enc: boolean;
}

export interface EapolKey {
  /** Rótulo da mensagem: 1/4, 2/4, 3/4, 4/4, Grupo 1/2 ou Grupo 2/2. */
  msg: string;
  ki: KeyInfo;
  replay: number;
  nonce: string;
  micVal: string;
  rsc: string;
  keyData: [string, string][];
  keyDataLen: number;
}

export function eapolKeyFields(k: EapolKey): Field[] {
  const bits = ['Key Descriptor Version=' + k.ki.ver, 'Key Type=' + (k.ki.pairwise ? '1 (Pairwise)' : '0 (Group)'), 'Install=' + (k.ki.install ? 1 : 0), 'Key Ack=' + (k.ki.ack ? 1 : 0), 'Key MIC=' + (k.ki.mic ? 1 : 0), 'Secure=' + (k.ki.secure ? 1 : 0), 'Encrypted Key Data=' + (k.ki.enc ? 1 : 0)].join('; ');
  const f: Field[] = [
    { sec: 'LLC/SNAP' },
    ['EtherType', '0x888E', 'EAPOL'],
    { sec: 'EAPOL (IEEE 802.1X-2020, seção 11.3)' },
    ['Tipo do pacote', '3 (EAPOL-Key)', 'transporta chaves e o handshake de quatro vias'],
    { sec: 'EAPOL-Key, descritor IEEE 802.11 (12.7.2, Figura 12-35)' },
    ['Descriptor Type', '2 (RSN)', 'descritor do IEEE 802.11'],
    ['Key Information', bits, k.ki.ack ? 'Key Ack=1: enviado pelo autenticador (o AP)' : 'Key Ack=0: resposta do suplicante (o cliente)'],
    ['Key Length', k.ki.pairwise && k.msg !== '2/4' && k.msg !== '4/4' ? '16' : '0', 'tamanho da chave temporal do CCMP-128 (Tabela 12-8)'],
    ['Key Replay Counter', String(k.replay), k.ki.ack ? 'o AP incrementa a cada EAPOL-Key; o cliente descarta valores já vistos' : 'repete o contador da mensagem que responde'],
    ['Key Nonce', k.nonce, k.nonce === '0' ? 'sem nonce nesta mensagem' : 'número aleatório de 32 bytes usado uma única vez'],
    ['EAPOL-Key IV', '0', ''],
    ['RSC', k.rsc, k.rsc === '0' ? '' : 'contador de pacotes de grupo: o cliente começa a aceitar frames de grupo a partir daqui'],
    ['Key MIC', k.ki.mic ? k.micVal : '0 (ausente)', k.ki.mic ? 'código de integridade calculado com a KCK, com o próprio campo zerado (12.7.2, alínea h)' : 'a mensagem 1 não tem MIC: ainda não há PTK'],
    ['Key Data Length', String(k.keyDataLen), ''],
  ];
  if (k.keyData.length) {
    f.push({ sec: 'Key Data' + (k.ki.enc ? ' (cifrado com a KEK, AES Key Wrap)' : '') });
    k.keyData.forEach(([n, v]) => f.push([n, v, '']));
  }
  return f;
}

// ---- autenticação SAE ----

export function authFields(alg: 0 | 3, seq: number, status: string, extra: Field[] = []): Field[] {
  return [
    { sec: 'Corpo da Authentication (9.3.3.11)' },
    ['Authentication Algorithm', alg === 3 ? '3 (SAE)' : '0 (Open System)', alg === 3 ? 'SAE: prova a posse da senha sem revelá-la (12.4)' : 'sistema aberto: não prova identidade'],
    ['Transaction Sequence', String(seq), alg === 3 ? (seq === 1 ? 'SAE Commit (12.4.7.3)' : 'SAE Confirm (12.4.7.4)') : seq === 1 ? 'pedido' : 'resposta'],
    ['Status Code', status, ''],
    ...extra,
  ];
}

export const saeCommitBody = (who: string, token?: string): Field[] => [
  ['Finite Cyclic Group', '19 (curva elíptica NIST P-256)', 'grupo escolhido (9.4.1.40)'],
  ...(token ? [['Anti-Clogging Token', token, 'o token devolvido pelo AP: prova que o endereço de origem recebe frames (12.4.6)'] as Field] : []),
  ['Scalar', hex('scalar' + who, 32), 'compromisso com um único palpite da senha (12.4.5.3)'],
  ['Finite Field Element', hex('elem' + who, 64), 'o elemento do grupo: junto com o escalar, não revela a senha'],
];

export const saeConfirmBody = (who: string, sc: number, ok: boolean): Field[] => [
  ['Send-Confirm', String(sc), 'contador de confirmações enviadas (9.4.1.35)'],
  ['Confirm', hex('confirm' + who + (ok ? '' : 'x'), 32), 'prova de que o lado calculou a mesma chave: CN(SAE-KCK, ...) (12.4.5.5)'],
];

// ---- EAP (resumido, para o modo empresarial) ----

export const eapFields = (code: string, id: number, type: string, data: string): Field[] => [
  { sec: 'LLC/SNAP' },
  ['EtherType', '0x888E', 'EAPOL'],
  { sec: 'EAPOL (IEEE 802.1X-2020, seção 11.3)' },
  ['Tipo do pacote', '0 (EAP-Packet)', 'carrega um pacote EAP'],
  { sec: 'EAP (RFC 3748, seção 4)' },
  ['Code', code, ''],
  ['Identifier', String(id), 'liga a resposta ao pedido'],
  ...(type ? [['Type', type, ''] as Field] : []),
  ...(data ? [['Type-Data', data, ''] as Field] : []),
];

// ---- chaves ilustrativas ----

export interface KeySet {
  src: string;
  srcVal: string;
  pmk: string;
  pmkid: string;
  kck: string;
  kek: string;
  tk: string;
  gtk: string;
  anonce: string;
  snonce: string;
}

export function keySet(seed: string, src: string, srcVal: string): KeySet {
  return {
    src,
    srcVal,
    pmk: hex('pmk' + seed, 32),
    pmkid: hex('pmkid' + seed, 16),
    kck: hex('kck' + seed, 16),
    kek: hex('kek' + seed, 16),
    tk: hex('tk' + seed, 16),
    gtk: hex('gtk' + seed, 16),
    anonce: hex('anonce' + seed, 32),
    snonce: hex('snonce' + seed, 32),
  };
}

/** Encurta um valor hexadecimal longo para os rótulos. */
export const short = (h: string): string => (h.length > 16 ? h.slice(0, 8) + '...' + h.slice(-4) : h);
