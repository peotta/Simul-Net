// Motor do simulador de segurança Wi-Fi (RSNA, IEEE 802.11-2024, cláusula 12). Quatro modos: WPA2-Personal (PSK e o
// handshake de quatro vias), SAE (a autenticação do WPA3-Personal), modo empresarial (802.1X/EAP e RADIUS) e proteção de
// frames de gerência (PMF) com OWE. Cada modo monta o trace e registra em tr.raw as chaves, a porta controlada e o resultado,
// usados pelas abas Chaves e Comparação e pelo texto do Experimento.
import { COLORS as C0, hex, newTrace, type Column, type Field, type Message, type StateDef, type Trace } from '../../sim-core';
import { METHODS, type MethodKey } from '../802-1x/model';
import {
  authFields,
  BROADCAST,
  EAPOL_KEY_BASE,
  eapFields,
  eapolKeyFields,
  fcs,
  GAP,
  GREEN,
  GTK_KDE_LEN,
  hdrFields,
  IGTK_KDE_LEN,
  IP,
  keySet,
  LEN,
  LISTEN_MS,
  MAC,
  PAIRWISE_UPDATE_COUNT,
  PMKID_KDE_LEN,
  rsneField,
  RSNE_LEN,
  SAE_CLOG_THRESHOLD,
  SAE_RETRANS,
  SAE_SYNC,
  saeCommitBody,
  saeConfirmBody,
  SAQ_RETRY,
  short,
  SSID,
  T_FRAME,
  T_RETRY1,
  T_SRV,
  T_WIRE,
  wrap,
  type Akm,
  type EapolKey,
  type Hdr,
  type KeySet,
} from './model';

// ---- base comum ----

const COL: Record<string, Omit<Column, 'key'>> = {
  sta: { label: 'Notebook', sub: 'cliente (suplicante)', addr: MAC.sta },
  ap: { label: 'AP-01', sub: 'ponto de acesso (autenticador)', addr: MAC.ap },
  srv: { label: 'RADIUS', sub: 'servidor de autenticação', addr: IP.srv },
  att: { label: 'Equipamento de terceiro', sub: 'fora do controle da rede', addr: MAC.att },
  stb: { label: 'Cliente B', sub: 'outro cliente da rede', addr: '00:00:5e:00:53:23' },
};

const STATES: StateDef[] = [
  { key: 'phase', label: 'Fase' },
  { key: 'sta', label: 'Estado do cliente (802.11)' },
  { key: 'porta', label: 'Porta controlada' },
  { key: 'res', label: 'Resultado' },
];

export interface KeyLog {
  t: number;
  /** Chave instalada, derivada ou exposta. */
  k: string;
  text: string;
  cls: string;
}

interface Ctx {
  tr: Trace;
  R: Trace['raw'];
  seq: number;
  ks: KeySet;
}

function ctx(sub: string, cols: string[], ks: KeySet, over: Record<string, Partial<Column>> = {}, extra: Record<string, unknown> = {}): Ctx {
  const columns: Column[] = cols.map((k) => ({ key: k, ...COL[k], ...(over[k] || {}) }));
  const tr = newTrace(columns, STATES, 1);
  tr.raw = { sub, mode: sub, res: '', keys: ks, keylog: [] as KeyLog[], port: [] as { t: number; open: boolean }[], capt: [] as string[], tEnd: 0, ...extra };
  const c = { tr, R: tr.raw, seq: 100, ks };
  tr.st(0, 'phase', 'início', 'warn');
  tr.st(0, 'res', 'em andamento', 'warn');
  tr.st(0, 'porta', 'fechada: só EAPOL', 'closed');
  return c;
}

const key = (c: Ctx, k: string, text: string, cls = 'ok') => (c.R.keylog as KeyLog[]).push({ t: c.tr.t, k, text, cls });

function port(c: Ctx, open: boolean) {
  c.tr.st(c.tr.t, 'porta', open ? 'aberta: dados protegidos passam' : 'fechada: só EAPOL', open ? 'est' : 'closed');
  (c.R.port as { t: number; open: boolean }[]).push({ t: c.tr.t, open });
}

const staState = (c: Ctx, n: 1 | 2 | 3) => {
  const T = { 1: 'estado 1: não autenticado', 2: 'estado 2: autenticado, não associado', 3: 'estado 3: associado' };
  c.tr.st(c.tr.t, 'sta', T[n], n === 3 ? 'est' : n === 2 ? 'warn' : 'closed');
};

function finish(c: Ctx, res: string, text: string, cls: 'est' | 'bad' | 'warn') {
  const { tr, R } = c;
  R.res = res;
  tr.phase('Resultado', 'resultado');
  tr.st(tr.t, 'phase', 'concluído', cls === 'bad' ? 'bad' : 'est');
  tr.st(tr.t, 'res', text, cls);
  tr.mile(tr.t, text.length > 32 ? text.slice(0, 30) + '...' : text, '');
  R.tEnd = tr.t;
}

interface TxO {
  label: string;
  fields: Field[];
  len: number;
  info: string;
  about: string;
  color?: string;
  lost?: boolean;
  gap?: number;
  at?: number;
  par?: boolean;
  dur?: number;
  proto?: string;
  phaseName?: string;
}

/** Transmite um frame: o cursor de tempo avança até o fim da recepção. */
function tx(c: Ctx, from: string, to: string, o: TxO): Message {
  const at = o.at ?? c.tr.t + (o.gap ?? GAP);
  return c.tr.add(from, to, {
    at,
    dur: o.dur ?? T_FRAME,
    proc: 0,
    par: o.par,
    label: o.label,
    proto: o.proto ?? 'IEEE 802.11',
    color: o.color ?? C0.plain,
    len: o.len,
    fields: o.fields,
    info: o.info,
    about: o.about,
    lost: !!o.lost,
    phaseName: o.phaseName,
  });
}

/** Cabeçalho de um frame de gerência entre o cliente e um AP (Address 3 = BSSID). */
const mh = (c: Ctx, sub: string, subNum: number, from: string, to: string, bssid: string, prot = false): Field[] =>
  hdrFields({ type: 'mgmt', sub, subNum, ra: addr(to, bssid), ta: addr(from, bssid), a3: bssid, seq: c.seq++, protectedFrame: prot }, 'BSSID: o endereço do AP');

/** Endereço MAC de uma coluna; o equipamento de terceiro usa o BSSID que finge ser. */
const addr = (k: string, bssid: string): string => (k === 'sta' ? MAC.sta : k === 'stb' ? COL.stb.addr! : k === 'att' ? bssid : k === 'ap' ? MAC.ap : bssid);

/** Cabeçalho de um frame de dados (EAPOL ou dados do usuário) entre o cliente e o AP. */
function dh(c: Ctx, from: string, bssid: string, prot = false): Field[] {
  const up = from === 'sta';
  const h: Hdr = { type: 'data', sub: 'Data', subNum: 0, ra: up ? bssid : MAC.sta, ta: up ? MAC.sta : bssid, a3: bssid, toDs: up, fromDs: !up, seq: c.seq++, protectedFrame: prot };
  return hdrFields(h, up ? 'DA: aqui o próprio AP, destino do EAPOL' : 'SA: aqui o próprio AP, origem do EAPOL');
}

// ---- passos comuns ----

