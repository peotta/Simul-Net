// Cenários e documentação do simulador de segurança Wi-Fi.
import type { ScenarioDef, ScenarioDoc } from '../../../sim-core/ui';

export const stageTitles: Record<string, string> = {
  psk: 'WPA2-Personal: PSK e o handshake de quatro vias',
  sae: 'WPA3-Personal: autenticação SAE',
  ent: 'Modo empresarial: 802.1X, EAP e RADIUS',
  pmf: 'Proteção de frames de gerência (PMF) e OWE',
};

const pb = { pev: 'ok' };
const sb = { sev: 'ok' };
const eb = { eev: 'tls' };
const fb = { fev: 'deauth' };

export const scenarios: ScenarioDef[] = [
  { id: 'p-ok', g: 'WPA2-Personal: o handshake de quatro vias', sub: 'psk', label: 'Conexão com PSK: 4-way handshake completo', set: { ...pb }, what: '<p>Depois da autenticação aberta e da associação, a <b>porta controlada</b> continua fechada. O AP e o Notebook trocam as quatro mensagens EAPOL-Key: provam que conhecem a mesma PMK, sem enviá-la, derivam a <b>PTK</b> e instalam as chaves. Só então os dados passam, cifrados.</p>' },
  { id: 'p-senha', g: 'WPA2-Personal: o handshake de quatro vias', sub: 'psk', label: 'Senha errada: o MIC da mensagem 2 não confere', set: { ...pb, pev: 'senha' }, what: '<p>O Notebook tem outra senha, logo outro PSK e outra PTK. O AP recalcula o <b>MIC</b> da mensagem 2, que não confere, e descarta em silêncio. Repete a mensagem 1 com o contador incrementado e, esgotadas as tentativas, envia uma <b>Deauthentication</b>.</p>' },
  { id: 'p-perda3', g: 'WPA2-Personal: o handshake de quatro vias', sub: 'psk', label: 'Mensagem 3 perdida e repetida', set: { ...pb, pev: 'perda3' }, what: '<p>A mensagem 3 se perde. Depois de 100 ms sem a mensagem 4, o AP a repete com o <b>Key Replay Counter</b> incrementado. O cliente aceita, porque o contador é maior que o último visto, e responde com o mesmo valor.</p>' },
  { id: 'p-grupo', g: 'WPA2-Personal: chave de grupo', sub: 'psk', label: 'Um cliente sai e o AP troca a GTK', set: { ...pb, pev: 'grupo' }, what: '<p>O Cliente B sai da rede, mas ainda conhece a <b>GTK</b>, a chave do tráfego de grupo. O AP gera uma GTK nova e a entrega ao Notebook pelo <b>handshake de grupo</b>, cifrada com a KEK da PTK dele.</p>' },
  { id: 'p-dic', g: 'Risco do PSK: senha testada fora do ar', sub: 'psk', label: 'Handshake capturado e senha fraca', set: { ...pb, pev: 'dic', pass: 'fraca' }, what: '<p>Um observador passivo guarda as mensagens 1 e 2. Elas bastam para <b>conferir palpites de senha fora do ar</b>, sem contato com a rede. Uma senha curta e comum cai, e com ela as chaves da sessão.</p>' },
  { id: 'p-dic-def', g: 'Risco do PSK: senha testada fora do ar', sub: 'psk', label: 'Defesa: senha longa e aleatória', set: { ...pb, pev: 'dic', pass: 'longa' }, what: '<p>A mesma captura, mas a senha é longa e aleatória. Nenhum palpite confere. A defesa estrutural é o <b>SAE</b>, em que cada palpite exige uma troca com o AP.</p>' },
  { id: 's-ok', g: 'SAE: autenticação por senha sem dicionário fora do ar', sub: 'sae', label: 'SAE completo: Commit, Confirm, associação e 4-way', set: { ...sb }, what: '<p>Antes da associação, o Notebook e o AP trocam dois <b>Commits</b> e dois <b>Confirms</b> em frames Authentication com algoritmo 3. A PMK sai da troca, nova a cada conexão. Depois vêm a associação, com PMF exigida, e o 4-way handshake.</p>' },
  { id: 's-senha', g: 'SAE: autenticação por senha sem dicionário fora do ar', sub: 'sae', label: 'Senha errada: o Confirm não confere', set: { ...sb, sev: 'senha' }, what: '<p>O Confirm do Notebook não confere. O AP encerra a instância e <b>não responde</b>. O cliente repete o Confirm e desiste. Cada palpite errado custou uma troca com o AP.</p>' },
  { id: 's-clog', g: 'SAE: excesso de pedidos', sub: 'sae', label: 'Excesso de Commits e o token anti-clogging', set: { ...sb, sev: 'clog' }, what: '<p>Commits com endereços de origem inventados enchem o AP de instâncias abertas. Ao atingir o limite, o AP responde aos Commits com um <b>token</b> ligado ao endereço de origem, sem fazer o cálculo caro. O cliente legítimo repete o Commit com o token e segue.</p>' },
  { id: 's-trans', g: 'Rede mista PSK e SAE', sub: 'sae', label: 'AP falso que só anuncia PSK', set: { ...sb, sev: 'trans', tdef: 'none' }, what: '<p>A rede legítima aceita PSK e SAE. Um AP falso com o mesmo SSID anuncia só <b>PSK</b>. O perfil do Notebook aceita PSK, e ele entrega ao AP falso as mensagens 1 e 2 do handshake: material para testar a senha fora do ar.</p>' },
  { id: 's-trans-def', g: 'Rede mista PSK e SAE', sub: 'sae', label: 'Defesa: perfil só SAE', set: { ...sb, sev: 'trans', tdef: 'def' }, what: '<p>O perfil do Notebook exige SAE para esta rede. O AP falso, que só oferece PSK, é <b>ignorado</b>, e a conexão usa SAE com o AP legítimo.</p>' },
  { id: 'e-tls', g: 'Modo empresarial: EAP e a PMK por usuário', sub: 'ent', label: 'EAP-TLS: certificados nos dois lados', set: { ...eb }, what: '<p>O AP pede a identidade e repassa o EAP ao servidor <b>RADIUS</b>. Ao fim do EAP-TLS, o servidor envia a <b>MSK</b> ao AP no Access-Accept. A PMK são os primeiros 256 bits da MSK, e o 4-way handshake instala as chaves.</p>' },
  { id: 'e-peap', g: 'Modo empresarial: EAP e a PMK por usuário', sub: 'ent', label: 'PEAP: certificado no servidor, senha no cliente', set: { ...eb, eev: 'peap' }, what: '<p>O servidor se autentica por certificado e abre um <b>túnel TLS</b>. Dentro dele, o usuário prova a senha. A PMK também sai da MSK.</p>' },
  { id: 'e-evil', g: 'AP falso com o SSID corporativo', sub: 'ent', label: 'PEAP sem validar o certificado do servidor', set: { ...eb, eev: 'evil', edef: 'none' }, what: '<p>Um AP falso anuncia o SSID corporativo e faz também o papel do servidor. O Notebook <b>não confere o certificado</b>, abre o túnel e entrega a identidade real e a prova da senha.</p>' },
  { id: 'e-evil-def', g: 'AP falso com o SSID corporativo', sub: 'ent', label: 'Defesa: validar a CA e o nome do servidor', set: { ...eb, eev: 'evil', edef: 'def' }, what: '<p>O Notebook confere a cadeia até a CA configurada e o nome do servidor. Nada confere: ele <b>interrompe o túnel</b> e desautentica, sem enviar nenhuma credencial.</p>' },
  { id: 'e-cache', g: 'Reconexão rápida', sub: 'ent', label: 'PMKSA em cache: reconexão sem EAP', set: { ...eb, eev: 'cache' }, what: '<p>O Notebook volta a um AP onde já se autenticou. Envia o <b>PMKID</b> na associação; o AP encontra a PMKSA e vai direto ao 4-way handshake, <b>sem nenhuma mensagem RADIUS</b>.</p>' },
  { id: 'f-deauth', g: 'Desautenticação forjada', sub: 'pmf', label: 'Sem PMF: o cliente cai', set: { ...fb, pmf: false }, what: '<p>Um terceiro envia uma <b>Deauthentication</b> com o endereço do AP. Sem PMF, nada prova quem a enviou: o Notebook apaga as chaves, cai e precisa refazer a conexão.</p>' },
  { id: 'f-deauth-pmf', g: 'Desautenticação forjada', sub: 'pmf', label: 'Com PMF: frame descartado e SA Query', set: { ...fb, pmf: true }, what: '<p>Com PMF negociada, o Notebook <b>descarta</b> a Deauthentication sem proteção e pergunta ao AP, com um <b>SA Query</b> protegido, se a associação ainda vale. O AP confirma e nada cai.</p>' },
  { id: 'f-mfpr', g: 'Política de PMF', sub: 'pmf', label: 'AP exige PMF e o cliente não tem', set: { ...fb, fev: 'mfpr' }, what: '<p>O AP anuncia <b>MFPR=1</b> (PMF obrigatória). O Notebook antigo anuncia MFPC=0. Pela Tabela 12-5, a associação é <b>recusada</b>.</p>' },
  { id: 'f-aberta', g: 'Redes sem senha', sub: 'pmf', label: 'Rede aberta: tudo em claro', set: { ...fb, fev: 'owe', owe: 'aberta' }, what: '<p>Sem senha e sem cifra. Um observador passivo <b>lê o conteúdo</b> de todos os frames de dados.</p>' },
  { id: 'f-owe', g: 'Redes sem senha', sub: 'pmf', label: 'OWE: cifra sem senha', set: { ...fb, fev: 'owe', owe: 'owe' }, what: '<p>Com o <b>OWE</b>, o Notebook e o AP fazem uma troca Diffie-Hellman dentro da associação. A PMK sai dessa troca, o 4-way handshake instala as chaves e os dados vão cifrados. O OWE <b>não autentica</b> o AP.</p>' },
];

