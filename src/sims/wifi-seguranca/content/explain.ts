// Texto da aba Experimento e do cabeçalho do cenário.
import type { Trace } from '../../../sim-core';
import type { ScenarioDef } from '../../../sim-core/ui';
import { fmtTime, LISTEN_MS, PAIRWISE_UPDATE_COUNT, SAE_RETRANS } from '../model';

/** Texto "Configuração do cenário": só o que o cenário define. */
export function setup(s: ScenarioDef): string {
  const V = (s.set || {}) as Record<string, string>;
  if (s.sub === 'psk') {
    const ev: Record<string, string> = { ok: 'conexão normal com PSK', senha: 'senha errada no cliente', perda3: 'mensagem 3 perdida', grupo: 'um cliente sai e o AP troca a GTK', dic: 'handshake capturado por um observador passivo' };
    return ev[V.pev] + (V.pev === 'dic' ? '; senha ' + (V.pass === 'longa' ? 'longa e aleatória' : 'curta e comum') : '');
  }
  if (s.sub === 'sae') {
    const ev: Record<string, string> = { ok: 'conexão normal com SAE', senha: 'senha errada no cliente', clog: 'excesso de Commits com endereços forjados', trans: 'rede mista PSK e SAE com um AP falso' };
    return ev[V.sev] + (V.sev === 'trans' ? '; perfil ' + (V.tdef === 'def' ? 'só SAE' : 'aceita PSK ou SAE') : '');
  }
  if (s.sub === 'ent') {
    const ev: Record<string, string> = { tls: 'EAP-TLS', peap: 'PEAP com MSCHAPv2', evil: 'AP falso com o SSID corporativo', cache: 'reconexão com PMKSA em cache' };
    return ev[V.eev] + (V.eev === 'evil' ? '; ' + (V.edef === 'def' ? 'cliente valida a CA e o nome do servidor' : 'cliente não valida o certificado') : '');
  }
  if (V.fev === 'deauth') return 'desautenticação forjada; PMF ' + (V.pmf ? 'negociada' : 'não negociada');
  if (V.fev === 'mfpr') return 'AP com MFPR=1; cliente com MFPC=0';
  return V.owe === 'owe' ? 'rede sem senha com OWE' : 'rede aberta';
}

const li = (s: string) => '<li>' + s + '</li>';
const ok = (s: string) => '<span class="chk-ok">' + s + '</span>';
const bad = (s: string) => '<span class="chk-bad">' + s + '</span>';