function beacon(c: Ctx, from: string, akm: Akm | null, mfpc: boolean, mfpr: boolean, o: { par?: boolean; at?: number; label?: string } = {}) {
  const bssid = from === 'att' ? MAC.att : MAC.ap;
  tx(c, from, 'sta', {
    label: o.label ?? 'Beacon',
    at: o.at,
    par: o.par,
    fields: [
      ...hdrFields({ type: 'mgmt', sub: 'Beacon', subNum: 8, ra: BROADCAST, ta: bssid, a3: bssid, seq: c.seq++ }, 'BSSID'),
      { sec: 'Corpo do Beacon (resumido)' },
      ['SSID (IE 0)', SSID, from === 'att' ? 'o mesmo nome da rede legítima: o nome não prova nada' : 'o nome da rede'],
      ['Capability Information', 'ESS=1; Privacy=' + (akm ? 1 : 0), akm ? 'a rede exige proteção' : 'rede aberta'],
      ...(akm ? [rsneField(akm, mfpc, mfpr)] : []),
      ...fcs('bcn' + from),
    ],
    len: akm ? 152 : 130,
    dur: 0.2,
    info: 'SSID ' + SSID + (akm ? ', AKM ' + akm.toUpperCase() : ', rede aberta'),
    about: from === 'att' ? 'Um equipamento de terceiro anuncia o mesmo SSID. Qualquer um pode transmitir um beacon com qualquer nome.' : 'O AP anuncia a rede e a política de segurança no RSNE: as AKMs aceitas, as cifras e os bits MFPC e MFPR.',
    phaseName: 'Descoberta',
  });
}

function openAuth(c: Ctx, ap: string) {
  const bssid = ap === 'att' ? MAC.att : MAC.ap;
  c.tr.phase('Autenticação (sistema aberto)', 'auth');
  c.tr.st(c.tr.t, 'phase', 'autenticação', 'warn');
  tx(c, 'sta', ap, { label: 'Authentication (Open, 1)', fields: [...mh(c, 'Authentication', 11, 'sta', ap, bssid), ...authFields(0, 1, '0'), ...fcs('oa1')], len: LEN.auth, info: 'algoritmo 0, sequência 1', about: 'Com PSK, 802.1X e OWE, a autenticação 802.11 é o sistema aberto: não prova nada. A prova vem depois, no 4-way handshake (PSK) ou no EAP (802.1X).', phaseName: 'Autenticação' });
  tx(c, ap, 'sta', { label: 'Authentication (Open, 2)', fields: [...mh(c, 'Authentication', 11, ap, 'sta', bssid), ...authFields(0, 2, '0 (sucesso)'), ...fcs('oa2')], len: LEN.auth, info: 'status 0', about: 'O AP aceita. O cliente passa ao estado 2.', phaseName: 'Autenticação' });
  staState(c, 2);
}

interface AssocO {
  akm: Akm | null;
  mfpc: boolean;
  mfpr: boolean;
  apMfpr?: boolean;
  pmkid?: string;
  owe?: boolean;
  status?: string;
}

function assoc(c: Ctx, ap: string, o: AssocO): boolean {
  const bssid = ap === 'att' ? MAC.att : MAC.ap;
  c.tr.phase('Associação', 'assoc');
  c.tr.st(c.tr.t, 'phase', 'associação', 'warn');
  const dhSta: Field[] = o.owe ? [['Diffie-Hellman Parameter (IE 255, ext. 32)', 'grupo 19; chave pública ' + short(hex('owe-sta', 32)), 'chave pública efêmera do cliente (802.11-2024, 12.14.2; RFC 8110, seção 4.3)']] : [];
  tx(c, 'sta', ap, {
    label: 'Association Request',
    fields: [...mh(c, 'Association Request', 0, 'sta', ap, bssid), { sec: 'Corpo da Association Request (resumido)' }, ['SSID (IE 0)', SSID, ''], ...(o.akm ? [rsneField(o.akm, o.mfpc, o.mfpr, o.pmkid)] : []), ...dhSta, ...fcs('asq')],
    len: 140 + (o.akm ? RSNE_LEN : 0) + (o.pmkid ? 18 : 0) + (o.owe ? LEN.owePar : 0),
    info: o.akm ? 'RSNE: AKM ' + o.akm.toUpperCase() + ', MFPC=' + (o.mfpc ? 1 : 0) + (o.pmkid ? ', com PMKID' : '') : 'sem RSNE',
    about: o.pmkid ? 'O cliente inclui no RSNE o PMKID da PMKSA guardada da conexão anterior: pede para pular o EAP (12.6.8.3).' : o.owe ? 'No OWE, a troca Diffie-Hellman vai dentro da própria associação: o cliente envia a chave pública efêmera.' : 'O cliente escolhe a AKM e informa no RSNE as capacidades de proteção, inclusive MFPC e MFPR.',
    phaseName: 'Associação',
  });
  if (o.status) {
    tx(c, ap, 'sta', { label: 'Association Response (recusada)', color: C0.bad, fields: [...mh(c, 'Association Response', 1, ap, 'sta', bssid), { sec: 'Corpo da Association Response' }, ['Status Code', o.status, 'recusa: a política do AP e a do cliente não se combinam (Tabela 12-5)'], ...fcs('asr')], len: LEN.assocResp, info: 'status ' + o.status, about: 'O AP exige PMF (MFPR=1) e o cliente não oferece (MFPC=0). Pela Tabela 12-5, a associação não pode acontecer.', phaseName: 'Associação' });
    return false;
  }
  const dhAp: Field[] = o.owe ? [['Diffie-Hellman Parameter (IE 255, ext. 32)', 'grupo 19; chave pública ' + short(hex('owe-ap', 32)), 'chave pública efêmera do AP: cada lado calcula o mesmo segredo e dele a PMK (RFC 8110, seção 4.4)']] : [];
  tx(c, ap, 'sta', {
    label: 'Association Response',
    fields: [...mh(c, 'Association Response', 1, ap, 'sta', bssid), { sec: 'Corpo da Association Response (resumido)' }, ['Status Code', '0 (sucesso)', ''], ['Association ID (AID)', '1', ''], ...dhAp, ...fcs('asr')],
    len: LEN.assocResp + (o.owe ? LEN.owePar : 0),
    info: 'status 0, AID 1',
    about: o.owe ? 'O AP responde com a própria chave pública. Os dois lados já têm a PMK, sem nenhuma senha: o OWE cifra, mas não autentica (RFC 8110, seção 7).' : 'Associado: estado 3. Ainda assim, a porta controlada continua fechada até o 4-way handshake.',
    phaseName: 'Associação',
  });
  staState(c, 3);
  return true;
}

interface FourO {
  akm: Akm;
  ap?: string;
  pmf?: boolean;
  /** O PSK do cliente não confere com o do AP: o MIC da mensagem 2 falha. */
  wrong?: boolean;
  lose3?: boolean;
  /** O AP é um equipamento de terceiro que não conhece a senha: só envia a mensagem 1. */
  rogue?: boolean;
}

const kver = (akm: Akm) => (akm === 'sae' || akm === 'owe' ? 0 : 2);
const ekLen = (kd: number) => EAPOL_KEY_BASE + kd;

function eapolKey(c: Ctx, from: string, to: string, k: EapolKey, o: { lost?: boolean; about: string; info: string; at?: number; gap?: number; bssid?: string }): Message {
  return tx(c, from, to, {
    label: 'EAPOL-Key ' + k.msg + (k.replay > 1 && k.ki.ack && !/Grupo/.test(k.msg) && (k.msg === '1/4' || k.msg === '3/4') && o.info.includes('repet') ? ' (repetida)' : ''),
    fields: [...dh(c, from, o.bssid ?? MAC.ap), ...eapolKeyFields(k), ...fcs('ek' + k.msg + k.replay)],
    len: ekLen(k.keyDataLen),
    color: o.lost ? C0.bad : C0.enc,
    lost: o.lost,
    info: o.info,
    about: o.about,
    at: o.at,
    gap: o.gap,
    phaseName: '4-way handshake',
  });
}

