// Abas próprias do simulador de VPN: encapsulamento, associações, antirrepetição e comparação.
import { esc } from '../../../sim-core';
import type { TabDef } from '../../../sim-core/ui';
import type { CapRow, PeerLog, SaRow, WinRow } from '../engine';
import { espTunnel, fmtTime, maxInner, wgData } from '../model';

const th = (a: string[]) => '<table class="sc-msgs"><thead><tr>' + a.map((x) => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>';
const row = (a: string[], cls = '') => '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + a.map((x, i) => '<td' + (i ? ' class="meaning"' : '') + '>' + x + '</td>').join('') + '</tr>';
const END = '</tbody></table>';
const EPS = 1e-9;

const VIS: Record<string, string> = {
  visivel: '<span class="chk-bad">visível</span>',
  autenticado: 'visível, com alteração detectada',
  cifrado: '<span class="chk-ok">cifrado e autenticado</span>',
};

const encaps: TabDef = {
  id: 'encaps',
  label: 'Encapsulamento',
  render: (tr, ctx) => {
    const now = ctx.timeAt(ctx.c);
    const caps = tr.raw.caps as CapRow[];
    let h = '<h3>O pacote dentro do túnel</h3>';
    if (!caps.length) return h + '<p>Neste cenário, nenhum pacote de dados chega a entrar no túnel.</p>';
    const cur = caps.filter((c) => c.t <= now + EPS).pop();
    if (!cur) return h + '<p>Nenhum pacote entrou no túnel ainda. Avance a simulação.</p>';
    const total = cur.parts.reduce((a, p) => a + p[1], 0);
    h += '<p><b>' + esc(cur.titulo) + ':</b> ' + cur.inner + ' bytes antes, <b>' + total + '</b> depois (' + (total - cur.inner) + ' a mais, ' + Math.round(((total - cur.inner) * 100) / cur.inner) + '%).</p>';
    h += th(['Parte, na ordem', 'Bytes', 'Quem está no caminho vê']) + cur.parts.map((p) => row([esc(p[0]), String(p[1]), VIS[p[2]]])).join('') + END;
    h += '<p><b>O que o observador aprende mesmo assim:</b> ' + esc(cur.ve) + '. A VPN esconde o conteúdo, não a existência da comunicação.</p>';
    return h + '<p>Tamanhos do pacote IP externo, sem o cabeçalho Ethernet de 14 bytes.</p>';
  },
};

const assoc: TabDef = {
  id: 'assoc',
  label: 'Associações',
  render: (tr, ctx) => {
    const now = ctx.timeAt(ctx.c);
    const sas = (tr.raw.sas as SaRow[]).filter((s) => s.t <= now + EPS);
    let h = '<h3>Associações de segurança até agora</h3>';
    if (!sas.length) h += '<p>Nenhuma associação foi criada até este instante.</p>';
    else {
      h += th(['Protocolo', 'Onde', 'Sentido', 'Identificador', 'Situação']);
      sas.forEach((s) => (h += row([s.proto === 'IKE' ? 'IKE SA' : s.proto === 'ESP' ? 'ESP' : 'Sessão WireGuard', esc(s.gw), esc(s.dir), '<code>' + esc(s.id) + '</code>', s.end !== undefined && s.end <= now + EPS ? '<span class="chk-bad">apagada</span> em ' + esc(fmtTime(s.end)) : '<span class="chk-ok">ativa</span>: ' + esc(s.nota)])));
      h += END + '<p>O identificador é sempre escolhido por quem recebe: assim o receptor acha a chave certa ao olhar o pacote.</p>';
    }
    const pl = (tr.raw.peers as PeerLog[]).filter((p) => p.t <= now + EPS);
    const gws = [...new Set(pl.map((p) => p.gw))];
    gws.forEach((g) => {
      const p = pl.filter((x) => x.gw === g).pop()!;
      h += '<h3>Tabela de pares: ' + esc(g) + '</h3>' + th(['Par (chave pública)', 'Endereços permitidos', 'Endereço externo atual']);
      p.rows.forEach((r) => (h += row([esc(r.peer), '<code>' + esc(r.ips) + '</code>', '<code>' + esc(r.end) + '</code>'])));
      h += END;
    });
    return h;
  },
};

const RES: Record<string, string> = {
  ok: '<span class="chk-ok">aceito</span>',
  repetido: '<span class="chk-bad">descartado: número já recebido</span>',
  antigo: '<span class="chk-bad">descartado: à esquerda da janela</span>',
  icv: '<span class="chk-bad">descartado: ICV não confere, a janela não muda</span>',
};

const janela: TabDef = {
  id: 'janela',
  label: 'Antirrepetição',
  subs: ['esp'],
  render: (tr, ctx) => {
    const now = ctx.timeAt(ctx.c);
    const all = tr.raw.win as WinRow[];
    let h = '<h3>Janela antirrepetição do GW-B (RFC 4303, seção 3.4.3)</h3><p>Para cada pacote, o receptor confere o número de sequência, depois o ICV e só então atualiza a janela. O tamanho aqui é 64, o padrão recomendado; o mínimo é 32.</p>';
    if (!all.length) return h + '<p>Este cenário não tem repetição nem alteração. Escolha "Pacote repetido por um terceiro" ou "Pacote alterado no caminho".</p>';
    const w = all.filter((x) => x.t <= now + EPS);
    if (!w.length) return h + '<p>Nenhum pacote chegou ainda. Avance a simulação.</p>';
    h += th(['Seq', 'Decisão', 'Janela depois']) + w.map((x) => row([String(x.seq), RES[x.res], x.left + ' a ' + x.right])).join('') + END;
    return h;
  },
};

const comparacao: TabDef = {
  id: 'comparacao',
  label: 'Comparação',
  render: (tr) => {
    const c = tr.raw.cmp as { ikeN: number; ikeB: number; wgN: number; wgB: number } | undefined;
    let h = '<h3>IPsec e WireGuard lado a lado</h3>' + th(['Aspecto', 'IPsec (IKEv2 e ESP)', 'WireGuard']);
    const L: [string, string, string][] = [
      ['Especificação', 'RFCs do IETF', 'artigo e código do projeto; não é uma RFC'],
      ['Algoritmos', 'negociados a cada túnel', 'conjunto fixo, sem negociação'],
      ['Mensagens antes dos dados', '4 (IKE_SA_INIT e IKE_AUTH)', '2 (Initiation e Response)'],
      ['Identidade', 'chave pré-compartilhada, certificado ou EAP', 'chave pública de cada par'],
      ['O que o túnel aceita', 'políticas e Traffic Selectors', 'endereços permitidos de cada par'],
      ['Transporte', 'ESP direto no IP, ou UDP 4500 com NAT; IKE em UDP 500 e 4500', 'sempre UDP, em uma só porta'],
      ['Mudança de rede', 'extensão MOBIKE (RFC 4555)', 'nativa'],
      ['Resposta a desconhecidos', 'responde ao IKE_SA_INIT', 'não responde'],
      ['Troca de chaves', 'política local de cada lado', 'a cada 120 s, com tráfego'],
      ['Ping de 84 bytes, pacote externo', espTunnel(84) + ' bytes (' + espTunnel(84, true) + ' com NAT)', wgData(84) + ' bytes'],
      ['Maior pacote em um enlace de 1500', maxInner('esp') + ' bytes (' + maxInner('esp-natt') + ' com NAT)', maxInner('wg') + ' bytes com IPv4 externo e ' + maxInner('wg-v6') + ' com IPv6'],
    ];
    if (c) L.push(['Negociação neste cenário', c.ikeN + ' mensagens, ' + c.ikeB + ' bytes', c.wgN + ' mensagens, ' + c.wgB + ' bytes']);
    L.forEach((r) => (h += row(r.map(esc))));
    h += END + '<p>ESP em modo túnel com AES-GCM e ICV de 16 bytes, sobre IPv4. Uma VPN de operadora (L3VPN sobre MPLS) isola clientes, mas não cifra: veja o simulador de MPLS.</p>';
    return h;
  },
};

export const tabs: TabDef[] = [encaps, assoc, janela, comparacao];
