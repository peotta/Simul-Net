// Aba Referência do simulador de VPN.
const tab = (h: string[], rows: string[][]) => '<table class="sc-msgs"><thead><tr>' + h.map((x) => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' + rows.map((r) => '<tr>' + r.map((x, i) => '<td' + (i ? ' class="meaning"' : '') + '>' + x + '</td>').join('') + '</tr>').join('') + '</tbody></table>';

export const reference: string = [
  '<h3>Para que serve</h3><p>Uma <b>VPN</b> (rede privada virtual) cria um caminho protegido sobre uma rede não confiável. O simulador mostra duas soluções da camada de rede: o <b>IPsec</b>, com o IKEv2 para as chaves e o ESP para os dados, e o <b>WireGuard</b>.</p>',
  '<h3>Fontes conferidas</h3><ul>' +
    '<li><b>RFC 7296</b> (IKEv2, Internet Standard): seções 1.2 (trocas iniciais), 1.3.3 (renovação), 1.4.1 (Delete), 2.1 (retransmissão), 2.4 (atividade), 2.6 (cookie), 2.7 (propostas), 2.8 (renovação), 2.9 (Traffic Selectors), 2.21.2 (erros), 2.23 (NAT) e 3 (formatos). Atualizada pelas RFCs 7427, 7670, 8247, 8983, 9370 e 9827; nenhuma muda o que é mostrado aqui.</li>' +
    '<li><b>RFC 4301</b> (arquitetura e SAs), <b>RFC 4303</b> (ESP), <b>RFC 4106</b> (AES-GCM no ESP), <b>RFC 5282</b> (AES-GCM no IKEv2) e <b>RFC 3948</b> (ESP em UDP).</li>' +
    '<li><b>RFC 8221</b> e <b>RFC 8247</b> (algoritmos exigidos e desaconselhados) e <b>RFC 9395</b> (fim do IKEv1).</li>' +
    '<li><b>WireGuard:</b> não é definido por RFC. As fontes são o artigo "WireGuard: Next Generation Kernel Network Tunnel", as páginas "Protocol &amp; Cryptography" e "Known Limitations" de wireguard.com e o código do kernel Linux. O ChaCha20-Poly1305 está na <b>RFC 8439</b>.</li></ul>',
  '<h3>Notificações do IKEv2 no simulador</h3>' + tab(['Notificação', 'Quando aparece', 'O que resta'], [
    ['NO_PROPOSAL_CHOSEN (14)', 'nenhum algoritmo em comum', 'nada'],
    ['INVALID_KE_PAYLOAD (17)', 'valor Diffie-Hellman de outro grupo', 'novo pedido com o grupo indicado'],
    ['AUTHENTICATION_FAILED (24)', 'prova de identidade inválida', 'nada'],
    ['TS_UNACCEPTABLE (38)', 'redes que não combinam', 'a IKE SA, sem Child SA'],
    ['NAT_DETECTION (16388 e 16389)', 'nas duas mensagens IKE_SA_INIT', 'indica se há NAT e de que lado'],
    ['COOKIE (16390)', 'muitas negociações abertas', 'novo pedido com o cookie'],
    ['USE_TRANSPORT_MODE (16391)', 'pedido de modo transporte', 'Child SA em modo transporte'],
    ['REKEY_SA (16393)', 'renovação de uma Child SA', 'a SA nova, e depois o Delete da antiga'],
  ]),
  '<h3>Algoritmos</h3>' + tab(['Uso', 'Situação', 'Fonte'], [
    ['ESP: AES-GCM com ICV de 16 bytes', 'MUST', 'RFC 8221'],
    ['ESP: ChaCha20-Poly1305', 'SHOULD', 'RFC 8221'],
    ['ESP: 3DES', 'SHOULD NOT', 'RFC 8221'],
    ['ESP: DES; cifra sem autenticação', 'MUST NOT', 'RFC 8221'],
    ['IKEv2: grupo 14 (MODP de 2048 bits)', 'MUST', 'RFC 8247'],
    ['IKEv2: grupo 19 (P-256)', 'SHOULD', 'RFC 8247'],
    ['IKEv2: grupos 2 e 5', 'SHOULD NOT', 'RFC 8247'],
    ['IKEv2: grupo 1', 'MUST NOT', 'RFC 8247'],
    ['IKEv1', 'descontinuado', 'RFC 9395'],
  ]),
  '<h3>Temporizadores e janelas</h3>' + tab(['Item', 'Valor', 'Fonte'], [
    ['WireGuard: renovação da sessão', '120 s; ao receber dados, 165 s (180 - 10 - 5)', 'artigo, seção 6.2; o código do kernel confirma os 165 s, e a página do protocolo traz outra conta'],
    ['WireGuard: validade máxima', '180 s', 'artigo, seção 6.1'],
    ['WireGuard: nova tentativa', '5 s, por até 90 s', 'artigo, seções 6.1 e 6.4; o acréscimo aleatório de até 333 ms não é simulado'],
    ['WireGuard: keepalive passivo', '10 s', 'artigo, seção 6.5'],
    ['ESP: janela antirrepetição', 'mínimo 32, recomendado 64', 'RFC 4303, seção 3.4.3'],
    ['NAT-keepalive', '20 s por padrão', 'RFC 3948, seção 4'],
    ['IKEv2: repetições', 'espera exponencial; ao menos uma dúzia, em vários minutos (sugestão)', 'RFC 7296, seções 2.1 e 2.4'],
  ]),
  '<h3>Riscos e defesas (nível defensivo)</h3>' + tab(['Risco', 'Efeito', 'Defesa'], [
    ['Chave pré-compartilhada curta', 'quem se passa pelo respondedor pode testar palpites', 'chave longa e aleatória, ou certificados'],
    ['Algoritmos antigos', 'proteção abaixo do esperado', 'aceitar só os recomendados nas RFCs 8221 e 8247'],
    ['Pedidos com origem forjada', 'memória e processamento gastos', 'cookie do IKEv2 e Cookie Reply do WireGuard'],
    ['Repetição ou alteração', 'pacote duplicado ou adulterado', 'janela antirrepetição e autenticação de cada pacote'],
    ['Túnel dividido', 'DNS e outros acessos fora da VPN', 'DNS pelo túnel ou cifrado; política explícita'],
    ['Endereços permitidos amplos demais', 'um par pode usar endereços alheios', 'lista mínima por par'],
    ['Computação quântica no futuro', 'tráfego gravado hoje pode ser decifrado depois', 'trocas adicionais (RFC 9370) ou chave pré-compartilhada (RFC 8784); no WireGuard, a chave pré-compartilhada opcional'],
  ]),
  '<h3>O que o simulador simplifica</h3><ul>' +
    '<li>Chaves, SPIs, índices, nonces e códigos são determinísticos e ilustrativos: não há criptografia real.</li>' +
    '<li>Um túnel por vez, sem perda de pacotes (exceto no par fora do ar) e sem colisão de renovações.</li>' +
    '<li>IKEv2 e ESP só com AES-GCM de 256 bits, exceto na proposta antiga. Sem AH, IKEv1, EAP, MOBIKE, compressão, fragmentação do IKE, ESN e preenchimento contra análise de tráfego.</li>' +
    '<li>Os tamanhos dos certificados, da assinatura e do cookie do IKEv2 são ilustrativos. Os demais vêm da soma dos campos das especificações.</li>' +
    '<li>As políticas do IPsec aparecem reduzidas a proteger, liberar ou descartar (RFC 4301, seção 4.4.1).</li>' +
    '<li>São ilustrativos: a vida de 1 h da Child SA, o limite de negociações abertas, as 6 tentativas e a espera inicial de 1 s na verificação de atividade e os atrasos da rede.</li>' +
    '<li>O MTU supõe IPv4 externo e enlace de 1500 bytes. A porta 51820 do WireGuard é configurável.</li>' +
    '<li>O campo de tamanho das mensagens conta o quadro Ethernet sem FCS. A aba Encapsulamento mostra só o pacote IP.</li>' +
    '<li>Endereços externos de documentação (RFC 5737) e internos privados (RFC 1918).</li></ul>',
].join('');