/** O handshake de quatro vias (12.7.6). Devolve true se as chaves foram instaladas. */
function fourWay(c: Ctx, o: FourO): boolean {
  const { tr, ks } = c;
  const ap = o.ap ?? 'ap';
  const bssid = ap === 'att' ? MAC.att : MAC.ap;
  const v = kver(o.akm);
  tr.phase('4-way handshake (12.7.6)', 'fourway');
  tr.st(tr.t, 'phase', '4-way handshake', 'warn');
  let replay = 1;
  const m1 = (r: number, rep: boolean) =>
    eapolKey(c, ap, 'sta', { msg: '1/4', ki: { ver: v, pairwise: true, install: false, ack: true, mic: false, secure: false, enc: false }, replay: r, nonce: short(ks.anonce), micVal: '', rsc: '0', keyData: [['PMKID KDE', o.rogue ? short(hex('pmkid-att', 16)) : ks.pmkid]], keyDataLen: PMKID_KDE_LEN }, {
      bssid,
      info: (rep ? 'repetida: ' : '') + 'ANonce, contador ' + r,
      about: rep ? 'Sem uma mensagem 2 válida, o AP repete a mensagem 1 com o contador incrementado (12.7.6.6). O ANonce é o mesmo.' : 'O AP envia o ANonce. Ainda não há MIC: o AP não tem a PTK, que depende também do SNonce do cliente. O PMKID indica qual PMK será usada.',
    });
  const m2 = (r: number, rep: boolean) =>
    eapolKey(c, 'sta', ap, { msg: '2/4', ki: { ver: v, pairwise: true, install: false, ack: false, mic: true, secure: false, enc: false }, replay: r, nonce: short(ks.snonce), micVal: hex('mic2' + (o.wrong ? 'x' : '') + r, 16), rsc: '0', keyData: [['RSNE', 'o RSNE da Association Request, repetido para conferência']], keyDataLen: RSNE_LEN }, {
      bssid,
      info: 'SNonce e MIC, contador ' + r,
      about: o.wrong ? 'O cliente calcula a PTK com o PSK dele, que não é o do AP. O MIC sai calculado com a KCK errada.' : rep ? 'O mesmo SNonce é reutilizado dentro deste handshake até chegar uma mensagem 3 válida (12.7.6.2, alínea a).' : 'O cliente já calculou a PTK com a PMK, os dois nonces e os dois endereços, e prova isso com o MIC calculado com a KCK. A senha nunca trafega.',
    });

  m1(replay, false);
  tr.ev(tr.t, 'sta', 'Gera o SNonce e deriva a PTK = PRF(PMK, "Pairwise key expansion", endereços e nonces) (12.7.1.3)', '');
  m2(replay, false);

  if (o.rogue) {
    tr.ev(tr.t, ap, 'Recebeu o ANonce que ele mesmo enviou, o SNonce e o MIC do cliente. Não conhece a senha: não consegue montar uma mensagem 3 válida', 'bad');
    (c.R.capt as string[]).push('ANonce', 'SNonce', 'MIC da mensagem 2', 'endereços do AP e do cliente');
    key(c, 'material', 'ANonce, SNonce, endereços e o MIC da mensagem 2 ficaram com o equipamento de terceiro: material para testar senhas fora do ar', 'bad');
    return false;
  }

  if (o.wrong) {
    const waits = [T_RETRY1, LISTEN_MS / 2, LISTEN_MS];
    for (let i = 0; i < PAIRWISE_UPDATE_COUNT; i++) {
      tr.ev(tr.t, ap, 'Deriva a PTK com o PSK do AP e recalcula o MIC: não confere. Descarta a mensagem 2 em silêncio (12.7.6.3)', 'bad');
      tr.wait(waits[i]);
      if (i === PAIRWISE_UPDATE_COUNT - 1) break;
      tr.ev(tr.t, ap, 'Esperou ' + (i === 0 ? '100 ms' : waits[i] + ' ms') + ' sem mensagem 2 válida', 'warn');
      replay++;
      m1(replay, true);
      m2(replay, true);
    }
    tr.ev(tr.t, ap, PAIRWISE_UPDATE_COUNT + ' transmissões da mensagem 1 e a espera final esgotadas (dot11RSNAConfigPairwiseUpdateCount = 3): desautentica o cliente', 'bad');
    tx(c, ap, 'sta', { label: 'Deauthentication', color: C0.bad, fields: [...mh(c, 'Deauthentication', 12, ap, 'sta', bssid), { sec: 'Corpo da Deauthentication' }, ['Reason Code', '15 (4WAY_HANDSHAKE_TIMEOUT)', 'fim do prazo do 4-way handshake (Tabela 9-79)'], ...fcs('dea')], len: LEN.deauth, info: 'motivo 15', about: 'O AP desiste e desautentica. O motivo descreve o sintoma (o prazo acabou), não a causa (a senha errada): o AP não sabe qual senha o cliente usou.', phaseName: '4-way handshake' });
    staState(c, 1);
    return false;
  }

  tr.ev(tr.t, ap, 'Deriva a mesma PTK e confere o MIC: válido. O cliente provou que conhece a PMK', 'ok');
  key(c, 'ptk', 'PTK derivada nos dois lados: KCK ' + ks.kck + ', KEK ' + ks.kek + ', TK ' + ks.tk);
  replay++;
  const kd3: [string, string][] = [['RSNE', 'o RSNE do beacon, para o cliente conferir que não houve rebaixamento'], ['GTK KDE', 'Key ID 1; GTK ' + ks.gtk]];
  if (o.pmf) kd3.push(['IGTK KDE', 'Key ID 4; IGTK ' + hex('igtk' + ks.gtk, 16) + ' (protege os frames de gerência de grupo)']);
  const kdl3 = wrap(RSNE_LEN + GTK_KDE_LEN + (o.pmf ? IGTK_KDE_LEN : 0));
  const m3 = (r: number, lost: boolean, rep: boolean) =>
    eapolKey(c, ap, 'sta', { msg: '3/4', ki: { ver: v, pairwise: true, install: true, ack: true, mic: true, secure: true, enc: true }, replay: r, nonce: short(ks.anonce), micVal: hex('mic3' + r, 16), rsc: '0', keyData: kd3, keyDataLen: kdl3 }, {
      bssid,
      lost,
      info: (rep ? 'repetida: ' : '') + 'Install, GTK cifrada, contador ' + r,
      about: lost ? 'A mensagem 3 se perde no ar. O cliente continua esperando.' : rep ? 'Sem a mensagem 4, o AP repete a mensagem 3 com o contador incrementado. O cliente a aceita porque o contador é maior que o último visto (12.7.6.4).' : 'O AP manda instalar as chaves (Install=1) e entrega a GTK cifrada com a KEK. O mesmo ANonce da mensagem 1 e o MIC provam que o AP também conhece a PMK.',
    });
  if (o.lose3) {
    m3(replay, true, false);
    tr.wait(T_RETRY1);
    tr.ev(tr.t, ap, 'Esperou 100 ms sem a mensagem 4: repete a mensagem 3 (12.7.6.6)', 'warn');
    replay++;
    m3(replay, false, true);
  } else m3(replay, false, false);
  tr.ev(tr.t, 'sta', 'Confere o MIC e o RSNE, decifra a GTK com a KEK. Atualiza o último contador visto para ' + replay, 'ok');
  eapolKey(c, 'sta', ap, { msg: '4/4', ki: { ver: v, pairwise: true, install: false, ack: false, mic: true, secure: true, enc: false }, replay, nonce: '0', micVal: hex('mic4' + replay, 16), rsc: '0', keyData: [], keyDataLen: 0 }, { bssid, info: 'confirmação, contador ' + replay, about: 'O cliente confirma com o mesmo contador da mensagem 3 e instala a TK. Ao receber, o AP instala a TK e abre a porta controlada.' });
  key(c, 'tk', 'TK instalada nos dois lados: os dados unicast passam a ser cifrados com CCMP');
  key(c, 'gtk', 'GTK (Key ID 1) instalada no cliente: frames de grupo e broadcast');
  if (o.pmf) key(c, 'igtk', 'IGTK instalada: os frames de gerência de grupo passam a ser verificáveis');
  port(c, true);
  return true;
}

