// Abas próprias do simulador de segurança Wi-Fi: a hierarquia de chaves do cenário e a comparação dos modos de segurança.
import { esc } from '../../../sim-core';
import type { TabDef } from '../../../sim-core/ui';
import type { KeyLog } from '../engine';
import { fmtTime, short, type KeySet } from '../model';

const CLS: Record<string, string> = { ok: 'chk-ok', bad: 'chk-bad', warn: '' };

const chaves: TabDef = {
  id: 'chaves',
  label: 'Chaves',
  render: (tr, ctx) => {
    const R = tr.raw;
    const ks = R.keys as KeySet;
    const now = ctx.timeAt(ctx.c);
    const log = ((R.keylog || []) as KeyLog[]).filter((k) => k.t <= now + 1e-9);
    let h = '<h3>Hierarquia de chaves (IEEE 802.11-2024, 12.7.1.3)</h3>';
    h += '<table class="sc-msgs"><thead><tr><th>Chave</th><th>De onde vem</th><th>Para que serve</th><th>Valor neste cenário (ilustrativo)</th></tr></thead><tbody>';
    const rows: [string, string, string, string][] = [
      ['Origem da PMK', esc(ks.src), 'a autenticação: PSK, SAE, EAP ou OWE', short(ks.srcVal)],
      ['PMK (256 bits)', R.sub === 'ent' ? 'os primeiros 256 bits da MSK' : R.sub === 'psk' ? 'o próprio PSK' : 'a troca de autenticação', 'segredo de longo prazo da associação; nunca trafega', short(ks.pmk)],
      ['PMKID (128 bits)', 'calculado a partir da PMK e dos endereços', 'identifica a PMKSA (mensagem 1 e cache)', ks.pmkid],
      ['PTK', 'PRF(PMK, "Pairwise key expansion", endereços, ANonce, SNonce)', 'chaves da sessão, divididas em três partes', 'KCK + KEK + TK'],
      ['KCK (128 bits)', 'bits 0 a 127 da PTK', 'calcula e confere o MIC dos EAPOL-Key', ks.kck],
      ['KEK (128 bits)', 'bits 128 a 255 da PTK', 'cifra o Key Data (a GTK) no EAPOL-Key', ks.kek],
      ['TK (128 bits)', 'bits 256 a 383 da PTK', 'cifra os dados unicast com CCMP-128', ks.tk],
      ['GTK (128 bits)', 'gerada pelo AP (12.7.1.4)', 'cifra o tráfego de grupo; entregue cifrada com a KEK', ks.gtk],
    ];
    rows.forEach((r) => (h += '<tr><td>' + r[0] + '</td><td class="meaning">' + r[1] + '</td><td class="meaning">' + r[2] + '</td><td class="meaning"><code>' + esc(r[3]) + '</code></td></tr>'));
    h += '</tbody></table>';
    h += '<p>Nonces deste cenário: ANonce <code>' + esc(short(ks.anonce)) + '</code> e SNonce <code>' + esc(short(ks.snonce)) + '</code>. Como os nonces mudam a cada handshake, a PTK muda a cada conexão, mesmo com a mesma PMK.</p>';
    h += '<h3>O que aconteceu com as chaves até agora</h3>';
    if (!log.length) h += '<p>Nada ainda. Avance a simulação.</p>';
    else {
      h += '<table class="sc-msgs"><thead><tr><th>Instante</th><th>Chave</th><th>Evento</th></tr></thead><tbody>';
      log.forEach((k) => (h += '<tr><td>' + esc(fmtTime(k.t)) + '</td><td class="meaning">' + esc(k.k.toUpperCase()) + '</td><td class="meaning"><span class="' + (CLS[k.cls] ?? '') + '">' + esc(k.text) + '</span></td></tr>'));
      h += '</tbody></table>';
    }
    const capt = (R.capt || []) as string[];
    if (capt.length && log.some((k) => k.cls === 'bad')) h += '<p><b>Material obtido por terceiros:</b> ' + esc(capt.join(', ')) + '.</p>';
    h += '<p>Os valores são determinísticos e ilustrativos: o simulador não faz criptografia real. Os tamanhos são os da cifra CCMP-128 com AKMs de PMK de 256 bits.</p>';
    return h;
  },
};

const MODOS: [string, string, string, string, string, string, string][] = [
  ['psk', 'WPA2-Personal (PSK)', 'senha compartilhada (AKM 2)', 'o PSK, derivado da senha e do SSID (anexo J.4)', 'sim: as mensagens 1 e 2 bastam', 'opcional no 802.11 (MFPC/MFPR)', 'não: com a senha e uma captura, a sessão é decifrável'],
  ['sae', 'WPA3-Personal (SAE)', 'senha, com prova de conhecimento zero (AKM 8)', 'a troca SAE, nova a cada conexão (12.4.5.4)', 'não: cada palpite exige uma troca com o AP (12.4.1)', 'neste simulador, exigida (MFPR=1)', 'sim: a senha não revela PMKs antigas (12.4.1)'],
  ['ent', 'Empresarial (802.1X/EAP)', 'credencial de cada usuário num servidor RADIUS (AKM 1)', 'os primeiros 256 bits da MSK do método EAP (12.7.1.3)', 'depende do método e da validação do servidor', 'opcional no 802.11 (MFPC/MFPR)', 'depende do método EAP'],
  ['owe', 'Enhanced Open (OWE)', 'nenhuma: não autentica (RFC 8110, seção 7)', 'troca Diffie-Hellman na associação (RFC 8110, seção 4.4)', 'não se aplica: não há senha', 'neste simulador, negociada', 'sim: chaves efêmeras'],
];

const comparacao: TabDef = {
  id: 'comparacao',
  label: 'Comparação',
  render: (tr) => {
    const R = tr.raw;
    const cur = R.sub === 'psk' ? 'psk' : R.sub === 'sae' ? 'sae' : R.sub === 'ent' ? 'ent' : R.fev === 'owe' && R.owe === 'owe' ? 'owe' : '';
    let h = '<h3>Modos de segurança do Wi-Fi</h3>';
    h += '<table class="sc-msgs"><thead><tr><th>Modo</th><th>Quem prova o quê</th><th>De onde vem a PMK</th><th>Teste de senhas fora do ar a partir de uma captura</th><th>PMF</th><th>Sigilo de sessões passadas</th></tr></thead><tbody>';
    MODOS.forEach((m) => (h += '<tr' + (m[0] === cur ? ' class="cur"' : '') + '><td>' + esc(m[1]) + (m[0] === cur ? ' (neste cenário)' : '') + '</td><td class="meaning">' + esc(m[2]) + '</td><td class="meaning">' + esc(m[3]) + '</td><td class="meaning">' + esc(m[4]) + '</td><td class="meaning">' + esc(m[5]) + '</td><td class="meaning">' + esc(m[6]) + '</td></tr>'));
    h += '</tbody></table>';
    h += '<p>Em todos os modos, a autenticação termina numa <b>PMK</b>, e o mesmo <b>4-way handshake</b> transforma a PMK em chaves de sessão. O que muda é como a PMK nasce e o que um observador consegue fazer com o que captura.</p>';
    h += '<p>WPA2, WPA3 e Enhanced Open são nomes de programas de certificação da Wi-Fi Alliance. O IEEE 802.11 define os mecanismos (RSNA, SAE, PMF, OWE); as exigências de cada programa, como a PMF obrigatória, estão na especificação da Wi-Fi Alliance, que não foi conferida neste simulador. WEP e TKIP são obsoletos e não aparecem aqui.</p>';
    return h;
  },
};

export const tabs: TabDef[] = [chaves, comparacao];