export function explain(tr: Trace): string {
  const R = tr.raw;
  const r = R.res as string;
  let h = '<ul>';
  switch (r) {
    case 'ok':
    case 'perda3':
      h += li('A autenticação aberta e a associação não provaram nada: a porta controlada continuou fechada até o fim do 4-way handshake.');
      h += li('A PMK nunca trafegou. O cliente provou que a conhece com o <b>MIC</b> da mensagem 2, e o AP com o MIC da mensagem 3.');
      if (r === 'perda3') h += li('A mensagem 3 se perdeu e foi repetida com o <b>Key Replay Counter</b> incrementado. ' + ok('O cliente a aceitou') + ' porque o contador era maior que o último visto, e a mensagem 4 repetiu esse valor.');
      h += li(ok('Chaves instaladas:') + ' a TK cifra os dados unicast e a GTK, entregue cifrada com a KEK, cifra o tráfego de grupo.');
      h += li('Lição: toda forma de autenticação do Wi-Fi termina numa PMK, e o 4-way handshake transforma a PMK em chaves novas a cada conexão.');
      break;
    case 'senha':
      h += li(bad('O MIC da mensagem 2 não conferiu:') + ' com outra senha, o cliente derivou outro PSK e outra KCK. O AP descartou em silêncio.');
      h += li('O AP repetiu a mensagem 1 com o contador incrementado, esperando 100 ms, ' + LISTEN_MS / 2 + ' ms e ' + LISTEN_MS + ' ms (' + PAIRWISE_UPDATE_COUNT + ' transmissões e a espera final), e desautenticou com o motivo 15.');
      h += li('Lição: a senha errada aparece como "conecta e cai". O motivo informado é o prazo esgotado; a falha de MIC só aparece no log do AP.');
      break;
    case 'grupo':
      h += li('O Cliente B saiu, mas ainda conhecia a GTK antiga. ' + ok('O AP gerou uma GTK nova') + ' e a entregou ao Notebook pelo handshake de grupo.');
      h += li('A GTK nova foi cifrada com a KEK da PTK do Notebook: o Cliente B não tem essa chave.');
      h += li('Lição: a chave de grupo é compartilhada, por isso tem um ciclo de vida próprio. Trocá-la na saída de um cliente é permitido pelo padrão (12.7.1.4), não obrigatório.');
      break;
    case 'dic-exposto':
      h += li(bad('As mensagens 1 e 2 bastaram') + ' para conferir palpites de senha fora do ar, sem contato com a rede e sem limite de tentativas.');
      h += li('A senha curta e comum foi descoberta. Com ela e os nonces capturados, a PTK desta sessão também ficou conhecida.');
      h += li('Defesa: senha longa e aleatória (o padrão adverte contra senhas com menos de cerca de 20 caracteres, anexo J.4.1) ou, melhor, SAE.');
      break;
    case 'dic-protegido':
      h += li('A captura foi a mesma, mas ' + ok('nenhum palpite conferiu') + ': a senha longa e aleatória não está em dicionários.');
      h += li('A proteção depende inteiramente da força da senha. O SAE remove essa dependência do teste fora do ar.');
      break;
    case 'sae-ok':
      h += li('O SAE aconteceu antes da associação, em quatro frames Authentication com algoritmo 3: dois Commits e dois Confirms.');
      h += li(ok('A PMK saiu da troca,') + ' nova a cada conexão. Quem observou tudo não consegue testar palpites fora do ar (12.4.1).');
      h += li('A associação anunciou MFPR=1, e o 4-way handshake entregou também a IGTK: os frames de gerência ficaram protegidos.');
      h += li('Lição: o SAE muda como a PMK nasce. O 4-way handshake que vem depois é o mesmo do WPA2.');
      break;
    case 'sae-senha':
      h += li(bad('O Confirm do cliente não conferiu,') + ' e o AP encerrou a instância sem responder.');
      h += li('O cliente repetiu o Confirm a cada ' + fmtTime(SAE_RETRANS) + ' e desistiu. A falha aconteceu antes da associação.');
      h += li('Lição: cada palpite de senha exige uma troca com o AP, que pode limitar e registrar as tentativas. Não há teste fora do ar.');
      break;
    case 'clog':
      h += li('Os Commits com endereços forjados encheram o AP de instâncias abertas até o limite.');
      h += li(ok('O AP passou a exigir um token') + ' ligado ao endereço de origem (status 76), sem fazer o cálculo caro. Só o cliente legítimo, que recebe frames no próprio endereço, conseguiu repetir o Commit com ele.');
      h += li('Lição: o token separa quem recebe frames de quem só os inventa. Não impede o excesso, mas reduz o custo dele.');
      break;
    case 'trans-exposto':
      h += li(bad('O cliente aceitou PSK') + ' porque o perfil permitia, e escolheu o AP falso, que só anunciava PSK.');
      h += li('O AP falso não completou o handshake, mas ficou com o ANonce, o SNonce e o MIC: o mesmo material do teste fora do ar do WPA2-Personal.');
      h += li('Defesa: perfil restrito a SAE para esta rede, e a rede mista só durante a migração.');
      break;
    case 'trans-def':
      h += li(ok('O AP falso foi ignorado:') + ' o perfil exigia SAE, e ele só oferecia PSK.');
      h += li('A conexão seguiu com SAE e o AP legítimo. A decisão sobre a AKM ficou com o cliente, não com o beacon.');
      break;
    case 'ent-tls':
    case 'ent-peap':
      h += li('A autenticação 802.11 foi o sistema aberto. A prova de identidade foi o EAP, levado em EAPOL até o AP e em RADIUS até o servidor.');
      h += li(ok('O Access-Accept entregou a MSK ao AP,') + ' e a PMK foram os primeiros 256 bits da MSK: diferente para cada usuário e cada sessão.');
      h += li('O 4-way handshake foi o mesmo do PSK. Só a origem da PMK mudou.');
      h += li('Lição: no modo empresarial, desligar um usuário não exige trocar a senha de todos.');
      break;
    case 'evil-exposto':
      h += li(bad('O cliente não conferiu o certificado') + ' e abriu o túnel com o equipamento falso.');
      h += li('A identidade real e a resposta MSCHAPv2 chegaram a quem controla o equipamento. O túnel protegeu o caminho, não o destino.');
      h += li('Defesa: configurar a CA da organização e o nome do servidor RADIUS no perfil e não permitir que o usuário aceite certificados novos.');
      break;
    case 'evil-def':
      h += li(ok('O cliente recusou o certificado:') + ' a cadeia não terminava na CA configurada e o nome não era o do servidor.');
      h += li('Desautenticou com o motivo 23 antes de enviar qualquer credencial.');
      break;
    case 'cache':
      h += li('O cliente enviou o PMKID na Association Request, e ' + ok('o AP encontrou a PMKSA') + ' com a mesma AKM.');
      h += li('Nenhuma mensagem RADIUS: o 4-way handshake começou logo depois da associação.');
      h += li('Lição: o cache de PMKSA evita repetir o EAP inteiro ao voltar a um AP conhecido (12.6.8.3).');
      break;
    case 'deauth-caiu':
      h += li(bad('O cliente aceitou a Deauthentication forjada:') + ' sem PMF, nada no frame prova quem o enviou.');
      h += li('Apagou as chaves e precisou refazer a autenticação, a associação e o 4-way handshake' + (R.outage ? ' (' + fmtTime(R.outage) + ' sem dados, sem contar a disputa do meio)' : '') + '.');
      h += li('Defesa: PMF. Com ela, os frames de gerência unicast vão protegidos com a TK.');
      break;
    case 'deauth-pmf':
      h += li(ok('A Deauthentication sem proteção foi descartada') + ' (12.6.17).');
      h += li('O cliente confirmou a associação com o SA Query protegido, e o AP legítimo respondeu com o mesmo identificador (11.13).');
      h += li('Lição: com PMF, só quem tem a PTK fala pelo AP nos frames de gerência unicast.');
      break;
    case 'mfpr':
      h += li(bad('Associação recusada:') + ' o AP exige PMF (MFPR=1) e o cliente não a oferece (MFPC=0), combinação que a Tabela 12-5 não permite.');
      h += li('Lição: exigir PMF protege a rede, mas deixa de fora clientes antigos. MFPC=1 com MFPR=0 aceita os dois tipos.');
      break;
    case 'aberta':
      h += li(bad('O frame de dados foi em claro:') + ' o observador leu o conteúdo.');
      h += li('Lição: numa rede aberta, só a cifra das camadas superiores (HTTPS, por exemplo) protege o conteúdo.');
      break;
    case 'owe':
      h += li('A troca Diffie-Hellman foi dentro da associação e gerou a PMK, sem senha.');
      h += li(ok('Os dados foram cifrados:') + ' o observador só viu as chaves públicas e o texto cifrado.');
      h += li('Atenção: o OWE não autentica o AP (RFC 8110, seção 7). Protege contra a escuta passiva, não contra um AP falso.');
      break;
  }
  return h + '</ul>';
}