function dataFrame(c: Ctx, from: string, prot: boolean, o: { label?: string; info?: string; about?: string } = {}) {
  tx(c, from, from === 'sta' ? 'ap' : 'sta', {
    label: o.label ?? (prot ? 'Dados (CCMP)' : 'Dados (em claro)'),
    color: prot ? C0.data : C0.bad,
    fields: [...dh(c, from, MAC.ap, prot), { sec: 'Corpo' }, prot ? ['Cabeçalho CCMP e dados', 'PN ' + (c.seq % 97) + '; 1500 bytes cifrados; MIC de 8 bytes', 'só quem tem a TK lê e altera'] : ['LLC/SNAP e IP', '1500 bytes em claro', 'qualquer receptor no alcance lê o conteúdo'], ...fcs('dt' + c.seq)],
    len: LEN.data + (prot ? LEN.ccmp : 0),
    info: o.info ?? (prot ? 'Protected Frame=1' : 'Protected Frame=0'),
    about: o.about ?? (prot ? 'Os dados vão cifrados e autenticados com a TK. Quem escuta o ar vê o cabeçalho, mas não o conteúdo.' : 'Sem proteção: o conteúdo trafega em claro no ar.'),
    phaseName: 'Dados',
  });
}

function begin(c: Ctx, text: string) {
  c.tr.ev(0, 'sta', text, '');
  staState(c, 1);
}

// ---- 1. WPA2-Personal (PSK) ----

export interface PskParams {
  pev: 'ok' | 'senha' | 'perda3' | 'grupo' | 'dic';
  pass: 'fraca' | 'longa';
}

function pskKeys(pass: string): KeySet {
  return keySet('psk' + pass, 'PSK = PBKDF2(senha, SSID, 4096, 256 bits) (anexo J.4)', hex('psk' + pass, 32));
}

export function buildPsk(P: PskParams): Trace {
  const ks = pskKeys(P.pass === 'longa' ? 'longa' : 'fraca');
  if (P.pev === 'grupo') return buildGrupo(ks);
  const dic = P.pev === 'dic';
  const c = ctx('psk', dic ? ['sta', 'ap', 'att'] : ['sta', 'ap'], ks, dic ? { att: { label: 'Observador passivo', sub: 'só escuta o ar' } } : {}, { pev: P.pev, pass: P.pass });
  const { tr } = c;
  begin(c, 'O perfil da rede ' + SSID + ' guarda a senha. Dela vem o PSK, que no WPA2-Personal é a própria PMK');
  key(c, 'psk', 'PSK derivado da senha no cliente e no AP: ' + short(ks.srcVal) + ' (a PMK é o próprio PSK)');
  beacon(c, 'ap', 'psk', false, false);
  openAuth(c, 'ap');
  assoc(c, 'ap', { akm: 'psk', mfpc: false, mfpr: false });
  if (dic) tr.ev(tr.t, 'att', 'Escuta o canal em modo monitor. Não transmite nada', '');
  const ok = fourWay(c, { akm: 'psk', wrong: P.pev === 'senha', lose3: P.pev === 'perda3' });
  if (!ok) {
    finish(c, 'senha', 'senha errada: desautenticado (motivo 15)', 'bad');
    return tr;
  }
  dataFrame(c, 'sta', true);
  if (!dic) {
    finish(c, P.pev === 'perda3' ? 'perda3' : 'ok', P.pev === 'perda3' ? 'chaves instaladas após repetir a mensagem 3' : 'chaves instaladas; dados protegidos', 'est');
    return tr;
  }
  // risco: teste de senhas fora do ar a partir do handshake capturado (nível defensivo: aviso, efeito e defesa)
  (c.R.capt as string[]).push('ANonce (mensagem 1)', 'SNonce e MIC (mensagem 2)', 'endereços do AP e do cliente', 'SSID (beacon)');
  tr.ev(tr.t, 'att', 'Guardou as mensagens 1 e 2: ANonce, SNonce, MIC, endereços e o SSID. Tudo isso passa em claro e basta para conferir um palpite de senha', 'bad');
  key(c, 'material', 'O observador tem tudo o que precisa para conferir palpites fora do ar: cada palpite gera um PSK, uma KCK e um MIC, comparado com o capturado', 'bad');
  tr.phase('Fora do ar: teste de palpites (fora de escala)', 'offline');
  tr.st(tr.t, 'phase', 'teste fora do ar', 'warn');
  tr.ev(tr.t, 'att', 'Fora do ar e sem contato com a rede, testa palpites de um dicionário. A rede não vê nada e não tem como limitar as tentativas', 'warn');
  tr.wait(60000);
  if (P.pass === 'fraca') {
    tr.ev(tr.t, 'att', 'A senha curta e comum estava no dicionário: o MIC calculado confere. Com o PSK e os nonces capturados, ele obtém a PTK desta sessão', 'bad');
    key(c, 'exposta', 'Senha descoberta: PMK, PTK e TK desta sessão ficam conhecidas; o tráfego capturado pode ser decifrado', 'bad');
    finish(c, 'dic-exposto', 'senha fraca descoberta fora do ar', 'bad');
  } else {
    tr.ev(tr.t, 'att', 'Nenhum palpite confere: uma senha longa e aleatória não está em dicionários e o espaço de busca é grande demais', 'ok');
    key(c, 'protegida', 'A senha longa resistiu: as chaves da sessão continuam desconhecidas', 'ok');
    finish(c, 'dic-protegido', 'senha longa resistiu ao teste fora do ar', 'est');
  }
  return tr;
}

/** Handshake de grupo: um cliente sai e o AP troca a GTK (12.7.1.4 e 12.7.7). */
function buildGrupo(ks: KeySet): Trace {
  const c = ctx('psk', ['sta', 'ap', 'stb'], ks, {}, { pev: 'grupo' });
  const { tr } = c;
  const gtk2 = hex('gtk2' + ks.gtk, 16);
  tr.st(0, 'sta', 'estado 3: associado', 'est');
  port(c, true);
  tr.ev(0, 'sta', 'Já associado, com PTK e GTK (Key ID 1) instaladas', '');
  key(c, 'gtk', 'GTK atual (Key ID 1): ' + ks.gtk + ', conhecida pelo Notebook e pelo Cliente B');
  tr.phase('Um cliente sai da rede', 'saida');
  tr.st(tr.t, 'phase', 'saída de cliente', 'warn');
  tx(c, 'stb', 'ap', { label: 'Disassociation', fields: [...hdrFields({ type: 'mgmt', sub: 'Disassociation', subNum: 10, ra: MAC.ap, ta: COL.stb.addr!, a3: MAC.ap, seq: c.seq++ }, 'BSSID'), { sec: 'Corpo da Disassociation' }, ['Reason Code', '8 (LEAVING_NETWORK_DISASSOC)', 'o cliente está saindo do BSS (Tabela 9-79)'], ...fcs('dis')], len: LEN.deauth, info: 'motivo 8', about: 'O Cliente B sai da rede. Ele ainda conhece a GTK atual e poderia continuar decifrando o tráfego de grupo.', phaseName: 'Saída' });
  tr.ev(tr.t, 'ap', 'O Cliente B conhece a GTK atual. O autenticador pode trocar a GTK quando um cliente se desassocia (12.7.1.4): gera a GTK com Key ID 2', 'warn');
  key(c, 'gtk', 'Nova GTK gerada no AP (Key ID 2): ' + gtk2, 'warn');
  tr.phase('Handshake de grupo (12.7.7)', 'grupo');
  tr.st(tr.t, 'phase', 'handshake de grupo', 'warn');
  const v = 2;
  eapolKey(c, 'ap', 'sta', { msg: 'Grupo 1/2', ki: { ver: v, pairwise: false, install: false, ack: true, mic: true, secure: true, enc: true }, replay: 3, nonce: '0', micVal: hex('g1', 16), rsc: '0 (contador de grupo da nova chave)', keyData: [['GTK KDE', 'Key ID 2; GTK ' + gtk2]], keyDataLen: wrap(GTK_KDE_LEN) }, { info: 'nova GTK cifrada com a KEK', about: 'A nova GTK vai cifrada com a KEK da PTK do Notebook, que o Cliente B não conhece. O MIC usa a KCK (12.7.7.2).' });
  eapolKey(c, 'sta', 'ap', { msg: 'Grupo 2/2', ki: { ver: v, pairwise: false, install: false, ack: false, mic: true, secure: true, enc: false }, replay: 3, nonce: '0', micVal: hex('g2', 16), rsc: '0', keyData: [], keyDataLen: 0 }, { info: 'confirmação', about: 'O Notebook confirma e instala a nova GTK (12.7.7.3).' });
  key(c, 'gtk', 'GTK com Key ID 2 instalada no Notebook. O Cliente B ficou com a chave antiga');
  tr.wait(1);
  tx(c, 'ap', 'sta', { label: 'Dados de grupo (Key ID 2)', color: C0.data, fields: [...hdrFields({ type: 'data', sub: 'Data', subNum: 0, ra: BROADCAST, ta: MAC.ap, a3: MAC.ap, fromDs: true, seq: c.seq++, protectedFrame: true }, 'SA'), { sec: 'Corpo' }, ['Cabeçalho CCMP', 'Key ID 2', 'cifrado com a nova GTK'], ...fcs('grp')], len: 400, info: 'broadcast cifrado com a nova GTK', about: 'O tráfego de grupo passa a usar a nova GTK. O cliente que saiu não consegue mais decifrá-lo.', phaseName: 'Dados' });
  finish(c, 'grupo', 'GTK trocada após a saída de um cliente', 'est');
  return tr;
}

