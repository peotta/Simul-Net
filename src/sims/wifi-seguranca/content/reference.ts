// Aba Referência do simulador de segurança Wi-Fi.
export const reference: string = [
  '<h3>Para que serve</h3><p>Mostra como uma rede Wi-Fi autentica os clientes e cria as chaves que protegem o tráfego. O mecanismo é a <b>RSNA</b> (Robust Security Network Association), definida na <b>IEEE Std 802.11-2024, cláusula 12</b>, que incorpora as antigas emendas 802.11i (segurança) e 802.11w (proteção de frames de gerência). WPA2, WPA3 e Enhanced Open são nomes de programas de certificação da Wi-Fi Alliance, construídos sobre esses mecanismos.</p>',
  '<h3>Fontes conferidas</h3><ul>' +
    '<li><b>IEEE Std 802.11-2024:</b> 12.4 (SAE), 12.6.3 e Tabela 12-5 (MFPC e MFPR), 12.6.8.3 (PMKSA em cache), 12.6.17 (frames de gerência robustos), 12.7.1.3 e 12.7.1.4 (hierarquias de chaves), 12.7.2 (EAPOL-Key), 12.7.6 (4-way handshake), 12.7.7 (handshake de grupo), 12.14 (OWE), 11.13 (SA Query), Tabelas 9-79 e 9-80 (motivos e status), anexo C (valores padrão) e anexo J.4 (da senha ao PSK).</li>' +
    '<li><b>IEEE Std 802.1X-2020:</b> o EAPOL (seção 11.3).</li>' +
    '<li><b>RFC 3748</b> (EAP), <b>RFC 5216</b> (EAP-TLS: seção 2.3, derivação da MSK; seção 5.3, validação de certificados), <b>RFC 9190</b> (EAP-TLS com TLS 1.3), <b>RFC 7664</b> (Dragonfly, informativa, da IRTF), <b>RFC 8110</b> (OWE: seções 4.3, 4.4 e 7) e <b>RFC 2548</b> (atributos MS-MPPE, citada na nota 1 de 12.7.1.3).</li>' +
    '<li>A especificação WPA3 da Wi-Fi Alliance tem acesso restrito e <b>não foi conferida</b>. Por isso o simulador descreve os mecanismos do IEEE e não afirma as exigências de cada programa de certificação.</li></ul>',
  '<h3>A hierarquia de chaves</h3><table class="sc-msgs"><thead><tr><th>Chave</th><th>Origem</th><th>Uso</th></tr></thead><tbody>' +
    '<tr><td>PMK</td><td class="meaning">PSK (anexo J.4: PBKDF2 da senha com o SSID, 4096 iterações, 256 bits), SAE (12.4.5.4), primeiros 256 bits da MSK do EAP (12.7.1.3) ou OWE (RFC 8110, seção 4.4)</td><td class="meaning">segredo da PMKSA; nunca trafega</td></tr>' +
    '<tr><td>PTK</td><td class="meaning">PRF(PMK, "Pairwise key expansion", Min(AA,SPA) || Max(AA,SPA) || Min(ANonce,SNonce) || Max(ANonce,SNonce))</td><td class="meaning">dividida em KCK (MIC dos EAPOL-Key), KEK (cifra do Key Data) e TK (dados unicast)</td></tr>' +
    '<tr><td>GTK</td><td class="meaning">gerada pelo AP (12.7.1.4)</td><td class="meaning">tráfego de grupo; entregue cifrada com a KEK na mensagem 3 ou no handshake de grupo</td></tr>' +
    '<tr><td>IGTK</td><td class="meaning">gerada pelo AP, quando a PMF é negociada</td><td class="meaning">protege os frames de gerência de grupo</td></tr></tbody></table>',
  '<h3>O 4-way handshake (12.7.6)</h3><table class="sc-msgs"><thead><tr><th>Mensagem</th><th>Bits da Key Information</th><th>Conteúdo</th></tr></thead><tbody>' +
    '<tr><td>1 (AP para cliente)</td><td class="meaning">Pairwise, Ack</td><td class="meaning">ANonce e o PMKID; sem MIC</td></tr>' +
    '<tr><td>2 (cliente para AP)</td><td class="meaning">Pairwise, MIC</td><td class="meaning">SNonce, o RSNE da associação e o MIC</td></tr>' +
    '<tr><td>3 (AP para cliente)</td><td class="meaning">Pairwise, Install, Ack, MIC, Secure, Encrypted Key Data</td><td class="meaning">o mesmo ANonce, o RSNE do beacon e a GTK (e a IGTK, com PMF) cifradas com a KEK</td></tr>' +
    '<tr><td>4 (cliente para AP)</td><td class="meaning">Pairwise, MIC, Secure</td><td class="meaning">confirmação</td></tr></tbody></table>' +
    '<p>O <b>Key Replay Counter</b> começa em zero na associação; o AP o incrementa a cada EAPOL-Key e o cliente descarta valores já vistos (12.7.2). Sem resposta, o AP repete a mensagem até dot11RSNAConfigPairwiseUpdateCount vezes (padrão 3), com esperas de 100 ms, metade do Listen Interval e o Listen Interval, e então desautentica (12.7.6.6). Uma mensagem 2 com MIC inválido é descartada em silêncio (12.7.6.3).</p>',
  '<h3>SAE (12.4)</h3><ul>' +
    '<li>Variante do Dragonfly, uma troca de chaves autenticada por senha. Resiste a ataques de dicionário: cada ataque permite um único palpite (12.4.1).</li>' +
    '<li>Commit: Authentication com algoritmo 3 e sequência 1, com grupo, escalar e elemento (12.4.7.3). Confirm: sequência 2, com Send-Confirm e Confirm (12.4.7.4).</li>' +
    '<li>Confirm inválido: o AP marca BadAuth e encerra a instância sem responder; o cliente repete pelo temporizador t0 (dot11RSNASAERetransPeriod, padrão 2000 ms) até o limite dot11RSNASAESync (12.4.8.6.5).</li>' +
    '<li>Token anti-clogging: com o contador Open no limite dot11RSNASAEAntiCloggingThreshold, o AP responde com o status 76 e um token ligado ao endereço de origem (12.4.6).</li>' +
    '<li>dot11RSNASAESync e dot11RSNASAEAntiCloggingThreshold são capacidades do equipamento, sem valor padrão no anexo C: o simulador usa 2 e 5, valores ilustrativos.</li></ul>',
  '<h3>PMF e SA Query</h3><ul>' +
    '<li>A PMF é negociada quando os dois lados anunciam MFPC=1. MFPR=1 indica que ela é obrigatória; a Tabela 12-5 diz quais combinações permitem a associação.</li>' +
    '<li>Com PMF, a STA não envia e descarta Deauthentication, Disassociation e Actions robustas unicast sem proteção (12.6.17).</li>' +
    '<li>SA Query (11.13): ao receber uma Deauthentication ou Disassociation sem proteção com o motivo 6 ou 7, o cliente pode verificar a associação, repetindo o pedido a cada 201 TU até 1000 TU (valores padrão do anexo C).</li></ul>',
  '<h3>Códigos usados</h3><table class="sc-msgs"><thead><tr><th>Código</th><th>Nome</th><th>Onde aparece</th></tr></thead><tbody>' +
    '<tr><td>Motivo 7</td><td class="meaning">INVALID_CLASS3_FRAME</td><td class="meaning">Deauthentication forjada</td></tr>' +
    '<tr><td>Motivo 8</td><td class="meaning">LEAVING_NETWORK_DISASSOC</td><td class="meaning">o cliente que sai, no handshake de grupo</td></tr>' +
    '<tr><td>Motivo 15</td><td class="meaning">4WAY_HANDSHAKE_TIMEOUT</td><td class="meaning">o AP desiste do 4-way handshake</td></tr>' +
    '<tr><td>Motivo 23</td><td class="meaning">802_1_X_AUTH_FAILED</td><td class="meaning">o cliente recusa o servidor falso</td></tr>' +
    '<tr><td>Status 31</td><td class="meaning">ROBUST_MANAGEMENT_POLICY_VIOLATION</td><td class="meaning">AP exige PMF e o cliente não tem</td></tr>' +
    '<tr><td>Status 76</td><td class="meaning">ANTI_CLOGGING_TOKEN_REQUIRED</td><td class="meaning">o AP pede o token do SAE</td></tr></tbody></table>' +
    '<p>O padrão diz que o AP deve desautenticar ao esgotar o 4-way handshake, sem fixar o motivo; o simulador usa o motivo que descreve o sintoma.</p>',
  '<h3>Riscos e defesas (nível defensivo)</h3><table class="sc-msgs"><thead><tr><th>Risco</th><th>Efeito</th><th>Defesa</th></tr></thead><tbody>' +
    '<tr><td>Senha fraca no PSK</td><td class="meaning">as mensagens 1 e 2 permitem testar palpites fora do ar</td><td class="meaning">senha longa e aleatória; SAE</td></tr>' +
    '<tr><td>Rede mista PSK e SAE</td><td class="meaning">um AP falso pode rebaixar a conexão para PSK</td><td class="meaning">perfil do cliente restrito a SAE; rede mista só na migração</td></tr>' +
    '<tr><td>Excesso de Commits SAE</td><td class="meaning">consome processamento do AP</td><td class="meaning">token anti-clogging (12.4.6)</td></tr>' +
    '<tr><td>AP falso no modo empresarial</td><td class="meaning">a credencial é entregue dentro de um túnel com o equipamento falso</td><td class="meaning">validar a CA e o nome do servidor; bloquear a aceitação manual de certificados</td></tr>' +
    '<tr><td>Desautenticação forjada</td><td class="meaning">o cliente cai e reconecta</td><td class="meaning">PMF (12.6.17) e SA Query (11.13)</td></tr>' +
    '<tr><td>Rede aberta</td><td class="meaning">o conteúdo trafega em claro</td><td class="meaning">OWE contra a escuta passiva; o OWE não autentica o AP</td></tr></tbody></table>',
  '<h3>O que o simulador simplifica</h3><ul>' +
    '<li>Valores de chaves, nonces, MICs, escalares, elementos e tokens são ilustrativos (determinísticos). Não há criptografia real.</li>' +
    '<li>Sem ACKs nem disputa do meio, mostrados no simulador Wi-Fi: operação. Os tempos de transmissão são aproximados; os temporizadores do protocolo (100 ms, Listen Interval, 2000 ms, 201 TU) seguem o padrão.</li>' +
    '<li>Uma só cifra (CCMP-128), o grupo 19 no SAE e no OWE, e AKMs com PMK de 256 bits. Os tamanhos dos frames seguem essa escolha e são aproximados nos corpos resumidos.</li>' +
    '<li>O EAP aparece resumido, com o handshake TLS agrupado, como no simulador de 802.1X. O trecho entre o AP e o servidor RADIUS tem tempo ilustrativo.</li>' +
    '<li>O SAE aparece só na forma do infraestrutura (cliente e AP), sem hash-to-element, identificadores de senha nem grupos rejeitados.</li>' +
    '<li>Sem FILS, sem PASN, sem validação de canal (OCV), sem proteção de beacons e sem transição rápida (802.11r, mostrada no simulador Wi-Fi: operação). WEP e TKIP são obsoletos e não aparecem.</li>' +
    '<li>A troca da GTK na saída de um cliente é permitida (12.7.1.4), não obrigatória; muitas redes a fazem só por tempo.</li>' +
    '<li>Os cenários de risco mostram aviso, efeito e defesa, sem ferramentas nem procedimentos.</li>' +
    '<li>Os endereços MAC seguem a faixa de documentação (RFC 9542) e os endereços IP, as redes de documentação (RFC 5737).</li></ul>',
].join('');