export const groupDoc: Record<string, string> = {
  'WPA2-Personal: o handshake de quatro vias': 'No WPA2-Personal, a senha da rede gera o PSK, que é a própria PMK. O 4-way handshake (IEEE 802.11-2024, 12.7.6) prova que os dois lados conhecem a PMK, deriva a PTK com nonces novos e instala as chaves antes de abrir a porta controlada.',
  'WPA2-Personal: chave de grupo': 'O tráfego de grupo usa uma chave compartilhada por todos os clientes, a GTK. O handshake de grupo (12.7.7) entrega uma GTK nova sem refazer o 4-way handshake.',
  'Risco do PSK: senha testada fora do ar': 'As mensagens 1 e 2 do handshake bastam para conferir palpites de senha sem contato com a rede. Nível defensivo: aviso, efeito e defesa.',
  'SAE: autenticação por senha sem dicionário fora do ar': 'O SAE (12.4) é uma troca de chaves autenticada por senha, variante do Dragonfly (RFC 7664). Observar a troca não permite testar palpites fora do ar: cada palpite exige uma troca com o AP.',
  'SAE: excesso de pedidos': 'Cada Commit custa ao AP um cálculo caro. O token anti-clogging (12.4.6) limita o efeito de Commits com endereços forjados. Nível defensivo: aviso, efeito e defesa.',
  'Rede mista PSK e SAE': 'Uma rede que aceita PSK e SAE deixa a escolha ao cliente. Se o perfil do cliente também aceitar as duas, um AP falso pode rebaixar a conexão para PSK. Nível defensivo: aviso, efeito e defesa.',
  'Modo empresarial: EAP e a PMK por usuário': 'No modo empresarial, o 802.1X e o EAP autenticam cada usuário num servidor RADIUS. A PMK sai da MSK do método EAP (12.7.1.3): é diferente para cada usuário e cada sessão.',
  'AP falso com o SSID corporativo': 'O túnel TLS do PEAP só protege se o cliente conferir com quem o abriu. Nível defensivo: aviso, efeito e defesa.',
  'Reconexão rápida': 'Uma PMKSA guardada evita repetir o EAP inteiro ao voltar ao mesmo AP (12.6.8.3).',
  'Desautenticação forjada': 'Sem PMF, os frames de gerência não provam a origem. Com PMF, os unicast vão protegidos com a TK (12.6.17). Nível defensivo: aviso, efeito e defesa.',
  'Política de PMF': 'Os bits MFPC e MFPR do RSNE decidem se a PMF é negociada e se a associação pode acontecer (Tabela 12-5).',
  'Redes sem senha': 'Uma rede aberta não cifra nada. O OWE (12.14; RFC 8110) cifra sem senha, mas sem autenticar o AP.',
};