// ---- 2. SAE (WPA3-Personal) ----

export interface SaeParams {
  sev: 'ok' | 'senha' | 'clog' | 'trans';
  tdef: 'none' | 'def';
}

export function buildSae(P: SaeParams): Trace {
  const ks = keySet('sae', 'PMK derivada pela troca SAE (12.4.5.4); a senha não entra diretamente na PMK', hex('saepwe', 32));
  if (P.sev === 'trans') return buildTrans(P, ks);
  const clog = P.sev === 'clog';
  const c = ctx('sae', clog ? ['sta', 'ap', 'att'] : ['sta', 'ap'], ks, clog ? { att: { label: 'Equipamento de terceiro', sub: 'envia Commits com endereços forjados' } } : {}, { sev: P.sev });
  const { tr, R } = c;
  begin(c, 'O perfil guarda a senha de ' + SSID + '. Com SAE, ela serve para provar a posse, não para derivar a PMK diretamente');
  beacon(c, 'ap', 'sae', true, true);
  if (clog) {
    tr.phase('Excesso de Commits (12.4.6)', 'clog');
    for (let i = 1; i <= SAE_CLOG_THRESHOLD; i++) {
      const fake = '00:00:5e:00:53:' + (0x70 + i).toString(16);
      tx(c, 'att', 'ap', {
        label: 'SAE Commit (origem forjada ' + i + ')',
        gap: 0.02,
        color: C0.bad,
        fields: [...hdrFields({ type: 'mgmt', sub: 'Authentication', subNum: 11, ra: MAC.ap, ta: fake, a3: MAC.ap, seq: c.seq++ }, 'BSSID'), ...authFields(3, 1, '0', saeCommitBody('fake' + i)), ...fcs('fk' + i)],
        len: LEN.saeCommit,
        info: 'Address 2 forjado: ' + fake,
        about: 'Cada Commit obriga o AP a um cálculo caro e abre uma instância do protocolo. Os endereços de origem são inventados.',
        phaseName: 'Excesso',
      });
    }
    tr.ev(tr.t, 'ap', 'Contador Open = ' + SAE_CLOG_THRESHOLD + ', igual ao limite dot11RSNASAEAntiCloggingThreshold (valor ilustrativo): passa a exigir token de quem envia Commit', 'warn');
  }
  tr.phase('SAE: troca de compromisso (Commit)', 'commit');
  tr.st(tr.t, 'phase', 'SAE Commit', 'warn');
  const commit = (from: string, to: string, token?: string, label?: string) =>
    tx(c, from, to, { label: label ?? 'SAE Commit', fields: [...mh(c, 'Authentication', 11, from, to, MAC.ap), ...authFields(3, 1, '0 (SUCCESS)', saeCommitBody(from, token)), ...fcs('cm' + from + (token ? 't' : ''))], len: LEN.saeCommit + (token ? LEN.saeToken : 0), info: 'algoritmo 3, sequência 1, grupo 19' + (token ? ', com token' : ''), about: from === 'sta' ? 'O cliente se compromete com um único palpite da senha: o escalar e o elemento são calculados a partir dela, mas não a revelam (12.4.5.3).' : 'O AP também se compromete. No SAE os dois lados são iguais: nenhum é só suplicante ou só autenticador (12.4.1).', phaseName: 'SAE' });
  commit('sta', 'ap');
  if (clog) {
    const token = hex('token' + MAC.sta, 32);
    tx(c, 'ap', 'sta', { label: 'SAE Commit (pede token)', color: C0.tcp, fields: [...mh(c, 'Authentication', 11, 'ap', 'sta', MAC.ap), ...authFields(3, 1, '76 (ANTI_CLOGGING_TOKEN_REQUIRED)', [['Finite Cyclic Group', '19', ''], ['Anti-Clogging Token', short(token), 'ligado ao endereço de origem, sem guardar estado (12.4.6)']]), ...fcs('tkr')], len: LEN.saeTokenReq, info: 'status 76 e o token', about: 'O AP rejeita o Commit sem fazer o cálculo caro e devolve um token ligado ao endereço do cliente. Só quem recebe frames naquele endereço consegue repetir o Commit com o token.', phaseName: 'SAE' });
    tr.ev(tr.t, 'att', 'Os tokens das origens forjadas iriam para endereços que ninguém escuta: os Commits falsos não avançam', 'ok');
    commit('sta', 'ap', short(token), 'SAE Commit (com token)');
    tr.ev(tr.t, 'ap', 'Token válido para este endereço: agora sim faz o cálculo do Commit', 'ok');
  }
  commit('ap', 'sta');
  tr.ev(tr.t, 'sta', 'Com os dois Commits, calcula o segredo compartilhado e dele a KCK do SAE e a PMK (12.4.5.4)', '');
  tr.phase('SAE: confirmação (Confirm)', 'confirm');
  tr.st(tr.t, 'phase', 'SAE Confirm', 'warn');
  const wrong = P.sev === 'senha';
  const confirm = (from: string, to: string, sc: number, ok: boolean, rep = false) =>
    tx(c, from, to, { label: 'SAE Confirm' + (rep ? ' (repetido)' : ''), fields: [...mh(c, 'Authentication', 11, from, to, MAC.ap), ...authFields(3, 2, '0 (SUCCESS)', saeConfirmBody(from, sc, ok)), ...fcs('cf' + from + sc)], len: LEN.saeConfirm, info: 'Send-Confirm ' + sc, about: rep ? 'Sem resposta, o cliente repete o Confirm quando o temporizador t0 expira (dot11RSNASAERetransPeriod = 2000 ms) (12.4.8.6.5).' : from === 'sta' ? 'O cliente prova que chegou à mesma chave. Com a senha errada, a chave dele é outra e o Confirm não confere.' : 'O AP prova que também chegou à mesma chave.', phaseName: 'SAE' });
  confirm('sta', 'ap', 1, !wrong);
  if (wrong) {
    tr.ev(tr.t, 'ap', 'O Confirm não confere (12.4.5.6): marca BadAuth, encerra a instância e não responde', 'bad');
    for (let i = 1; i <= SAE_SYNC; i++) {
      tr.wait(SAE_RETRANS);
      confirm('sta', 'ap', 1 + i, false, true);
      tr.ev(tr.t, 'ap', 'Não há mais instância para este cliente: descarta em silêncio', 'warn');
    }
    tr.wait(SAE_RETRANS);
    tr.ev(tr.t, 'sta', 'Repetições esgotadas (Sync maior que dot11RSNASAESync, valor ilustrativo ' + SAE_SYNC + '): desiste. Nada foi associado', 'bad');
    key(c, 'material', 'Quem observou a troca não pode testar senhas fora do ar: cada palpite exige uma nova troca com o AP (12.4.1)', 'ok');
    R.guess = 1;
    finish(c, 'sae-senha', 'senha errada: SAE falhou antes da associação', 'bad');
    return tr;
  }
  confirm('ap', 'sta', 1, true);
  tr.ev(tr.t, 'sta', 'Confirm do AP conferido: autenticação aceita. PMK e PMKID estabelecidos', 'ok');
  key(c, 'pmk', 'PMK do SAE: ' + short(ks.pmk) + '; PMKID ' + ks.pmkid + '. Nova a cada troca: conhecer a senha depois não revela PMKs antigas (12.4.1)');
  staState(c, 2);
  if (clog) {
    finish(c, 'clog', 'cliente legítimo autenticado; Commits forjados sem efeito', 'est');
    return tr;
  }
  assoc(c, 'ap', { akm: 'sae', mfpc: true, mfpr: true });
  fourWay(c, { akm: 'sae', pmf: true });
  dataFrame(c, 'sta', true);
  finish(c, 'sae-ok', 'SAE, 4-way e PMF: dados protegidos', 'est');
  return tr;
}

