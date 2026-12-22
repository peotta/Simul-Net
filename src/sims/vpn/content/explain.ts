// Texto da aba Experimento e do cabeçalho do cenário.
import type { Trace } from '../../../sim-core';
import type { ScenarioDef } from '../../../sim-core/ui';
import type { WinRow } from '../engine';
import { espTransport, espTunnel, IKE_TRIES, maxInner, wgData } from '../model';
import { controls } from './controls';

/** Texto "Configuração do cenário": as opções escolhidas, na ordem dos controles que influem no resultado. */
export function setup(s: ScenarioDef): string {
  const V = (s.set || {}) as Record<string, string | number>;
  const out: string[] = [];
  controls.forEach((c) => {
    if (!(c.subs || []).includes(s.sub) || V[c.id] === undefined) return;
    if (s.sub === 'op' && c.id === 'osplit' && V.oev !== 'divisao') return;
    if (s.sub === 'op' && c.id === 'oproto' && V.oev === 'ping') return;
    const o = (c.opts || []).find((x) => x[0] === V[c.id]);
    if (o) out.push(c.label + ': ' + o[1]);
  });
  return out.join('; ');
}

const li = (s: string) => '<li>' + s + '</li>';
const ok = (s: string) => '<span class="chk-ok">' + s + '</span>';
const bad = (s: string) => '<span class="chk-bad">' + s + '</span>';