const m4: string[][] = [
  ['EAPOL-Key 1/4', 'o ANonce do AP, sem MIC', 'AP para Notebook'],
  ['EAPOL-Key 2/4', 'o SNonce e o MIC calculado com a KCK', 'Notebook para AP'],
  ['EAPOL-Key 3/4', 'Install, a GTK cifrada com a KEK e o MIC', 'AP para Notebook'],
  ['EAPOL-Key 4/4', 'a confirmação', 'Notebook para AP'],
];

export const scenDoc: Record<string, ScenarioDoc> = {
  'p-ok': {
    short: 'A PMK nunca trafega; a PTK sai de nonces novos.',
    concept: 'No WPA2-Personal, a senha passa pelo PBKDF2 com o SSID e 4096 iterações e vira o PSK, de 256 bits (anexo J.4); o PSK é a PMK. Depois da associação, o AP envia o ANonce (mensagem 1). O cliente gera o SNonce, deriva a PTK com a PMK, os dois nonces e os dois endereços (12.7.1.3) e responde com o SNonce e um MIC calculado com a KCK (mensagem 2). O AP deriva a mesma PTK e confere o MIC. Na mensagem 3, o AP manda instalar as chaves e entrega a GTK cifrada com a KEK; a mensagem 4 confirma. A porta controlada só abre no fim.',
    observe: ['A mensagem 1 não tem MIC: o AP ainda não tem a PTK.', 'O Key Replay Counter da resposta repete o da mensagem que ela responde.', 'O bit Secure só aparece nas mensagens 3 e 4.', 'A aba Chaves mostra a PTK dividida em KCK, KEK e TK.'],
    msgs: m4,
    why: 'É o mecanismo comum ao WPA2 e ao WPA3: toda forma de autenticação termina numa PMK, e o 4-way handshake transforma a PMK em chaves de sessão.',
  },
  'p-senha': {
    short: 'Senha errada aparece como MIC inválido, em silêncio.',
    concept: 'Com outra senha, o cliente tem outro PSK e calcula o MIC da mensagem 2 com outra KCK. O AP descarta a mensagem em silêncio (12.7.6.3), espera e repete a mensagem 1 com o contador incrementado: 100 ms na primeira espera, metade do Listen Interval na segunda e o Listen Interval nas seguintes (12.7.6.6). Depois de dot11RSNAConfigPairwiseUpdateCount transmissões (padrão 3) e da espera final, desautentica o cliente.',
    observe: ['O AP não avisa que o MIC falhou.', 'O SNonce é o mesmo nas repetições.', 'O motivo da Deauthentication descreve o prazo esgotado, não a senha errada.'],
    msgs: [['EAPOL-Key 1/4 (repetida)', 'contador incrementado', 'AP para Notebook'], ['EAPOL-Key 2/4', 'MIC calculado com a KCK errada', 'Notebook para AP'], ['Deauthentication', 'motivo 15, prazo do 4-way handshake', 'AP para Notebook']],
    why: 'Explica o sintoma mais comum de suporte: "conecta e cai". A causa só aparece no log do AP, como falha de MIC ou prazo esgotado.',
  },
  'p-perda3': {
    short: 'O contador de repetição separa repetição legítima de reenvio malicioso.',
    concept: 'O Key Replay Counter começa em zero na associação e o AP o incrementa a cada EAPOL-Key (12.7.2, alínea d). O cliente descarta mensagens com contador menor ou igual ao último visto. A mensagem 3 repetida leva um contador maior e é aceita; a mensagem 4 repete esse valor.',
    observe: ['A primeira mensagem 3 aparece como perdida.', 'A repetição sai 100 ms depois, com contador maior.', 'A mensagem 4 usa o contador da mensagem 3 que foi aceita.'],
    msgs: [['EAPOL-Key 3/4 (perdida)', 'contador 2', 'AP para Notebook'], ['EAPOL-Key 3/4 (repetida)', 'contador 3', 'AP para Notebook'], ['EAPOL-Key 4/4', 'contador 3', 'Notebook para AP']],
    why: 'O Wi-Fi perde frames. O contador permite repetir sem abrir espaço para reenvio de mensagens antigas.',
  },
  'p-grupo': {
    short: 'Quem sai leva a GTK antiga; o AP pode trocá-la.',
    concept: 'A GTK é comum a todos os clientes do BSS. Quem sai continua conhecendo a GTK atual. O autenticador pode trocar a GTK quando um cliente se desassocia (12.7.1.4) e a entrega aos que ficaram pelo handshake de grupo (12.7.7): a mensagem 1 leva a GTK nova cifrada com a KEK de cada cliente, e a mensagem 2 confirma.',
    observe: ['A Disassociation do Cliente B com o motivo 8.', 'A GTK nova vai cifrada com a KEK do Notebook, que o Cliente B não conhece.', 'O broadcast seguinte usa o Key ID 2.'],
    msgs: [['Disassociation', 'motivo 8, saída do BSS', 'Cliente B para AP'], ['EAPOL-Key Grupo 1/2', 'GTK nova cifrada', 'AP para Notebook'], ['EAPOL-Key Grupo 2/2', 'confirmação', 'Notebook para AP']],
    why: 'Mostra por que a chave de grupo precisa de um ciclo de vida próprio, separado da PTK.',
  },
  'p-dic': {
    short: 'As mensagens 1 e 2 bastam para conferir palpites.',
    concept: 'Com o SSID, os dois endereços, o ANonce, o SNonce e o MIC da mensagem 2, cada palpite de senha pode ser conferido fora do ar: o palpite gera um PSK, o PSK gera uma KCK, e a KCK gera um MIC comparável ao capturado. A rede não participa e não tem como limitar as tentativas. O padrão adverte que senhas de menos de cerca de 20 caracteres dificilmente detêm ataques de dicionário (anexo J.4.1). Descoberta a senha, quem guardou os nonces obtém a PTK da sessão capturada. O simulador mostra apenas o efeito, sem ferramentas nem procedimento.',
    observe: ['O observador não transmite nada.', 'A fase fora do ar está fora de escala.', 'A aba Chaves marca o material exposto.'],
    msgs: m4.slice(0, 2),
    why: 'É a fraqueza estrutural do PSK: toda a segurança depende da força de uma senha compartilhada.',
  },
  'p-dic-def': {
    short: 'Senha longa e aleatória, ou SAE.',
    concept: 'A captura é a mesma, mas a senha é longa e aleatória e não está em dicionários. O espaço de busca é grande demais. A solução estrutural é o SAE, em que observar a troca não permite testar palpites fora do ar (12.4.1).',
    observe: ['O handshake capturado é idêntico ao do cenário anterior.', 'O resultado depende só da senha.'],
    msgs: m4.slice(0, 2),
    why: 'Mostra a defesa possível no WPA2-Personal e motiva o SAE.',
  },
  's-ok': {
    short: 'Dois Commits, dois Confirms, e a PMK sai da troca.',
    concept: 'O SAE (12.4) é uma variante do Dragonfly, uma troca de chaves autenticada por senha. Na troca de compromisso, cada lado envia um Commit (algoritmo 3, sequência 1) com um escalar e um elemento derivados da senha, comprometendo-se com um único palpite. Na confirmação, cada lado envia um Confirm (sequência 2) que prova ter chegado à mesma chave (12.4.5). A PMK é nova a cada troca: comprometer uma PMK antiga ou a senha não revela outras PMKs (12.4.1). Depois vêm a associação e o 4-way handshake, com o PMKID do SAE na mensagem 1.',
    observe: ['O SAE acontece antes da associação, em frames Authentication.', 'Os dois lados enviam Commit e Confirm: são pares, sem papel fixo.', 'O RSNE anuncia a AKM 8 e MFPR=1.'],
    msgs: [['SAE Commit', 'escalar e elemento (grupo 19)', 'nos dois sentidos'], ['SAE Confirm', 'prova da chave', 'nos dois sentidos'], ['Association Request', 'AKM 8 (SAE)', 'Notebook para AP'], ...m4],
    why: 'É a autenticação do WPA3-Personal. Resolve o teste de senhas fora do ar do PSK.',
  },
  's-senha': {
    short: 'Cada palpite custa uma troca com o AP.',
    concept: 'Com a senha errada, o Confirm do cliente não confere com o verificador do AP (12.4.5.6). O AP marca BadAuth, encerra a instância e não responde. O cliente repete o Confirm quando o temporizador t0 expira (dot11RSNASAERetransPeriod, padrão 2000 ms) e desiste quando o contador Sync passa de dot11RSNASAESync (12.4.8.6.5). Nada chega à associação. Quem observou a troca não consegue testar outros palpites: cada um exige uma nova troca (12.4.1).',
    observe: ['A falha acontece antes da associação.', 'O AP não responde ao Confirm inválido.', 'O limite de repetições é uma capacidade do equipamento: o valor é ilustrativo.'],
    msgs: [['SAE Commit', 'nos dois sentidos', ''], ['SAE Confirm', 'não confere', 'Notebook para AP'], ['SAE Confirm (repetido)', 'ignorado', 'Notebook para AP']],
    why: 'Compara com o PSK: lá, a senha errada só aparece no 4-way handshake e o handshake capturado serve para testes fora do ar.',
  },
  's-clog': {
    short: 'O token separa quem recebe frames de quem só os inventa.',
    concept: 'Processar um Commit exige um cálculo caro. Commits com endereços forjados poderiam esgotar o AP. Quando o contador Open atinge dot11RSNASAEAntiCloggingThreshold, o AP responde a cada Commit com o status 76 (ANTI_CLOGGING_TOKEN_REQUIRED) e um token ligado ao endereço de origem, sem guardar estado (12.4.6). Só quem recebe frames naquele endereço repete o Commit com o token.',
    observe: ['Os Commits forjados usam endereços inventados.', 'O AP responde ao Notebook com o status 76 e o token.', 'O Commit com o token é aceito.'],
    msgs: [['SAE Commit (forjado)', 'endereço inventado', 'terceiro para AP'], ['SAE Commit (pede token)', 'status 76', 'AP para Notebook'], ['SAE Commit (com token)', 'repetido com o token', 'Notebook para AP']],
    why: 'Mostra como um protocolo caro se protege contra excesso de pedidos sem bloquear o cliente legítimo.',
  },
  's-trans': {
    short: 'Aceitar PSK abre a porta ao rebaixamento.',
    concept: 'Uma rede que anuncia as AKMs 2 (PSK) e 8 (SAE) no mesmo RSNE atende clientes antigos e novos. Se o perfil do cliente também aceita as duas, um AP falso com o mesmo SSID que anuncia só PSK é aceito. O cliente deriva o PSK da senha e responde à mensagem 1 com o SNonce e o MIC. O AP falso não conhece a senha e não completa o handshake, mas fica com o material para testes fora do ar, como no WPA2-Personal.',
    observe: ['Os dois beacons anunciam o mesmo SSID.', 'A mensagem 3 nunca chega.', 'Para o usuário, foi só uma falha de conexão.'],
    msgs: [['Beacon (AP falso)', 'só AKM 2 (PSK)', 'AP falso para Notebook'], ['EAPOL-Key 1/4', 'ANonce do AP falso', 'AP falso para Notebook'], ['EAPOL-Key 2/4', 'SNonce e MIC', 'Notebook para AP falso']],
    why: 'A rede mista é comum na migração para o WPA3. O risco está no perfil do cliente.',
  },
  's-trans-def': {
    short: 'O perfil decide a AKM, não o beacon.',
    concept: 'Com o perfil restrito à AKM 8 para esta rede, o cliente ignora o AP falso, que só oferece PSK, e usa SAE com o AP legítimo. Manter a rede mista por pouco tempo e passar os clientes para SAE reduz a exposição.',
    observe: ['O beacon do AP falso aparece, mas o cliente não responde a ele.', 'A conexão segue com SAE e PMF.'],
    msgs: [['SAE Commit', 'com o AP legítimo', ''], ['SAE Confirm', 'com o AP legítimo', '']],
    why: 'Mostra que a defesa contra o rebaixamento fica no cliente.',
  },
  'e-tls': {
    short: 'A PMK sai da MSK, uma por usuário e sessão.',
    concept: 'No modo empresarial, a autenticação 802.11 é o sistema aberto. Depois da associação, o AP, como autenticador 802.1X, pede a identidade em EAPOL e repassa o EAP ao servidor RADIUS. No EAP-TLS, os dois lados se autenticam por certificado. Ao fim, o servidor exporta a MSK (RFC 5216, seção 2.3) e a envia ao AP nos atributos MS-MPPE-Recv-Key e MS-MPPE-Send-Key; a PMK são os primeiros 256 bits da MSK (12.7.1.3). O 4-way handshake é o mesmo do PSK.',
    observe: ['O EAP viaja em EAPOL no ar e em RADIUS na rede cabeada.', 'O Access-Accept leva a MSK ao AP.', 'A aba Chaves mostra a PMK extraída da MSK.'],
    msgs: [['EAP-Request/Identity', 'o AP pede a identidade', 'AP para Notebook'], ['Access-Request e Access-Challenge', 'o EAP-TLS', 'AP e RADIUS'], ['Access-Accept', 'com a MSK', 'RADIUS para AP'], ['EAP-Success', 'fim do EAP', 'AP para Notebook'], ...m4],
    why: 'Sem senha compartilhada: cada usuário tem a própria PMK, e desligar um usuário não exige trocar a senha de todos.',
  },
  'e-peap': {
    short: 'Senha do usuário dentro de um túnel TLS.',
    concept: 'No PEAP, o servidor se autentica por certificado e abre um túnel TLS; dentro dele, o usuário prova a senha com MSCHAPv2. A PMK também sai da MSK. O PEAP não é um padrão da IETF, e o simulador agrupa as mensagens do túnel.',
    observe: ['A identidade externa é anônima.', 'As rodadas de dentro do túnel aparecem em verde-azulado.'],
    msgs: [['EAP-Request/PEAP (ServerHello, Certificate)', 'o certificado do servidor', 'AP para Notebook'], ['EAP-Response/PEAP (resposta MSCHAPv2)', 'a prova da senha, no túnel', 'Notebook para AP']],
    why: 'É o método mais comum em redes sem certificados de cliente. Prepara o cenário do AP falso.',
  },
  'e-evil': {
    short: 'O túnel protegeu o caminho, não o destino.',
    concept: 'Um equipamento de terceiro anuncia o SSID corporativo e faz o papel do AP e do servidor. Se o cliente não confere o certificado do servidor (RFC 5216, seção 5.3, para o EAP-TLS; o mesmo princípio vale para o PEAP), abre o túnel com ele e entrega a identidade real e a resposta MSCHAPv2, que permite tentar descobrir a senha fora do ar. O simulador mostra apenas o efeito, sem procedimento.',
    observe: ['O certificado não termina na CA da organização.', 'A resposta MSCHAPv2 aparece em vermelho: chegou ao destino errado.'],
    msgs: [['EAP-Request/PEAP (ServerHello, Certificate)', 'certificado do equipamento falso', 'AP falso para Notebook'], ['EAP-Response/PEAP (resposta MSCHAPv2)', 'a credencial, no túnel errado', 'Notebook para AP falso']],
    why: 'A validação do certificado do servidor é parte da segurança do modo empresarial, e não um detalhe.',
  },
  'e-evil-def': {
    short: 'Validar a CA e o nome do servidor.',
    concept: 'Com a CA da organização e o nome do servidor RADIUS configurados no perfil, e sem permitir que o usuário aceite um certificado novo, o cliente recusa o certificado do equipamento falso e desautentica com o motivo 23 (802_1_X_AUTH_FAILED) antes de enviar qualquer credencial.',
    observe: ['O cliente para na rodada do certificado.', 'Nenhum dado do usuário sai do Notebook.'],
    msgs: [['EAP-Request/PEAP (ServerHello, Certificate)', 'recusado', 'AP falso para Notebook'], ['Deauthentication', 'motivo 23', 'Notebook para AP falso']],
    why: 'É a configuração que fecha o risco do cenário anterior.',
  },
  'e-cache': {
    short: 'PMKID na associação, e o EAP fica de fora.',
    concept: 'Um cliente pode guardar as PMKSAs que estabeleceu (12.6.8.3). Ao voltar a um AP com o qual tem uma PMKSA válida, ele faz a autenticação aberta e inclui o PMKID no RSNE da Association Request. Se o autenticador tem a PMKSA com a mesma AKM, começa o 4-way handshake logo depois da associação, com o PMKID na mensagem 1. Se não tem e a PMKSA veio do 802.1X, faz o EAP completo.',
    observe: ['Nenhuma mensagem RADIUS.', 'O PMKID aparece na Association Request e na mensagem 1.'],
    msgs: [['Association Request', 'RSNE com o PMKID', 'Notebook para AP'], ...m4],
    why: 'O EAP completo custa várias idas e voltas até o servidor. O cache reduz o tempo de reconexão.',
  },
  'f-deauth': {
    short: 'Sem PMF, qualquer um fala pelo AP.',
    concept: 'Frames de gerência sem PMF não provam a origem: o FCS só detecta erros de transmissão. Uma Deauthentication com o endereço do AP no Address 2 faz o cliente apagar as chaves e voltar ao estado 1. Ele precisa refazer a autenticação, a associação e o 4-way handshake. O simulador mostra o efeito, sem procedimento.',
    observe: ['O Address 2 da Deauthentication é o MAC do AP.', 'Protected Frame=0.', 'A aba Chaves mostra as chaves descartadas.'],
    msgs: [['Deauthentication (forjada)', 'motivo 7, sem proteção', 'terceiro para Notebook'], ['Authentication, Association e 4-way', 'reconexão', 'Notebook e AP']],
    why: 'Mostra por que a proteção dos frames de gerência foi acrescentada ao padrão.',
  },
  'f-deauth-pmf': {
    short: 'Frame sem proteção é descartado; o SA Query confirma.',
    concept: 'Com PMF negociada (MFPC=1 nos dois lados), a STA não transmite e descarta Deauthentication e Disassociation unicast sem proteção (12.6.17). Ao receber uma com o motivo 6 ou 7, pode verificar a associação com o SA Query (11.13): envia um SA Query Request protegido a cada dot11AssociationSAQueryRetryTimeout (201 TU) até a resposta ou até dot11AssociationSAQueryMaximumTimeout (1000 TU). Com uma resposta válida, mantém a associação.',
    observe: ['A Deauthentication forjada não tem efeito.', 'O SA Query vai protegido nos dois sentidos.', 'O identificador da resposta é o mesmo do pedido.'],
    msgs: [['Deauthentication (forjada)', 'descartada', 'terceiro para Notebook'], ['SA Query Request', 'protegido', 'Notebook para AP'], ['SA Query Response', 'protegido', 'AP para Notebook']],
    why: 'É a defesa do padrão contra a desautenticação forjada.',
  },
  'f-mfpr': {
    short: 'MFPR=1 recusa clientes sem PMF.',
    concept: 'O AP e o cliente usam a Tabela 12-5 e os bits MFPC e MFPR do RSNE para decidir se podem se associar. Um AP com MFPR=1 exige PMF; um cliente com MFPC=0 não a oferece; a associação não pode acontecer. O simulador usa o status 31 (ROBUST_MANAGEMENT_POLICY_VIOLATION). A exigência de PMF por programa de certificação (WPA2, WPA3) é definida pela Wi-Fi Alliance, cuja especificação não foi conferida neste simulador.',
    observe: ['O beacon anuncia MFPC=1 e MFPR=1.', 'A Association Request do cliente leva MFPC=0.', 'A resposta é uma recusa.'],
    msgs: [['Association Request', 'MFPC=0', 'Notebook para AP'], ['Association Response (recusada)', 'status 31', 'AP para Notebook']],
    why: 'Mostra o custo de exigir PMF: clientes antigos ficam de fora.',
  },
  'f-aberta': {
    short: 'Rede aberta: o ar é um meio compartilhado.',
    concept: 'Sem RSNE, não há PMK nem chaves: os frames de dados vão com Protected Frame=0, e qualquer receptor no alcance lê o conteúdo que não estiver cifrado em camadas superiores.',
    observe: ['Não há 4-way handshake.', 'O frame de dados aparece em vermelho: em claro.'],
    msgs: [['Dados (em claro)', 'Protected Frame=0', 'Notebook para AP']],
    why: 'Serve de comparação para o OWE.',
  },
  'f-owe': {
    short: 'Cifra sem senha, mas sem autenticação.',
    concept: 'No OWE (802.11-2024, 12.14; RFC 8110), o cliente envia uma chave pública Diffie-Hellman efêmera na Association Request e o AP responde com a dele na Association Response (RFC 8110, seção 4.3, que exige o grupo 19). A PMK é derivada do segredo compartilhado (seção 4.4), e o 4-way handshake instala as chaves. Um observador passivo só vê dados cifrados. O OWE não autentica: um AP falso também faria OWE (seção 7).',
    observe: ['O elemento Diffie-Hellman Parameter nas duas mensagens de associação.', 'O RSNE com a AKM 18.', 'Os dados com Protected Frame=1.'],
    msgs: [['Association Request', 'chave pública do cliente', 'Notebook para AP'], ['Association Response', 'chave pública do AP', 'AP para Notebook'], ...m4],
    why: 'Melhora redes públicas sem senha contra a escuta passiva, sem resolver o AP falso.',
  },
};