/** Rede mista PSK e SAE: o rebaixamento por um AP falso que só anuncia PSK, e a defesa no perfil do cliente. */
function buildTrans(P: SaeParams, ks: KeySet): Trace {
  const def = P.tdef === 'def';
  const c = ctx('sae', ['sta', 'ap', 'att'], ks, { ap: { sub: 'anuncia PSK e SAE (modo misto)' }, att: { label: 'AP falso', sub: 'mesmo SSID, só PSK' } }, { sev: 'trans', tdef: P.tdef });
  const { tr } = c;
  begin(c, def ? 'Perfil de ' + SSID + ' restrito a SAE (AKM 8): não aceita PSK nesta rede' : 'Perfil de ' + SSID + ' aceita PSK ou SAE, conforme o que o AP anunciar');
  beacon(c, 'ap', 'psk+sae', true, false);
  beacon(c, 'att', 'psk', false, false, { label: 'Beacon (AP falso)' });
  if (def) {
    tr.ev(tr.t, 'sta', 'O AP falso anuncia só PSK. O perfil exige SAE: ignora esse AP', 'ok');
    tr.phase('SAE com o AP legítimo', 'commit');
    const commit = (from: string, to: string) => tx(c, from, to, { label: 'SAE Commit', fields: [...mh(c, 'Authentication', 11, from, to, MAC.ap), ...authFields(3, 1, '0 (SUCCESS)', saeCommitBody(from)), ...fcs('tc' + from)], len: LEN.saeCommit, info: 'algoritmo 3', about: 'O cliente usa SAE com o AP legítimo, que oferece as duas AKMs.', phaseName: 'SAE' });
    const confirm = (from: string, to: string) => tx(c, from, to, { label: 'SAE Confirm', fields: [...mh(c, 'Authentication', 11, from, to, MAC.ap), ...authFields(3, 2, '0 (SUCCESS)', saeConfirmBody(from, 1, true)), ...fcs('tf' + from)], len: LEN.saeConfirm, info: 'Send-Confirm 1', about: 'Confirmação da chave.', phaseName: 'SAE' });
    commit('sta', 'ap');
    commit('ap', 'sta');
    confirm('sta', 'ap');
    confirm('ap', 'sta');
    key(c, 'pmk', 'PMK do SAE estabelecida com o AP legítimo');
    staState(c, 2);
    assoc(c, 'ap', { akm: 'sae', mfpc: true, mfpr: false });
    fourWay(c, { akm: 'sae', pmf: true });
    dataFrame(c, 'sta', true);
    finish(c, 'trans-def', 'perfil só SAE: o AP falso foi ignorado', 'est');
    return tr;
  }
  tr.ev(tr.t, 'sta', 'Os dois anunciam ' + SSID + '. O AP falso tem sinal mais forte e só oferece PSK, que o perfil aceita: escolhe o AP falso', 'warn');
  openAuth(c, 'att');
  assoc(c, 'att', { akm: 'psk', mfpc: false, mfpr: false });
  key(c, 'psk', 'O cliente deriva o PSK da senha (anexo J.4), como no WPA2-Personal', 'warn');
  fourWay(c, { akm: 'psk', ap: 'att', rogue: true });
  tr.wait(T_RETRY1 * 10);
  tr.ev(tr.t, 'sta', 'A mensagem 3 nunca chega: abandona a conexão. Para o usuário, foi só uma falha de conexão', 'warn');
  finish(c, 'trans-exposto', 'rebaixado a PSK: handshake capturado', 'bad');
  return tr;
}

// ---- 3. Modo empresarial (802.1X/EAP) ----

export interface EntParams {
  eev: 'tls' | 'peap' | 'evil' | 'cache';
  edef: 'none' | 'def';
}

function radius(c: Ctx, from: string, to: string, code: string, label: string, attrs: [string, string][], about: string, color: string = C0.tcp): Message {
  const toSrv = to === 'srv';
  return c.tr.add(from, to, {
    at: c.tr.t + 0.02,
    dur: T_WIRE,
    proc: toSrv ? T_SRV : 0.02,
    label,
    proto: 'RADIUS',
    color,
    len: 80 + attrs.reduce((s, a) => s + 2 + a[1].length, 0),
    fields: [{ sec: 'IPv4 e UDP' }, ['Origem', toSrv ? IP.ap : IP.srv, ''], ['Destino', toSrv ? IP.srv + ':1812' : IP.ap, 'autenticação RADIUS (RFC 2865, seção 3)'], { sec: 'RADIUS' }, ['Code', code, ''], ...attrs.map((a) => [a[0], a[1], ''] as Field)],
    info: code,
    about,
    phaseName: 'EAP',
  });
}