export function explain(tr: Trace): string {
  const R = tr.raw;
  const n = Number(R.size ?? 84);
  const L: string[] = [];
  switch (R.sub + '-' + R.res) {
    case 'ike-ok':
      L.push('Quatro mensagens: duas em claro para criar as chaves e duas cifradas para provar identidades e criar a Child SA.', ok('O túnel ficou ativo') + ' com uma IKE SA (controle) e duas SAs do ESP, uma por sentido.', R.cert ? 'Com certificado, cada gateway provou a posse da própria chave privada.' : 'Com chave pré-compartilhada, os dois provaram conhecer o mesmo segredo, sem enviá-lo.', 'Lição: o IKE cuida das chaves e o ESP cuida dos dados. São protocolos diferentes, com falhas diferentes.');
      break;
    case 'ike-grupo':
      L.push('O primeiro pedido levou o valor do grupo 14. O GW-B aceitava a proposta, mas escolheu o 19.', ok('O segundo pedido deu certo,') + ' com a mesma lista de propostas.', 'Lição: a recusa não é autenticada. Repetir a oferta completa impede que um terceiro force uma escolha mais fraca.');
      break;
    case 'ike-proposta':
      L.push(bad('Nenhuma SA foi criada:') + ' o GW-A só ofereceu algoritmos antigos.', 'Defesa: atualizar o lado antigo. Reativar 3DES ou grupo 2 no GW-B enfraqueceria todos os túneis dele.', 'Lição: NO_PROPOSAL_CHOSEN é erro de configuração de algoritmos, não de senha nem de rede.');
      break;
    case 'ike-auth':
      L.push('O IKE_SA_INIT funcionou: havia rede e algoritmos em comum.', bad('A prova de identidade não conferiu') + (R.cert ? ': o certificado foi emitido por uma CA em que o GW-B não confia.' : ': as chaves pré-compartilhadas são diferentes.'), 'Lição: a notificação é genérica de propósito. O motivo está no log do GW-B.');
      break;
    case 'ike-ts':
      L.push(ok('A autenticação deu certo') + ' e a IKE SA existe.', bad('A Child SA foi recusada:') + ' o GW-A pediu 10.9.0.0/24, e o GW-B protege 10.2.0.0/24.', 'Lição: "túnel ativo" no IKE não garante que os dados passem. Confira também as SAs do ESP.');
      break;
    case 'ike-cookie':
      L.push('Os pedidos forjados abriram negociações que não terminariam.', ok('O cookie separou quem recebe de quem só envia:') + ' o GW-A o devolveu e o túnel subiu.', 'Lição: o respondedor consegue reconhecer o cookie sem ter guardado nada. A defesa não impede o excesso de pacotes, só reduz o custo de cada um.');
      break;
    case 'esp-tunel':
      L.push('O pacote de ' + n + ' bytes virou um de <b>' + espTunnel(n) + '</b>: ' + (espTunnel(n) - n) + ' bytes a mais.', ok('Na Internet só apareceram os gateways.') + ' Os endereços internos foram dentro da cifra.', 'Lição: o modo túnel protege também o cabeçalho original, ao custo de outro cabeçalho IP.');
      break;
    case 'esp-transporte':
      L.push('O pacote de ' + n + ' bytes virou um de <b>' + espTransport(n) + '</b>. No modo túnel seriam ' + espTunnel(n) + '.', 'O conteúdo foi cifrado, mas ' + bad('os endereços reais ficaram visíveis') + '.', 'Lição: o modo transporte serve quando as pontas do IPsec são os próprios hosts.');
      break;
    case 'esp-repetido':
      L.push('O pacote 3 chegou depois do 4 e foi aceito: estava dentro da janela e era inédito.', ok('A cópia do 2 foi descartada') + ' pelo número, embora o ICV conferisse.', 'Lição: a cifra não impede a repetição. Quem impede é o número de sequência autenticado, com a janela.');
      break;
    case 'esp-alterado': {
      const w = R.win as WinRow[];
      const i = w.findIndex((x) => x.res === 'icv');
      L.push('O pacote alterado dizia ser o ' + w[i].seq + ', e ' + ok('o ICV o reprovou') + '.', 'A janela continuou terminando em ' + w[i].right + ', e o pacote 4 foi aceito em seguida.', 'Lição: um número só vale depois de autenticado. Sem essa regra, um pacote falso bloquearia o túnel.');
      break;
    }
    case 'esp-nat':
      L.push('O NAT mudou o cabeçalho, mas não os resumos dentro do IKE: a diferença ' + ok('revelou o NAT') + '.', 'O ESP em UDP passou de ' + espTunnel(n) + ' para ' + espTunnel(n, true) + ' bytes.', 'Lição: libere no firewall as portas UDP 500 e 4500. O keepalive só mantém o NAT; não prova que o par está ativo.');
      break;
    case 'esp-chaves':
      L.push('A SA nova foi criada dentro da IKE SA existente, sem repetir a autenticação.', ok('Nenhum pacote se perdeu:') + ' as duas SAs conviveram até o Delete.', 'Lição: no IKEv2 a vida da SA é decisão local. O lado com o prazo menor é quem renova.');
      break;
    case 'wg-ok':
      L.push('O handshake usou duas mensagens, de 148 e 92 bytes.', ok('O primeiro pacote de dados confirmou as chaves') + ' e liberou o GW-B para responder.', 'Lição: sem negociação, não há configuração fraca possível. A troca de chaves se repete a cada 120 s, se houver tráfego.');
      break;
    case 'wg-rota':
      L.push('O destino decidiu o par e, com ele, a chave.', bad('10.9.0.9 não pertence a nenhum par') + ', e o PC-A foi avisado.', 'Lição: no WireGuard, esquecer uma rede na lista de endereços permitidos equivale a não ter rota.');
      break;
    case 'wg-origem':
      L.push('O pacote era autêntico: decifrou com a sessão do GW-B.', ok('A tabela o reprovou:') + ' 10.3.0.30 pertence ao GW-C.', 'Lição: a lista de endereços permitidos também é um filtro de entrada. Mantenha cada lista no mínimo necessário.');
      break;
    case 'wg-mudo':
      L.push('Três tentativas, ' + ok('nenhuma resposta') + '.', 'Para quem varre a rede, a porta parece não ter serviço.', 'Lição: não responder reduz a exposição e o gasto de recursos. A segurança, porém, vem das chaves, não do silêncio.');
      break;
    case 'wg-rede':
      L.push('O endereço externo mudou e ' + ok('a sessão continuou') + ', sem outro handshake.', 'O GW-B atualizou o destino ao receber um pacote autêntico do endereço novo.', 'Lição: identificar o par pela chave, e não pelo endereço, torna a mudança de rede um caso comum.');
      break;
    case 'wg-carga':
      L.push('O primeiro pedido foi recusado sem cálculo caro. O GW-A esperou 5 s e voltou com o mac2.', ok('O handshake terminou,') + ' mesmo com o GW-B sob carga.', 'Lição: a prova do endereço de origem permite limitar pedidos por endereço sem punir quem é legítimo.');
      break;
    case 'op-ping': {
      const c = R.cmp as { ikeN: number; ikeB: number; wgN: number; wgB: number; esp: number; wg: number };
      L.push('Negociação: ' + c.ikeN + ' mensagens e ' + c.ikeB + ' bytes no IKEv2; ' + c.wgN + ' mensagens e ' + c.wgB + ' bytes no WireGuard (quadros Ethernet).', 'Dados: o ping de 84 bytes virou ' + c.esp + ' no ESP e ' + c.wg + ' no WireGuard.', 'Lição: a diferença por pacote é pequena. O que separa os dois é a flexibilidade do IPsec contra a simplicidade do WireGuard.');
      break;
    }
    case 'op-dividido':
      L.push(ok('O acesso ao Servidor B foi cifrado') + ' pela VPN.', bad('A consulta DNS saiu em claro') + ' pela rede local: quem está nela sabe quais nomes foram procurados.', 'Defesa: levar o DNS pelo túnel ou cifrá-lo, e documentar o que fica de fora.');
      break;
    case 'op-total':
      L.push(ok('A rede local só viu o túnel.'), 'O GW-B decifrou e enviou à Internet: dali em diante, a consulta DNS seguiu em claro.', 'Lição: a VPN protege até o gateway. O HTTPS continua necessário, e a confiança passa a ser de quem opera o GW-B.');
      break;
    case 'op-mtu':
      L.push('Um pacote de 1500 bytes viraria ' + (R.wg ? wgData(1500) : espTunnel(1500)) + ' com o túnel: não cabe no enlace.', ok('O aviso informou ' + R.mtu + ' bytes') + ', e o pacote ajustado passou.', 'Pelo cálculo, cabem ' + maxInner('esp') + ' no ESP, ' + maxInner('esp-natt') + ' no ESP com NAT, ' + maxInner('wg') + ' no WireGuard sobre IPv4 e ' + maxInner('wg-v6') + ' sobre IPv6.', 'Lição: se o ping funciona e a página não abre, desconfie da MTU e do ICMP bloqueado.');
      break;
    case 'op-caido-ipsec':
      L.push('O GW-A perguntou ' + IKE_TRIES + ' vezes, com esperas crescentes, e ' + bad('não teve resposta') + '.', 'Apagou a IKE SA e as Child SAs. O próximo pacote iniciará outra negociação.', 'Atenção: a RFC 7296 sugere ao menos uma dúzia de repetições, ao longo de vários minutos. O exemplo foi encurtado.');
      break;
    case 'op-caido-wg':
      L.push('Quinze segundos sem resposta aos dados dispararam novos handshakes.', bad('Foram ' + R.tent + ' tentativas em 90 s,') + ' e a fila foi descartada.', 'Lição: o WireGuard só percebe a queda quando há algo a enviar. Para monitorar um túnel ocioso, é preciso gerar tráfego.');
      break;
  }
  return '<ul>' + L.map(li).join('') + '</ul>';
}
