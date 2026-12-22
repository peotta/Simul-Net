// Fundamentação do simulador de VPN, em Markdown: aparece na documentação (docs/simuladores/vpn.md e na wiki), antes de
// "Como ler os diagramas".
export const fundamentacao: string = `
### O problema que a VPN resolve

Duas redes de uma empresa, ou um notebook e a empresa, precisam conversar por uma rede que não controlam. A VPN cria um **túnel**: cada pacote é cifrado e autenticado em uma ponta e recuperado na outra. Quem está no caminho vê que há comunicação, mas não o conteúdo.

**O que você aprende com este simulador.**

- Explicar por que o IPsec separa a negociação (IKEv2) da proteção dos dados (ESP).
- Identificar, pela notificação recebida, em que ponto uma negociação falhou.
- Calcular quanto o túnel acrescenta a cada pacote e o que isso faz com a MTU.
- Descrever como o número de sequência e o código de autenticação barram cópias e alterações.
- Comparar o IPsec e o WireGuard e reconhecer o que a VPN não protege.

### Dois caminhos para o mesmo fim

\`\`\`mermaid
flowchart LR
  P["Pacote original"] --> D{"Qual solução?"}
  D -- "IPsec" --> I["IKEv2 negocia algoritmos, chaves e redes"]
  I --> E["ESP cifra e autentica"]
  D -- "WireGuard" --> W["Handshake fixo com a chave pública do par"]
  W --> T["Dados com ChaCha20-Poly1305"]
  E --> N["Internet"]
  T --> N
\`\`\`

*Esquema 1 (as duas arquiteturas).* O IPsec negocia tudo e serve a muitos arranjos. O WireGuard não negocia algoritmos e trata cada par como uma chave com uma lista de endereços.

### IKEv2: quatro mensagens

\`\`\`mermaid
sequenceDiagram
  autonumber
  participant A as GW-A
  participant B as GW-B
  A->>B: IKE_SA_INIT: algoritmos, Diffie-Hellman, nonce
  B->>A: IKE_SA_INIT: escolha, Diffie-Hellman, nonce
  Note over A,B: chaves da IKE SA
  A->>B: IKE_AUTH cifrado: identidade, prova, Child SA
  B->>A: IKE_AUTH cifrado: identidade, prova, aceite
  Note over A,B: Child SA pronta para o ESP
\`\`\`

*Esquema 2 (as trocas iniciais, RFC 7296, seção 1.2).* As duas primeiras mensagens vão em claro e criam as chaves. As identidades só aparecem depois, cifradas.

Uma **associação de segurança** (SA) reúne a chave, os algoritmos e os contadores de **um sentido** da comunicação. Por isso, a Child SA é um par. O número que a identifica no pacote, o **SPI**, é escolhido por quem recebe.

### WireGuard: duas mensagens

\`\`\`mermaid
sequenceDiagram
  autonumber
  participant A as Iniciador
  participant B as Respondedor
  A->>B: Initiation: chave efêmera, chave estática cifrada, instante
  B->>A: Response: chave efêmera
  A->>B: primeiro pacote de dados
  Note over B: chaves confirmadas, já pode enviar
  B->>A: dados
\`\`\`

*Esquema 3 (o handshake do WireGuard, artigo oficial, seção 5.4).* A primeira mensagem já autentica o iniciador. Mensagens que não se autenticam não recebem resposta.

### O caminho de um pacote recebido no ESP

\`\`\`mermaid
flowchart TD
  R["Pacote ESP chega"] --> S{"O SPI tem SA?"}
  S -- "não" --> X["Descarta"]
  S -- "sim" --> J{"Número inédito e dentro da janela?"}
  J -- "não" --> X
  J -- "sim" --> V{"O ICV confere?"}
  V -- "não" --> X
  V -- "sim" --> U["Atualiza a janela e decifra"]
  U --> F["Encaminha o pacote original"]
\`\`\`

*Esquema 4 (verificações na entrada, RFC 4303, seção 3.4).* A janela só é atualizada depois da autenticação. Do contrário, um pacote falso com número alto bloquearia o tráfego legítimo.

### O que a VPN não faz

- **Não esconde a comunicação:** os endereços externos, os tamanhos e os horários continuam visíveis.
- **Não protege depois do gateway:** no túnel total, o tráfego para a Internet sai decifrado do outro lado.
- **Não torna o par confiável:** um equipamento comprometido usa o túnel com a mesma permissão de sempre.

### O que cada modo e aba do simulador mostram

- **Modos:** *IKEv2*, *ESP*, *WireGuard* e *Operação*.
- **Aba Encapsulamento:** as partes do último pacote que entrou no túnel, com os bytes e o que fica visível.
- **Aba Associações:** as SAs ou sessões criadas e apagadas e, no WireGuard, a tabela de pares.
- **Aba Antirrepetição:** cada decisão da janela do receptor, no modo ESP.
- **Aba Comparação:** IPsec e WireGuard lado a lado.

### Limites do modelo e do diagrama

- Valores criptográficos ilustrativos, sem criptografia real.
- Sem IKEv1, AH, EAP, MOBIKE, fragmentação do IKE e trocas de chaves pós-quânticas.
- O WireGuard não é definido por RFC: o simulador segue o artigo e o código do projeto.
- Os cenários de risco ficam no nível defensivo: aviso, efeito e defesa.
`;