export function buildEnt(P: EntParams): Trace {
  if (P.eev === 'evil') return buildEvil(P);
  const method: MethodKey = P.eev === 'peap' ? 'peap' : 'tls';
  const M = METHODS[method];
  const ks = keySet('ent' + method, 'MSK de 64 bytes exportada pelo método EAP (RFC 5216, seção 2.3, no EAP-TLS)', hex('msk' + method, 64));
  const cache = P.eev === 'cache';
  const c = ctx('ent', ['sta', 'ap', 'srv'], ks, {}, { eev: P.eev, method });
  const { tr } = c;
  let eid = 1;
  if (cache) {
    begin(c, 'Conectou a esta rede há pouco, com EAP-TLS completo. Guardou a PMKSA (PMK e PMKID) e saiu da área');
    key(c, 'pmk', 'PMKSA em cache nos dois lados, da conexão anterior: PMKID ' + ks.pmkid);
    beacon(c, 'ap', 'eap', true, false);
    openAuth(c, 'ap');
    assoc(c, 'ap', { akm: 'eap', mfpc: true, mfpr: false, pmkid: ks.pmkid });
    tr.ev(tr.t, 'ap', 'O autenticador tem a PMKSA com este PMKID e a mesma AKM: pula o EAP e começa direto o 4-way handshake (12.6.8.3)', 'ok');
    fourWay(c, { akm: 'eap', pmf: true });
    dataFrame(c, 'sta', true);
    c.R.radius = 0;
    finish(c, 'cache', 'PMKSA em cache: reconexão sem EAP', 'est');
    return tr;
  }
  begin(c, 'Perfil corporativo: ' + M.name + ', com a CA da organização e o nome do servidor RADIUS configurados');
  beacon(c, 'ap', 'eap', true, false);
  openAuth(c, 'ap');
  assoc(c, 'ap', { akm: 'eap', mfpc: true, mfpr: false });
  tr.phase('EAP sobre EAPOL e RADIUS', 'eap');
  tr.st(tr.t, 'phase', 'EAP', 'warn');
  const eapTx = (from: string, code: string, type: string, data: string, label: string, about: string, enc = false) =>
    tx(c, from, from === 'sta' ? 'ap' : 'sta', { label, color: enc ? C0.enc : C0.plain, fields: [...dh(c, from, MAC.ap), ...eapFields(code, eid, type, data), ...fcs('eap' + eid + from)], len: 24 + 8 + 4 + 5 + 4 + Math.max(0, data.length >> 1), info: 'EAP ' + code.replace(/^\d+ /, ''), about, phaseName: 'EAP' });
  eapTx('ap', '1 (Request)', '1 (Identity)', '', 'EAP-Request/Identity', 'Associado, o AP (autenticador 802.1X) pede a identidade. A porta controlada segue fechada: só o EAPOL passa.');
  eapTx('sta', '2 (Response)', '1 (Identity)', M.identity, 'EAP-Response/Identity', method === 'peap' ? 'No PEAP, a identidade externa pode ser anônima: a identidade real só vai dentro do túnel.' : 'A identidade do cliente.');
  radius(c, 'ap', 'srv', '1 (Access-Request)', 'Access-Request', [['User-Name', M.identity], ['Called-Station-Id', MAC.ap.toUpperCase().replace(/:/g, '-') + ':' + SSID], ['EAP-Message', 'Response/Identity'], ['Message-Authenticator', short(hex('ma1', 16))]], 'O AP repassa o EAP ao servidor dentro do RADIUS. Ele não interpreta o método EAP.');
  M.rounds.forEach((r, i) => {
    eid++;
    radius(c, 'srv', 'ap', '11 (Access-Challenge)', 'Access-Challenge', [['EAP-Message', r.req], ['State', short(hex('st' + i, 8))]], r.reqAbout, r.enc ? C0.enc : C0.tcp);
    eapTx('ap', '1 (Request)', M.type + ' (' + M.typeName + ')', r.reqData, 'EAP-Request/' + r.req, r.reqAbout, r.enc);
    eapTx('sta', '2 (Response)', M.type + ' (' + M.typeName + ')', r.resData, 'EAP-Response/' + r.res, r.resAbout, r.enc);
    radius(c, 'ap', 'srv', '1 (Access-Request)', 'Access-Request', [['EAP-Message', r.res], ['State', short(hex('st' + i, 8))]], 'O AP repassa a resposta com o State da rodada.', r.enc ? C0.enc : C0.tcp);
  });
  tr.ev(tr.t, 'srv', 'Método concluído: exporta a MSK (64 bytes) e aceita o cliente', 'ok');
  radius(c, 'srv', 'ap', '2 (Access-Accept)', 'Access-Accept', [['EAP-Message', 'Success'], ['MS-MPPE-Recv-Key', 'primeiros 32 bytes da MSK (cifrados)'], ['MS-MPPE-Send-Key', 'últimos 32 bytes da MSK (cifrados)']], 'O servidor aceita e entrega ao AP a MSK nos atributos MS-MPPE-Recv-Key e MS-MPPE-Send-Key (802.11-2024, 12.7.1.3, nota 1; RFC 2548).', GREEN);
  eapTx('ap', '3 (Success)', '', '', 'EAP-Success', 'O cliente também derivou a MSK do método. AP e cliente têm agora a mesma PMK.');
  key(c, 'msk', 'MSK de 64 bytes no servidor e no cliente; o servidor a entregou ao AP: ' + short(ks.srcVal));
  key(c, 'pmk', 'PMK = os primeiros 256 bits da MSK (12.7.1.3): ' + short(ks.pmk) + '. Única por usuário e por sessão');
  c.R.radius = 1;
  fourWay(c, { akm: 'eap', pmf: true });
  dataFrame(c, 'sta', true);
  finish(c, 'ent-' + method, M.name + ': PMK da MSK, dados protegidos', 'est');
  return tr;
}

/** Evil twin corporativo: PEAP sem validar o certificado do servidor (nível defensivo: aviso, efeito e defesa). */
function buildEvil(P: EntParams): Trace {
  const def = P.edef === 'def';
  const M = METHODS.peap;
  const ks = keySet('evil', 'MSK do túnel com o equipamento falso', hex('mskevil', 64));
  const c = ctx('ent', ['sta', 'att'], ks, { att: { label: 'AP e servidor falsos', sub: 'mesmo SSID corporativo' } }, { eev: 'evil', edef: P.edef });
  const { tr } = c;
  begin(c, def ? 'Perfil PEAP com a CA da organização e o nome do servidor RADIUS configurados, sem aceitar certificados novos' : 'Perfil PEAP sem validação do certificado do servidor');
  beacon(c, 'att', 'eap', true, false, { label: 'Beacon (AP falso)' });
  openAuth(c, 'att');
  assoc(c, 'att', { akm: 'eap', mfpc: true, mfpr: false });
  tr.phase('EAP com o equipamento falso', 'eap');
  let eid = 1;
  const eapTx = (from: string, code: string, type: string, data: string, label: string, about: string, enc = false, bad = false) =>
    tx(c, from, from === 'sta' ? 'att' : 'sta', { label, color: bad ? C0.bad : enc ? C0.enc : C0.plain, fields: [...dh(c, from, MAC.att), ...eapFields(code, eid, type, data), ...fcs('ev' + eid + from)], len: 24 + 8 + 4 + 5 + 4 + Math.max(0, data.length >> 1), info: 'EAP ' + code.replace(/^\d+ /, ''), about, phaseName: 'EAP' });
  eapTx('att', '1 (Request)', '1 (Identity)', '', 'EAP-Request/Identity', 'O equipamento falso se comporta como um autenticador comum.');
  eapTx('sta', '2 (Response)', '1 (Identity)', M.identity, 'EAP-Response/Identity', 'A identidade externa é anônima.');
  const [r0, r1, r2] = M.rounds;
  eid++;
  eapTx('att', '1 (Request)', '25 (PEAP)', r0.reqData, 'EAP-Request/' + r0.req, r0.reqAbout);
  eapTx('sta', '2 (Response)', '25 (PEAP)', r0.resData, 'EAP-Response/' + r0.res, r0.resAbout);
  eid++;
  eapTx('att', '1 (Request)', '25 (PEAP)', 'TLS: ServerHello, Certificate (emitido por uma CA que não é a da organização), ServerHelloDone', 'EAP-Request/PEAP (ServerHello, Certificate)', 'O certificado é do equipamento falso: a cadeia não termina na CA da organização e o nome não é o do servidor RADIUS configurado.');
  if (def) {
    tr.ev(tr.t, 'sta', 'Valida a cadeia até a CA configurada e o nome do servidor: nada confere. Interrompe o túnel antes de enviar qualquer credencial (RFC 5216, seção 5.3)', 'ok');
    tx(c, 'sta', 'att', { label: 'Deauthentication', fields: [...mh(c, 'Deauthentication', 12, 'sta', 'att', MAC.att), { sec: 'Corpo da Deauthentication' }, ['Reason Code', '23 (802_1_X_AUTH_FAILED)', 'a autenticação 802.1X falhou (Tabela 9-79)'], ...fcs('evd')], len: LEN.deauth, info: 'motivo 23', about: 'O cliente abandona o AP falso. Nenhum usuário nem prova de senha saiu do Notebook.', phaseName: 'EAP' });
    staState(c, 1);
    finish(c, 'evil-def', 'certificado recusado: nada foi enviado', 'est');
    return tr;
  }
  tr.ev(tr.t, 'sta', 'Não confere o certificado: aceita qualquer servidor e conclui o túnel', 'bad');
  eapTx('sta', '2 (Response)', '25 (PEAP)', r1.resData, 'EAP-Response/' + r1.res, r1.resAbout);
  eid++;
  eapTx('att', '1 (Request)', '25 (PEAP)', r2.reqData, 'EAP-Request/' + r2.req, 'Dentro do túnel, o equipamento falso pede a autenticação interna.', true);
  eapTx('sta', '2 (Response)', '25 (PEAP)', r2.resData, 'EAP-Response/' + r2.res, 'A identidade real e a prova da senha vão dentro do túnel, mas o túnel termina no equipamento falso.', true, true);
  (c.R.capt as string[]).push('identidade real do usuário', 'desafio e resposta MSCHAPv2');
  tr.ev(tr.t, 'att', 'Recebeu a identidade real e a resposta MSCHAPv2. Com elas, pode tentar descobrir a senha fora do ar', 'bad');
  key(c, 'exposta', 'Credencial do usuário exposta ao equipamento falso: o túnel protegeu o caminho, não o destino', 'bad');
  finish(c, 'evil-exposto', 'credencial entregue ao AP falso', 'bad');
  return tr;
}

// ---- 4. PMF e OWE ----

export interface PmfParams {
  fev: 'deauth' | 'mfpr' | 'owe';
  pmf: boolean;
  owe: 'aberta' | 'owe';
}

export function buildPmf(P: PmfParams): Trace {
  if (P.fev === 'owe') return buildOwe(P);
  const ks = keySet('pmf', 'PMK da autenticação (SAE ou PSK)', hex('pmfsrc', 32));
  if (P.fev === 'mfpr') {
    const c = ctx('pmf', ['sta', 'ap'], ks, { ap: { sub: 'exige PMF (MFPR=1)' }, sta: { sub: 'cliente sem PMF (MFPC=0)' } }, { fev: 'mfpr' });
    begin(c, 'Cliente antigo, sem suporte a PMF: anuncia MFPC=0');
    beacon(c, 'ap', 'psk', true, true);
    openAuth(c, 'ap');
    assoc(c, 'ap', { akm: 'psk', mfpc: false, mfpr: false, status: '31 (ROBUST_MANAGEMENT_POLICY_VIOLATION)' });
    c.tr.ev(c.tr.t, 'sta', 'Recusado: continua no estado 2 e não entra na rede', 'bad');
    finish(c, 'mfpr', 'AP exige PMF: cliente sem PMF recusado', 'bad');
    return c.tr;
  }
  const pmf = !!P.pmf;
  const c = ctx('pmf', ['sta', 'ap', 'att'], ks, {}, { fev: 'deauth', pmf });
  const { tr } = c;
  tr.st(0, 'sta', 'estado 3: associado', 'est');
  port(c, true);
  tr.ev(0, 'sta', 'Já associado, com PTK instalada. PMF ' + (pmf ? 'negociada (MFPC=1 nos dois lados)' : 'não negociada'), '');
  key(c, 'tk', 'TK instalada: dados unicast protegidos');
  if (pmf) key(c, 'igtk', 'IGTK instalada; os frames de gerência unicast também passam a ser protegidos com a TK (12.6.17)');
  tr.phase('Tráfego normal', 'dados');
  dataFrame(c, 'sta', true);
  tr.phase('Desautenticação forjada', 'forja');
  tr.st(tr.t, 'phase', 'frame forjado', 'warn');
  tx(c, 'att', 'sta', {
    label: 'Deauthentication (forjada)',
    color: C0.bad,
    fields: [...hdrFields({ type: 'mgmt', sub: 'Deauthentication', subNum: 12, ra: MAC.sta, ta: MAC.ap, a3: MAC.ap, seq: c.seq++ }, 'BSSID: copiado do AP legítimo'), { sec: 'Corpo da Deauthentication' }, ['Reason Code', '7 (INVALID_CLASS3_FRAME)', 'frame de classe 3 recebido de cliente não associado (Tabela 9-79)'], ...fcs('forj')],
    len: LEN.deauth,
    info: 'Address 2 = o MAC do AP; Protected Frame=0',
    about: 'Um terceiro transmite uma Deauthentication com o endereço do AP no Address 2. Sem proteção, nada no frame prova quem o enviou: o FCS só detecta erros de transmissão.',
    phaseName: 'Forja',
  });
  if (!pmf) {
    tr.ev(tr.t, 'sta', 'Aceita o frame como se viesse do AP: apaga as chaves e volta ao estado 1', 'bad');
    staState(c, 1);
    port(c, false);
    key(c, 'tk', 'PTK e GTK descartadas: a sessão caiu', 'bad');
    tr.phase('Reconexão', 'reconexao');
    const t0 = tr.t;
    openAuth(c, 'ap');
    assoc(c, 'ap', { akm: 'psk', mfpc: false, mfpr: false });
    fourWay(c, { akm: 'psk' });
    c.R.outage = tr.t - t0;
    dataFrame(c, 'sta', true);
    finish(c, 'deauth-caiu', 'sem PMF: o cliente caiu e reconectou', 'bad');
    return tr;
  }
  tr.ev(tr.t, 'sta', 'PMF negociada: descarta a Deauthentication unicast sem proteção (12.6.17). Como o motivo é 7, verifica a associação com o SA Query (11.13)', 'ok');
  tr.phase('SA Query (11.13)', 'saq');
  tr.st(tr.t, 'phase', 'SA Query', 'warn');
  const tid = hex('tid', 2);
  const saq = (from: string, to: string, action: string, about: string) =>
    tx(c, from, to, { label: 'SA Query ' + action, color: C0.enc, fields: [...mh(c, 'Action', 13, from, to, MAC.ap, true), { sec: 'Corpo da Action (protegido)' }, ['Category', '8 (SA Query)', 'categoria robusta: só circula protegida quando a PMF está ativa'], ['Action', action === 'Request' ? '0 (Request)' : '1 (Response)', ''], ['Transaction Identifier', tid, 'a resposta repete o identificador do pedido'], ...fcs('saq' + action)], len: LEN.saQuery + LEN.ccmp, info: 'protegido, transação ' + tid, about, phaseName: 'SA Query' });
  saq('sta', 'ap', 'Request', 'O cliente pergunta ao AP, com um frame protegido, se a associação ainda vale. Repete a cada ' + Math.round(SAQ_RETRY) + ' ms até a resposta ou até 1024 ms (dot11AssociationSAQueryRetryTimeout e MaximumTimeout).');
  saq('ap', 'sta', 'Response', 'O AP legítimo tem a PTK e responde com o mesmo identificador. Um terceiro não consegue forjar esta resposta.');
  tr.ev(tr.t, 'sta', 'Resposta válida: a associação continua (11.13)', 'ok');
  dataFrame(c, 'sta', true);
  finish(c, 'deauth-pmf', 'com PMF: frame forjado descartado', 'est');
  return tr;
}

function buildOwe(P: PmfParams): Trace {
  const owe = P.owe === 'owe';
  const ks = keySet('owe', 'segredo Diffie-Hellman efêmero da associação (RFC 8110, seção 4.4)', hex('owedh', 32));
  const c = ctx('pmf', ['sta', 'ap', 'att'], ks, { ap: { sub: owe ? 'rede aberta com OWE' : 'rede aberta' }, att: { label: 'Observador passivo', sub: 'só escuta o ar' } }, { fev: 'owe', owe: P.owe });
  const { tr } = c;
  begin(c, 'Rede de uso público, sem senha' + (owe ? ', com OWE (Enhanced Open)' : ''));
  beacon(c, 'ap', owe ? 'owe' : null, owe, false);
  openAuth(c, 'ap');
  assoc(c, 'ap', owe ? { akm: 'owe', mfpc: true, mfpr: false, owe: true } : { akm: null, mfpc: false, mfpr: false });
  if (!owe) {
    port(c, true);
    tr.ev(tr.t, 'att', 'Escuta o canal', '');
    dataFrame(c, 'sta', false, { about: 'Rede aberta: nenhum frame é cifrado. O observador lê o conteúdo de todos os clientes.' });
    tr.ev(tr.t, 'att', 'Lê o conteúdo do frame: endereços IP, nomes consultados e o que não estiver cifrado em camadas superiores', 'bad');
    (c.R.capt as string[]).push('conteúdo dos frames de dados');
    finish(c, 'aberta', 'rede aberta: tráfego legível no ar', 'bad');
    return tr;
  }
  key(c, 'pmk', 'PMK do OWE nos dois lados, derivada do segredo Diffie-Hellman: ' + short(ks.pmk) + ' (RFC 8110, seção 4.4)');
  fourWay(c, { akm: 'owe', pmf: true });
  tr.ev(tr.t, 'att', 'Viu as chaves públicas, mas sem a chave privada de um dos lados não calcula o segredo', 'ok');
  dataFrame(c, 'sta', true);
  tr.ev(tr.t, 'att', 'Só vê dados cifrados. Atenção: o OWE não autentica o AP; um AP falso também faria OWE (RFC 8110, seção 7)', 'warn');
  finish(c, 'owe', 'OWE: tráfego cifrado sem senha', 'est');
  return tr;
}
