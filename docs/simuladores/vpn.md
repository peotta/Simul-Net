# VPN (IPsec e WireGuard)

Túneis cifrados sobre redes não confiáveis: a negociação do IKEv2, a proteção dos dados com ESP, o handshake e a tabela de pares do WireGuard e a comparação entre as duas soluções, com as falhas mais comuns.

- **Categoria:** Protocolos de rede seguros
- **Motor:** nativo (TypeScript puro, apresentado pela bancada genérica)
- **Código-fonte:** `src/sims/vpn/`
- **RFCs e padrões:** [RFC 7296](https://www.rfc-editor.org/rfc/rfc7296) (IKEv2), [RFC 4301](https://www.rfc-editor.org/rfc/rfc4301) (arquitetura do IPsec), [RFC 4303](https://www.rfc-editor.org/rfc/rfc4303) (ESP), [RFC 4106](https://www.rfc-editor.org/rfc/rfc4106) (AES-GCM no ESP), [RFC 3948](https://www.rfc-editor.org/rfc/rfc3948) (ESP em UDP), [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) (algoritmos do ESP), [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) (algoritmos do IKEv2), [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395) (fim do IKEv1)
- **Tópicos:** IKEv2: IKE_SA_INIT, IKE_AUTH e Child SA; Falhas de proposta, grupo, autenticação e redes; ESP em modo túnel e transporte; Antirrepetição, ICV e troca de chaves; NAT-T: IKE e ESP em UDP 4500; WireGuard: handshake, pares e endereços permitidos; Cookies contra pedidos forjados; Túnel total e dividido, MTU e par fora do ar

## 1. Modos

| Modo | Cenário inicial | Cenários |
| --- | --- | --- |
| IKEv2 | Túnel estabelecido em quatro mensagens | 6.1.1 a 6.1.6 |
| ESP | Modo túnel: o pacote inteiro | 6.2.1 a 6.2.6 |
| WireGuard | Handshake em duas mensagens | 6.3.1 a 6.3.6 |
| Operação | O mesmo ping nos dois túneis | 6.4.1 a 6.4.6 |

## 2. Fundamentação

### 2.1 O problema que a VPN resolve

Duas redes de uma empresa, ou um notebook e a empresa, precisam conversar por uma rede que não controlam. A VPN cria um **túnel**: cada pacote é cifrado e autenticado em uma ponta e recuperado na outra. Quem está no caminho vê que há comunicação, mas não o conteúdo.

**O que você aprende com este simulador.**

- Explicar por que o IPsec separa a negociação (IKEv2) da proteção dos dados (ESP).
- Identificar, pela notificação recebida, em que ponto uma negociação falhou.
- Calcular quanto o túnel acrescenta a cada pacote e o que isso faz com a MTU.
- Descrever como o número de sequência e o código de autenticação barram cópias e alterações.
- Comparar o IPsec e o WireGuard e reconhecer o que a VPN não protege.

### 2.2 Dois caminhos para o mesmo fim

```mermaid
flowchart LR
  P["Pacote original"] --> D{"Qual solução?"}
  D -- "IPsec" --> I["IKEv2 negocia algoritmos, chaves e redes"]
  I --> E["ESP cifra e autentica"]
  D -- "WireGuard" --> W["Handshake fixo com a chave pública do par"]
  W --> T["Dados com ChaCha20-Poly1305"]
  E --> N["Internet"]
  T --> N
```

*Esquema 1 (as duas arquiteturas).* O IPsec negocia tudo e serve a muitos arranjos. O WireGuard não negocia algoritmos e trata cada par como uma chave com uma lista de endereços.

### 2.3 IKEv2: quatro mensagens

```mermaid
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
```

*Esquema 2 (as trocas iniciais, [RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 1.2).* As duas primeiras mensagens vão em claro e criam as chaves. As identidades só aparecem depois, cifradas.

Uma **associação de segurança** (SA) reúne a chave, os algoritmos e os contadores de **um sentido** da comunicação. Por isso, a Child SA é um par. O número que a identifica no pacote, o **SPI**, é escolhido por quem recebe.

### 2.4 WireGuard: duas mensagens

```mermaid
sequenceDiagram
  autonumber
  participant A as Iniciador
  participant B as Respondedor
  A->>B: Initiation: chave efêmera, chave estática cifrada, instante
  B->>A: Response: chave efêmera
  A->>B: primeiro pacote de dados
  Note over B: chaves confirmadas, já pode enviar
  B->>A: dados
```

*Esquema 3 (o handshake do WireGuard, artigo oficial, seção 5.4).* A primeira mensagem já autentica o iniciador. Mensagens que não se autenticam não recebem resposta.

### 2.5 O caminho de um pacote recebido no ESP

```mermaid
flowchart TD
  R["Pacote ESP chega"] --> S{"O SPI tem SA?"}
  S -- "não" --> X["Descarta"]
  S -- "sim" --> J{"Número inédito e dentro da janela?"}
  J -- "não" --> X
  J -- "sim" --> V{"O ICV confere?"}
  V -- "não" --> X
  V -- "sim" --> U["Atualiza a janela e decifra"]
  U --> F["Encaminha o pacote original"]
```

*Esquema 4 (verificações na entrada, [RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.4).* A janela só é atualizada depois da autenticação. Do contrário, um pacote falso com número alto bloquearia o tráfego legítimo.

### 2.6 O que a VPN não faz

- **Não esconde a comunicação:** os endereços externos, os tamanhos e os horários continuam visíveis.
- **Não protege depois do gateway:** no túnel total, o tráfego para a Internet sai decifrado do outro lado.
- **Não torna o par confiável:** um equipamento comprometido usa o túnel com a mesma permissão de sempre.

### 2.7 O que cada modo e aba do simulador mostram

- **Modos:** *IKEv2*, *ESP*, *WireGuard* e *Operação*.
- **Aba Encapsulamento:** as partes do último pacote que entrou no túnel, com os bytes e o que fica visível.
- **Aba Associações:** as SAs ou sessões criadas e apagadas e, no WireGuard, a tabela de pares.
- **Aba Antirrepetição:** cada decisão da janela do receptor, no modo ESP.
- **Aba Comparação:** IPsec e WireGuard lado a lado.

### 2.8 Limites do modelo e do diagrama

- Valores criptográficos ilustrativos, sem criptografia real.
- Sem IKEv1, AH, EAP, MOBIKE, fragmentação do IKE e trocas de chaves pós-quânticas.
- O WireGuard não é definido por RFC: o simulador segue o artigo e o código do projeto.
- Os cenários de risco ficam no nível defensivo: aviso, efeito e defesa.

## 3. Como ler os diagramas

Este documento usa até dois tipos de diagrama. Cada figura traz uma legenda com o tipo, o que mostra e a que modo ou cenário se refere.

| Tipo | O que é | Vale para | Equivale, no simulador, a |
| --- | --- | --- | --- |
| A, topologia | Os elementos da rede e os enlaces que os ligam. É estático. | Um modo inteiro | A visão "Topologia" do painel principal |
| B, sequência | As mensagens na ordem do tempo, entre os participantes. É dinâmico. | Um único cenário, com a configuração indicada | Ao diagrama de sequência e à aba Captura |

### 3.1 Legenda dos diagramas

**Tipo A (topologia)**

- Retângulo: host (computador ou servidor final).
- Hexágono: switch.
- Retângulo arredondado: roteador, ou dispositivo que encaminha ou traduz.
- Estádio (cantos bem arredondados): servidor ou rede externa.
- Retângulo vermelho: atacante (quando existe no modo).
- Linha contínua: enlace. Linha tracejada: enlace alternativo, forjado ou caído, ou ainda relação de peering (no BGP), conforme o rótulo e o cenário.
- O Mermaid posiciona os elementos automaticamente: o layout difere do simulador, as ligações não.

**Tipo B (sequência)**

- Cada coluna é um participante (cliente, servidor, roteador ou outro). O tempo corre de cima para baixo.
- Seta cheia: mensagem enviada. Seta com X: mensagem perdida.
- `[cifrado]` no início do rótulo: a mensagem viaja cifrada.
- Faixa horizontal com texto: início de uma fase do cenário.
- A ordem é a da aba Captura; os intervalos de tempo não são desenhados em escala.

### 3.2 Lista de figuras

**Tipo A (topologia)**

- [Figura 6.1](#61-modo-ikev2): topologia do modo "IKEv2"
- [Figura 6.2a](#62-modo-esp): topologia do modo "ESP", variante a
- [Figura 6.2c](#622-modo-transporte-só-o-conteúdo): topologia do modo "ESP", variante c
- [Figura 6.2b](#625-nat-no-caminho-udp-4500): topologia do modo "ESP", variante b
- [Figura 6.3a](#63-modo-wireguard): topologia do modo "WireGuard", variante a
- [Figura 6.3b](#632-o-destino-escolhe-o-par): topologia do modo "WireGuard", variante b
- [Figura 6.3d](#634-silêncio-para-desconhecidos): topologia do modo "WireGuard", variante d
- [Figura 6.3c](#635-o-notebook-muda-de-rede): topologia do modo "WireGuard", variante c
- [Figura 6.4a](#64-modo-operação): topologia do modo "Operação", variante a
- [Figura 6.4c](#641-o-mesmo-ping-nos-dois-túneis): topologia do modo "Operação", variante c
- [Figura 6.4b](#643-túnel-total-tudo-pelo-gateway): topologia do modo "Operação", variante b
- [Figura 6.4d](#645-par-fora-do-ar-ipsec): topologia do modo "Operação", variante d

**Tipo B (sequência)**

- [Figura 6.1.1](#611-túnel-estabelecido-em-quatro-mensagens): sequência de "Túnel estabelecido em quatro mensagens"
- [Figura 6.1.2](#612-grupo-diffie-hellman-recusado): sequência de "Grupo Diffie-Hellman recusado"
- [Figura 6.1.3](#613-nenhum-algoritmo-em-comum): sequência de "Nenhum algoritmo em comum"
- [Figura 6.1.4](#614-falha-de-autenticação): sequência de "Falha de autenticação"
- [Figura 6.1.5](#615-redes-que-não-combinam): sequência de "Redes que não combinam"
- [Figura 6.1.6](#616-cookie-contra-pedidos-forjados): sequência de "Cookie contra pedidos forjados"
- [Figura 6.2.1](#621-modo-túnel-o-pacote-inteiro): sequência de "Modo túnel: o pacote inteiro"
- [Figura 6.2.2](#622-modo-transporte-só-o-conteúdo): sequência de "Modo transporte: só o conteúdo"
- [Figura 6.2.3](#623-pacote-repetido-por-um-terceiro): sequência de "Pacote repetido por um terceiro"
- [Figura 6.2.4](#624-pacote-alterado-no-caminho): sequência de "Pacote alterado no caminho"
- [Figura 6.2.5](#625-nat-no-caminho-udp-4500): sequência de "NAT no caminho: UDP 4500"
- [Figura 6.2.6](#626-troca-de-chaves-sem-interrupção): sequência de "Troca de chaves sem interrupção"
- [Figura 6.3.1](#631-handshake-em-duas-mensagens): sequência de "Handshake em duas mensagens"
- [Figura 6.3.2](#632-o-destino-escolhe-o-par): sequência de "O destino escolhe o par"
- [Figura 6.3.3](#633-origem-interna-que-não-é-do-par): sequência de "Origem interna que não é do par"
- [Figura 6.3.4](#634-silêncio-para-desconhecidos): sequência de "Silêncio para desconhecidos"
- [Figura 6.3.5](#635-o-notebook-muda-de-rede): sequência de "O notebook muda de rede"
- [Figura 6.3.6](#636-respondedor-sob-carga): sequência de "Respondedor sob carga"
- [Figura 6.4.1](#641-o-mesmo-ping-nos-dois-túneis): sequência de "O mesmo ping nos dois túneis"
- [Figura 6.4.2](#642-túnel-dividido-o-dns-fica-de-fora): sequência de "Túnel dividido: o DNS fica de fora"
- [Figura 6.4.3](#643-túnel-total-tudo-pelo-gateway): sequência de "Túnel total: tudo pelo gateway"
- [Figura 6.4.4](#644-pacote-grande-demais-para-o-túnel): sequência de "Pacote grande demais para o túnel"
- [Figura 6.4.5](#645-par-fora-do-ar-ipsec): sequência de "Par fora do ar: IPsec"
- [Figura 6.4.6](#646-par-fora-do-ar-wireguard): sequência de "Par fora do ar: WireGuard"

## 4. Abas da bancada

Cenário, Captura, Mensagem, Encapsulamento, Associações, Antirrepetição (modos: ESP), Comparação, Experimento, Referência e Log.

## 5. Configurações (campos do painel)

### 5.1 IKEv2

- **O que acontece**. Valores: Túnel estabelecido; Grupo Diffie-Hellman recusado; Nenhum algoritmo em comum; Falha de autenticação; Redes que não combinam; Muitas negociações abertas. Padrão: Túnel estabelecido. Modos: IKEv2.
  - O IKEv2 cria as associações de segurança (SAs) que o ESP usa.
  - **Túnel estabelecido:** IKE_SA_INIT e IKE_AUTH, quatro mensagens ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 1.2).
  - **Grupo recusado:** o iniciador adivinhou o grupo errado e repete o pedido (seção 1.2).
  - **Nenhum algoritmo em comum:** NO_PROPOSAL_CHOSEN, e nada é criado (seção 2.7).
  - **Falha de autenticação:** a chave ou o certificado não confere (seção 2.21.2).
  - **Redes que não combinam:** autentica, mas não cria a Child SA (seção 2.9).
  - **Muitas negociações abertas:** nível defensivo. O respondedor exige um cookie antes de guardar estado (seção 2.6).
- **Autenticação dos gateways**. Valores: Chave pré-compartilhada; Certificado. Padrão: Chave pré-compartilhada. Modos: IKEv2.
  - Como cada gateway prova quem é no IKE_AUTH.
  - **Chave pré-compartilhada:** simples, mas a mesma nos dois lados; precisa ser longa e aleatória.
  - **Certificado:** cada gateway tem a própria chave privada, e o outro confere a cadeia até uma CA de confiança.

### 5.2 ESP

- **O que acontece**. Valores: Modo túnel; Modo transporte; Pacote repetido por um terceiro; Pacote alterado no caminho; NAT no caminho; Troca de chaves. Padrão: Modo túnel. Modos: ESP.
  - O ESP cifra e autentica cada pacote ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303)).
  - **Túnel e transporte:** o pacote inteiro ou só o conteúdo vai cifrado (seção 3.1).
  - **Repetido e alterado:** nível defensivo. A janela antirrepetição e o ICV descartam o pacote (seções 3.4.3 e 3.4.4).
  - **NAT no caminho:** o IKE detecta o NAT e o ESP passa a viajar em UDP 4500 ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.23).
  - **Troca de chaves:** CREATE_CHILD_SA cria a SA nova antes de apagar a antiga (seções 1.3.3 e 2.8).
- **Tamanho do pacote IP original**. Valores: 84 bytes (ping padrão); 576 bytes; 1400 bytes. Padrão: 84 bytes (ping padrão). Modos: ESP.
  - Bytes do pacote IPv4 antes do túnel.
  - O acréscimo do ESP é quase constante: pesa muito em pacotes pequenos e pouco nos grandes. Veja a aba Encapsulamento.

### 5.3 WireGuard

- **O que acontece**. Valores: Handshake e primeiro ping; O destino escolhe o par; Origem interna não permitida; Tentativas de um desconhecido; O notebook muda de rede; Respondedor sob carga. Padrão: Handshake e primeiro ping. Modos: WireGuard.
  - Cada par é uma chave pública com uma lista de endereços permitidos (artigo oficial, seção 2).
  - **Handshake:** duas mensagens, sem negociação de algoritmos (seção 5.4).
  - **Destino e origem:** a mesma tabela escolhe o par na saída e confere a origem na entrada (seção 3).
  - **Desconhecido:** nível defensivo. Sem autenticação, não há resposta (seção 5.1).
  - **Mudança de rede:** o endereço externo do par segue o último pacote autêntico (seção 2.1).
  - **Sob carga:** nível defensivo. O Cookie Reply exige prova do endereço de origem (seção 5.3).

### 5.4 Operação

- **O que acontece**. Valores: O mesmo ping nos dois túneis; Túnel total ou dividido; Pacote grande demais; Par fora do ar. Padrão: O mesmo ping nos dois túneis. Modos: Operação.
  - Situações do dia a dia de uma VPN.
  - **O mesmo ping:** compara mensagens e bytes do IPsec e do WireGuard.
  - **Total ou dividido:** o que passa pela VPN e o que sai direto.
  - **Pacote grande demais:** o cabeçalho do túnel reduz a MTU útil.
  - **Par fora do ar:** como cada protocolo descobre que o outro lado caiu.
- **Protocolo do túnel**. Valores: IPsec (IKEv2 e ESP); WireGuard. Padrão: IPsec (IKEv2 e ESP). Modos: Operação.
  - Vale para os eventos, exceto o do mesmo ping, que usa os dois.
  - Troque o protocolo e compare a MTU, os temporizadores e o tamanho dos pacotes.
- **Tráfego que entra no túnel**. Valores: Só a rede da empresa (dividido); Tudo (total). Padrão: Só a rede da empresa (dividido). Modos: Operação.
  - Vale para o evento do túnel total ou dividido.
  - **Dividido:** economiza banda do gateway, mas o resto do tráfego, inclusive o DNS, segue sem a VPN.
  - **Total:** tudo passa pelo gateway, que vira o ponto de saída, de controle e de falha.

## 6. Cenários

### 6.1 Modo: IKEv2

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_att["Terceiro<br/>fora do controle da VPN"]
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
  n_att -. "Internet" .- n_gwb
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.1 (Tipo A, topologia).* Elementos do modo "IKEv2": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24); Terceiro (fora do controle da VPN). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para todos os cenários do modo (6.1.1 a 6.1.6).

> **Grupo:** Estabelecer o túnel

O IKEv2 cria primeiro a IKE SA, que protege o controle, e depois a Child SA, que protege os dados ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 1.2).

#### 6.1.1 Túnel estabelecido em quatro mensagens

*Quatro mensagens criam duas camadas de SA.*

**Configuração aplicada:** O que acontece = ok; Autenticação dos gateways = psk

O PC-A envia um ping à rede B. O GW-A ainda não tem túnel e inicia o **IKEv2**: duas mensagens IKE_SA_INIT criam as chaves e duas IKE_AUTH provam as identidades e criam a **Child SA**. O ping então segue dentro do ESP.

**Conceito.** O IKE_SA_INIT faz a troca Diffie-Hellman em claro e gera as chaves da IKE SA ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seções 1.2 e 2.14). O IKE_AUTH, já cifrado, prova as identidades e, na mesma mensagem, negocia a primeira Child SA: os algoritmos do ESP, os SPIs e as redes protegidas. As SAs têm sentido único, por isso a Child SA é um par, e cada SPI é escolhido por quem vai receber ([RFC 4301](https://www.rfc-editor.org/rfc/rfc4301), seção 4.1).

**O que observar**

- As identidades só aparecem no IKE_AUTH, dentro da cifra.
- O SPI do respondedor é zero no primeiro pedido.
- O GW-A envia com o SPI que o GW-B escolheu, e vice-versa.
- Com certificado, o IKE_AUTH cresce centenas de bytes.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego interessante
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_srv: IKE_AUTH
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH (resposta)
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.1.1 (Tipo B, sequência).* Mensagens do cenário "Túnel estabelecido em quatro mensagens", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 5 fases; 4 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH (pedido) | identidade, prova e proposta da Child SA, cifradas | GW-A para GW-B |
| IKE_AUTH (resposta) | identidade, prova e aceite da Child SA | GW-B para GW-A |
| ESP seq 1 | o pacote protegido, com o SPI de quem recebe | nos dois sentidos |

**Por que importa.** É a base de quase toda VPN IPsec atual. O IKEv1 foi descontinuado pela [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395).

#### 6.1.2 Grupo Diffie-Hellman recusado

*O iniciador precisa adivinhar o grupo.*

**Configuração aplicada:** O que acontece = grupo; Autenticação dos gateways = psk

O GW-A aceita os grupos 14 e 19, mas envia o valor do 14. O GW-B prefere o 19 e responde **INVALID_KE_PAYLOAD**. O GW-A repete o pedido com o grupo certo.

**Conceito.** O valor Diffie-Hellman vai na primeira mensagem, antes de o iniciador saber qual grupo será escolhido. Se errar, o respondedor indica o grupo em INVALID_KE_PAYLOAD ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 1.2). O iniciador repete o pedido com o grupo indicado e com todas as propostas originais, porque a recusa não é autenticada: um atacante poderia usá-la para forçar uma escolha mais fraca.

**O que observar**

- A lista de propostas é idêntica nos dois pedidos.
- O Message ID continua 0.
- O valor público do grupo 14 tem 256 bytes; o do 19, 64.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego interessante
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT: INVALID_KE_PAYLOAD
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_srv: IKE_AUTH
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH (resposta)
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.1.2 (Tipo B, sequência).* Mensagens do cenário "Grupo Diffie-Hellman recusado", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 12 mensagens, numeradas de 1 a 12 na ordem da comunicação (em 5 fases; 4 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | grupos 14 e 19 aceitos, valor do 14 | GW-A para GW-B |
| INVALID_KE_PAYLOAD | use o grupo 19 | GW-B para GW-A |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH (pedido) | identidade, prova e proposta da Child SA, cifradas | GW-A para GW-B |
| IKE_AUTH (resposta) | identidade, prova e aceite da Child SA | GW-B para GW-A |

**Por que importa.** Custa uma ida e volta a mais, não uma falha. Alinhar a ordem dos grupos nos dois lados elimina o atraso.

> **Grupo:** Negociação que falha

Cada falha acontece em um ponto diferente da negociação, e a notificação recebida diz qual foi.

#### 6.1.3 Nenhum algoritmo em comum

*Sem algoritmo comum, não há túnel.*

**Configuração aplicada:** O que acontece = proposta; Autenticação dos gateways = psk

O GW-A só oferece 3DES, SHA-1 e grupo 2. O GW-B não aceita nenhum e responde **NO_PROPOSAL_CHOSEN**. Nada é criado.

**Conceito.** O respondedor precisa aceitar uma proposta inteira. O GW-A só tem 3DES, SHA-1 e grupo 2, e o GW-B responde NO_PROPOSAL_CHOSEN ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.7). O grupo 2 é SHOULD NOT na [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247), e o 3DES é SHOULD NOT para o ESP na [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221).

**O que observar**

- A recusa vai em claro: ainda não há chaves.
- Nenhuma SA aparece na aba Associações.
- O pacote do PC-A é descartado.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego interessante
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT: NO_PROPOSAL_CHOSEN
```

*Figura 6.1.3 (Tipo B, sequência).* Mensagens do cenário "Nenhum algoritmo em comum", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 3 mensagens, numeradas de 1 a 3 na ordem da comunicação (em 3 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | só algoritmos antigos | GW-A para GW-B |
| NO_PROPOSAL_CHOSEN | nenhuma proposta aceita | GW-B para GW-A |

**Por que importa.** É comum ao ligar um equipamento antigo a um novo. A solução é atualizar o antigo, não reativar algoritmos fracos.

#### 6.1.4 Falha de autenticação

*A cifra funciona, a identidade não.*

**Configuração aplicada:** O que acontece = auth; Autenticação dos gateways = psk

Os algoritmos combinam, mas a chave pré-compartilhada é diferente. O GW-B responde **AUTHENTICATION_FAILED**, já dentro da cifra, e nenhuma SA é criada.

**Conceito.** Depois do IKE_SA_INIT, os dois lados têm chaves, mas não sabem com quem falam. O IKE_AUTH prova a identidade com a chave pré-compartilhada ou com o certificado. Se a prova não confere, a resposta traz só AUTHENTICATION_FAILED ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.21.2).

**O que observar**

- A notificação vai cifrada.
- Ela não diz se o erro é da chave, da identidade ou do certificado.
- Troque a autenticação para certificado e veja a CA desconhecida.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego interessante
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_srv: IKE_AUTH
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH: AUTHENTICATION_FAILED
```

*Figura 6.1.4 (Tipo B, sequência).* Mensagens do cenário "Falha de autenticação", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 5 mensagens, numeradas de 1 a 5 na ordem da comunicação (em 4 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH (pedido) | prova feita com a chave errada | GW-A para GW-B |
| AUTHENTICATION_FAILED | recusa sem detalhes | GW-B para GW-A |

**Por que importa.** O motivo exato fica no log do respondedor. É lá que se investiga, não no lado que iniciou.

#### 6.1.5 Redes que não combinam

*Autenticado, mas sem caminho para os dados.*

**Configuração aplicada:** O que acontece = ts; Autenticação dos gateways = psk

A rede remota foi digitada errada no GW-A. A autenticação dá certo, mas o GW-B responde **TS_UNACCEPTABLE**: existe a IKE SA e não existe a Child SA. O túnel parece ativo e nenhum dado passa.

**Conceito.** Os Traffic Selectors dizem quais endereços a Child SA protege. O respondedor pode reduzi-los, mas, se nada for aceitável, responde TS_UNACCEPTABLE ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.9). A autenticação continua válida: a IKE SA é criada mesmo assim (seção 1.2).

**O que observar**

- A resposta traz a identidade e a prova do GW-B junto com a recusa.
- A aba Associações mostra a IKE SA e nenhuma SA do ESP.
- O estado do túnel engana quem olha só o IKE.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego interessante
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_srv: IKE_AUTH
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH: TS_UNACCEPTABLE
```

*Figura 6.1.5 (Tipo B, sequência).* Mensagens do cenário "Redes que não combinam", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 5 mensagens, numeradas de 1 a 5 na ordem da comunicação (em 4 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH (pedido) | redes 10.1.0.0/24 e 10.9.0.0/24 | GW-A para GW-B |
| TS_UNACCEPTABLE | autenticado, sem Child SA | GW-B para GW-A |

**Por que importa.** Um erro de digitação na rede remota é das causas mais comuns de "o túnel sobe e nada passa".

> **Grupo:** Proteção contra excesso de pedidos

O cookie evita guardar estado para quem não recebe pacotes no endereço que declara ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.6). Nível defensivo: aviso, efeito e defesa.

#### 6.1.6 Cookie contra pedidos forjados

*O respondedor não guarda nada até ter prova.*

**Configuração aplicada:** O que acontece = cookie; Autenticação dos gateways = psk

Pedidos com origem forjada abrem negociações que nunca terminam. O GW-B passa a exigir um **cookie**, sem guardar estado. Só o GW-A, que recebe no próprio endereço, consegue devolvê-lo.

**Conceito.** Cada IKE_SA_INIT custa memória e um cálculo Diffie-Hellman. Com muitas negociações abertas, o respondedor devolve só um cookie, calculado do nonce, do endereço e do SPI do pedido com um segredo próprio ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.6). Ao receber o pedido de volta com o cookie, ele o recalcula e confere, sem ter guardado estado.

**O que observar**

- O cookie é a primeira carga do novo pedido, e as outras não mudam.
- O SPI do respondedor segue zero até o cookie conferir.
- Os pedidos forjados param aí: ninguém recebe o cookie no endereço inventado.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  participant n_att as Terceiro<br/>fora do controle da VPN
  Note over n_pca,n_att: Tráfego interessante
  n_att ->> n_gwb: IKE_SA_INIT (origem forjada)
  n_att ->> n_gwb: IKE_SA_INIT (origem forjada)
  n_att ->> n_gwb: IKE_SA_INIT (origem forjada)
  n_att ->> n_gwb: IKE_SA_INIT (origem forjada)
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_att: IKE_SA_INIT
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT: COOKIE
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido com COOKIE)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_att: IKE_AUTH
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH (resposta)
  Note over n_pca,n_att: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.1.6 (Tipo B, sequência).* Mensagens do cenário "Cookie contra pedidos forjados", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B, Terceiro: 16 mensagens, numeradas de 1 a 16 na ordem da comunicação (em 5 fases; 4 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "IKEv2", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (origem forjada) | pedidos que não terminam | Terceiro para GW-B |
| COOKIE | repita com este valor | GW-B para GW-A |
| IKE_SA_INIT (pedido com COOKIE) | prova que recebe no endereço | GW-A para GW-B |
| IKE_AUTH (pedido) | identidade, prova e proposta da Child SA, cifradas | GW-A para GW-B |
| IKE_AUTH (resposta) | identidade, prova e aceite da Child SA | GW-B para GW-A |

**Por que importa.** Protege contra origem forjada, não contra muitos equipamentos reais. Para esse caso, a [RFC 8019](https://www.rfc-editor.org/rfc/rfc8019) traz medidas adicionais.

### 6.2 Modo: ESP

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_att["Terceiro<br/>fora do controle da VPN"]
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
  n_gwa -. "no caminho" .- n_att
  n_att -. "Internet" .- n_gwb
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.2a (Tipo A, topologia).* Elementos do modo "ESP": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); Terceiro (fora do controle da VPN); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.2.1; 6.2.3 e 6.2.4; 6.2.6).

> **Grupo:** Modos do ESP

O modo decide o que vai dentro da cifra: o pacote inteiro ou só o conteúdo ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.1).

#### 6.2.1 Modo túnel: o pacote inteiro

*Pacote dentro de pacote.*

**Configuração aplicada:** O que acontece = tunel; Tamanho do pacote IP original = 84

O GW-A cifra o **pacote IP inteiro** e põe outro cabeçalho IP na frente. Na Internet aparecem só os endereços dos gateways.

**Conceito.** No modo túnel, o ESP cifra o pacote IP inteiro, e um cabeçalho IP novo leva os endereços dos gateways ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.1.2). O receptor usa o SPI para achar a SA, confere o número de sequência e o ICV, decifra e encaminha o pacote original.

**O que observar**

- O ping de 84 bytes vira um pacote IP de 140.
- O Next Header 4 indica um pacote IPv4 dentro.
- Aumente o tamanho e veja o peso do cabeçalho diminuir.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Dados no túnel
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.2.1 (Tipo B, sequência).* Mensagens do cenário "Modo túnel: o pacote inteiro", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 6 mensagens, numeradas de 1 a 6 na ordem da comunicação (em 2 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ESP seq 1 | o pacote protegido, com o SPI de quem recebe | nos dois sentidos |

**Por que importa.** É o modo das VPNs entre redes: os PCs não precisam saber que o túnel existe.

#### 6.2.2 Modo transporte: só o conteúdo

*Menos bytes, mais exposição.*

**Configuração aplicada:** O que acontece = transporte; Tamanho do pacote IP original = 84

Dois hosts falam direto. O cabeçalho IP original continua na frente, e só o **conteúdo** vai cifrado: 20 bytes a menos, com os endereços reais à vista.

**Conceito.** No modo transporte, o cabeçalho ESP entra depois do cabeçalho IP original, e só o conteúdo é cifrado ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.1.1). Serve quando as pontas do IPsec são os próprios hosts. No IKEv2, é pedido com a notificação USE_TRANSPORT_MODE ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 1.3.1).

**O que observar**

- O ping de 84 bytes vira um pacote de 120, e não de 140.
- Os endereços dos hosts ficam visíveis.
- O Next Header 1 indica ICMP, e não IPv4.

```mermaid
flowchart LR
  n_gwa["Host A<br/>fala direto com o Host B"]
  n_gwb["Host B<br/>fala direto com o Host A"]
  n_gwa -- "Internet" --- n_gwb
```

*Figura 6.2c (Tipo A, topologia).* Elementos do modo "ESP": Host A (fala direto com o Host B); Host B (fala direto com o Host A). Vale para os cenários (6.2.2).

```mermaid
sequenceDiagram
  autonumber
  participant n_gwa as Host A<br/>fala direto com o Host B
  participant n_gwb as Host B<br/>fala direto com o Host A
  Note over n_gwa,n_gwb: Dados em modo transporte
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
```

*Figura 6.2.2 (Tipo B, sequência).* Mensagens do cenário "Modo transporte: só o conteúdo", na ordem do tempo, entre Host A, Host B: 2 mensagens, numeradas de 1 a 2 na ordem da comunicação (em 2 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ESP seq 1 | o pacote protegido, com o SPI de quem recebe | nos dois sentidos |

**Por que importa.** É usado entre servidores e para proteger outro túnel, como o GRE.

> **Grupo:** Pacotes que não devem passar

O número de sequência e o ICV permitem recusar cópias e alterações ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seções 3.4.3 e 3.4.4). Nível defensivo: aviso, efeito e defesa.

#### 6.2.3 Pacote repetido por um terceiro

*Cópia autêntica também é recusada.*

**Configuração aplicada:** O que acontece = repetido; Tamanho do pacote IP original = 84

Um terceiro reenvia uma cópia exata do pacote 2. O ICV confere, mas o número já foi recebido: a **janela antirrepetição** descarta. Antes, o pacote 3 chegou depois do 4 e foi aceito.

**Conceito.** O receptor mantém uma janela com os números já aceitos: no mínimo 32 e, por padrão recomendado, 64 ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.4.3). Dentro dela, a ordem não importa, mas a repetição é descartada. O que está à esquerda da janela é descartado por ser antigo demais.

**O que observar**

- O 3 chega depois do 4 e é aceito.
- A cópia do 2 tem o mesmo ICV do original.
- O descarte acontece antes da decifração.
- A aba Antirrepetição mostra cada decisão.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_att as Terceiro<br/>fora do controle da VPN
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 2
  n_gwb ->> n_srv: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 3
  n_gwa ->> n_gwb: [cifrado] ESP seq 4
  n_gwb ->> n_srv: ICMP Echo Request
  n_gwb ->> n_srv: ICMP Echo Request
  Note over n_pca,n_srv: Repetição por um terceiro
  n_att ->> n_gwb: [cifrado] ESP seq 2 (cópia)
```

*Figura 6.2.3 (Tipo B, sequência).* Mensagens do cenário "Pacote repetido por um terceiro", na ordem do tempo, entre PC-A, GW-A, Terceiro, GW-B, Servidor B: 9 mensagens, numeradas de 1 a 9 na ordem da comunicação (em 3 fases; 5 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ESP seq 1 a 4 | tráfego legítimo, com troca de ordem | GW-A para GW-B |
| ESP seq 2 (cópia) | reenviado por outro equipamento | Terceiro para GW-B |

**Por que importa.** Sem a janela, uma ordem cifrada poderia ser executada duas vezes por quem nem consegue lê-la.

#### 6.2.4 Pacote alterado no caminho

*A janela só anda depois do ICV.*

**Configuração aplicada:** O que acontece = alterado; Tamanho do pacote IP original = 84

Alguém troca o número de sequência de 3 para 900. O **ICV** não confere e o GW-B descarta, sem avançar a janela. O pacote 4, legítimo, continua sendo aceito.

**Conceito.** O ICV cobre o cabeçalho ESP e a parte cifrada. Quem altera um byte não consegue recalculá-lo sem a chave. A conferência do número de sequência vem antes, para descartar cópias cedo, mas a janela só é atualizada depois de o ICV conferir ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.4.3).

**O que observar**

- O número 900 passa na conferência preliminar.
- O ICV reprova o pacote e a janela continua terminando em 2.
- O 4, legítimo, é aceito em seguida.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_att as Terceiro<br/>fora do controle da VPN
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 2
  n_gwb ->> n_srv: ICMP Echo Request
  Note over n_pca,n_srv: Alteração no caminho
  n_gwa ->> n_att: [cifrado] ESP seq 3
  n_att ->> n_gwb: [cifrado] ESP seq 900 (alterado)
  Note over n_pca,n_srv: O tráfego legítimo segue
  n_gwa ->> n_gwb: [cifrado] ESP seq 4
  n_gwb ->> n_srv: ICMP Echo Request
```

*Figura 6.2.4 (Tipo B, sequência).* Mensagens do cenário "Pacote alterado no caminho", na ordem do tempo, entre PC-A, GW-A, Terceiro, GW-B, Servidor B: 8 mensagens, numeradas de 1 a 8 na ordem da comunicação (em 4 fases; 5 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ESP seq 3 | interceptado no caminho | GW-A para o terceiro |
| ESP seq 900 (alterado) | número trocado, ICV antigo | Terceiro para GW-B |
| ESP seq 4 | tráfego legítimo | GW-A para GW-B |

**Por que importa.** Se a janela avançasse com um número não verificado, um único pacote falso bloquearia o túnel. Cifra sem autenticação é proibida pela [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221).

> **Grupo:** Situações da rede e do tempo

O túnel precisa sobreviver a tradutores de endereço no caminho e à troca periódica de chaves.

#### 6.2.5 NAT no caminho: UDP 4500

*O IKE descobre o NAT comparando resumos.*

**Configuração aplicada:** O que acontece = nat; Tamanho do pacote IP original = 84

O GW-A está atrás de um NAT. Os resumos **NAT_DETECTION** não correspondem aos endereços do cabeçalho, e o IKE e o ESP passam para a porta **UDP 4500**.

**Conceito.** Cada lado envia um resumo SHA-1 dos SPIs com o endereço e a porta de origem e outro com os de destino. Se o NAT mudou o cabeçalho, o resumo não corresponde ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.23). O IKE passa para a porta 4500 e o ESP viaja dentro de UDP ([RFC 3948](https://www.rfc-editor.org/rfc/rfc3948)), pois o ESP puro não tem portas para o NAT usar.

**O que observar**

- O GW-B percebe o NAT pela origem, e o GW-A, pelo destino.
- Na porta 4500, quatro zeros distinguem o IKE do ESP.
- O NAT muda a porta UDP e o ICV continua válido.
- O keepalive de 1 byte sai após 20 s sem tráfego.

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>atrás de NAT")
  n_nat("NAT<br/>NAPT no caminho")
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "rede privada" --- n_nat
  n_nat -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
```

*Figura 6.2b (Tipo A, topologia).* Elementos do modo "ESP": PC-A (rede 10.1.0.0/24); GW-A (atrás de NAT); NAT (NAPT no caminho); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24). Vale para os cenários (6.2.5).

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>atrás de NAT
  participant n_nat as NAT<br/>NAPT no caminho
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Detecção do NAT
  n_gwa ->> n_nat: IKE_SA_INIT (pedido)
  n_nat ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_nat: IKE_SA_INIT (resposta)
  n_nat ->> n_gwa: IKE_SA_INIT (resposta)
  Note over n_pca,n_srv: IKE_AUTH na porta 4500
  n_gwa ->> n_nat: [cifrado] IKE_AUTH (pedido)
  n_nat ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_nat: [cifrado] IKE_AUTH (resposta)
  n_nat ->> n_gwa: [cifrado] IKE_AUTH (resposta)
  Note over n_pca,n_srv: Dados: ESP dentro de UDP
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_nat: [cifrado] ESP seq 1
  n_nat ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_nat: [cifrado] ESP seq 1
  n_nat ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
  Note over n_pca,n_srv: Manter o mapeamento do NAT
  n_gwa ->> n_nat: NAT-keepalive
```

*Figura 6.2.5 (Tipo B, sequência).* Mensagens do cenário "NAT no caminho: UDP 4500", na ordem do tempo, entre PC-A, GW-A, NAT, GW-B, Servidor B: 17 mensagens, numeradas de 1 a 17 na ordem da comunicação (em 5 fases; 8 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH na porta 4500 | com o Non-ESP Marker | pelos dois lados do NAT |
| ESP em UDP 4500 | 8 bytes a mais por pacote | pelos dois lados do NAT |
| NAT-keepalive | um byte 0xff | GW-A para o NAT |

**Por que importa.** Quase todo acesso remoto passa por NAT. Um firewall que libera a porta 500 e esquece a 4500 deixa o IKE começar e nunca terminar. O simulador de NAT mostra a tabela de tradução.

#### 6.2.6 Troca de chaves sem interrupção

*Primeiro a nova, depois apaga a antiga.*

**Configuração aplicada:** O que acontece = chaves; Tamanho do pacote IP original = 84

A Child SA está perto do fim da vida. Um **CREATE_CHILD_SA** cria a SA nova, o tráfego muda para ela e só então a antiga é apagada.

**Conceito.** Uma chave deve ser usada por tempo e volume limitados. No IKEv2, cada lado tem a própria política de vida, sem negociá-la ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.8). O CREATE_CHILD_SA leva REKEY_SA com o SPI a substituir; criada a SA nova, um INFORMATIONAL com Delete apaga a antiga (seções 1.3.3 e 1.4.1).

**O que observar**

- Os números de sequência recomeçam em 1 na SA nova.
- As duas SAs convivem por um instante na aba Associações.
- Cada Delete leva o SPI de entrada de quem o envia.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Dados no túnel
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
  Note over n_pca,n_srv: CREATE_CHILD_SA
  n_gwa ->> n_gwb: [cifrado] CREATE_CHILD_SA (pedido)
  n_gwb ->> n_gwa: [cifrado] CREATE_CHILD_SA (resposta)
  Note over n_pca,n_srv: Dados na SA nova
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
  Note over n_pca,n_srv: Remoção da SA antiga
  n_gwa ->> n_gwb: [cifrado] INFORMATIONAL: Delete (pedido)
  n_gwb ->> n_gwa: [cifrado] INFORMATIONAL: Delete (resposta)
```

*Figura 6.2.6 (Tipo B, sequência).* Mensagens do cenário "Troca de chaves sem interrupção", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 16 mensagens, numeradas de 1 a 16 na ordem da comunicação (em 5 fases; 8 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "ESP", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| CREATE_CHILD_SA (pedido) | REKEY_SA, proposta, nonce e novo valor Diffie-Hellman | GW-A para GW-B |
| CREATE_CHILD_SA (resposta) | aceite da SA nova | GW-B para GW-A |
| INFORMATIONAL: Delete | apaga o par antigo | nos dois sentidos |

**Por que importa.** Com um Diffie-Hellman novo, descobrir uma chave não revela o tráfego das outras.

### 6.3 Modo: WireGuard

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
```

*Figura 6.3a (Tipo A, topologia).* Elementos do modo "WireGuard": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24). Vale para os cenários (6.3.1; 6.3.6).

> **Grupo:** Handshake e tabela de pares

No WireGuard, um par é uma chave pública e a lista de endereços que ele pode usar (artigo oficial, seção 2).

#### 6.3.1 Handshake em duas mensagens

*Uma ida e volta e nada a negociar.*

**Configuração aplicada:** O que acontece = ok

O primeiro pacote para a rede B dispara o **handshake**: uma mensagem para cada lado. O GW-B só envia dados depois de receber o primeiro pacote do GW-A, que confirma as chaves.

**Conceito.** O WireGuard usa um conjunto fixo de algoritmos: Curve25519, ChaCha20-Poly1305 e BLAKE2s. A primeira mensagem já autentica o iniciador, e a segunda completa as chaves (artigo, seção 5.4). O respondedor só usa a sessão depois de receber o primeiro pacote de dados, que confirma que o iniciador tem as mesmas chaves.

**O que observar**

- São duas mensagens antes dos dados, contra quatro do IKEv2.
- O primeiro pacote de dados sai do iniciador.
- O contador de cada sentido começa em 0.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Tráfego para o par
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: Handshake
  n_gwa ->> n_gwb: Handshake Initiation
  n_gwb ->> n_gwa: Handshake Response
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] Dados, contador 0
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.3.1 (Tipo B, sequência).* Mensagens do cenário "Handshake em duas mensagens", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 8 mensagens, numeradas de 1 a 8 na ordem da comunicação (em 4 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Handshake Initiation | 148 bytes: chave efêmera, chave estática cifrada e instante | GW-A para GW-B |
| Handshake Response | 92 bytes: a outra chave efêmera | GW-B para GW-A |
| Dados | o pacote original dentro da cifra | entre os pares |

**Por que importa.** Sem negociação, não há como configurar algoritmos fracos. Em troca, mudar um algoritmo exige uma versão nova do protocolo.

#### 6.3.2 O destino escolhe o par

*A tabela de pares também é a tabela de rotas.*

**Configuração aplicada:** O que acontece = rota

O GW-A tem dois pares. O **endereço de destino** decide com qual chave cifrar. Um destino que não pertence a nenhum par é descartado, com aviso ao PC-A.

**Conceito.** Cada par tem uma chave pública e uma lista de endereços permitidos. Na saída, o endereço de destino indica o par, e a chave dele cifra o pacote (artigo, seções 2 e 3). Se nenhum par contém o destino, o pacote é descartado e o remetente recebe um ICMP.

**O que observar**

- 10.2.0.20 usa a sessão do GW-B, e 10.3.0.30, a do GW-C.
- 10.9.0.9 não pertence a ninguém.
- A aba Associações mostra a tabela.

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_gwb("GW-B<br/>gateway da rede B")
  n_gwc("GW-C<br/>gateway da rede C")
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "Internet" --- n_gwb
  n_gwa -- "Internet" --- n_gwc
```

*Figura 6.3b (Tipo A, topologia).* Elementos do modo "WireGuard": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); GW-B (gateway da rede B); GW-C (gateway da rede C). Vale para os cenários (6.3.2 e 6.3.3).

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_gwc as GW-C<br/>gateway da rede C
  Note over n_pca,n_gwc: O destino escolhe o par
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] Dados, contador 0
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwc: [cifrado] Dados, contador 0
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_pca: ICMP: sem rota
```

*Figura 6.3.2 (Tipo B, sequência).* Mensagens do cenário "O destino escolhe o par", na ordem do tempo, entre PC-A, GW-A, GW-B, GW-C: 6 mensagens, numeradas de 1 a 6 na ordem da comunicação (em 2 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados | para a rede B | GW-A para GW-B |
| Dados | para a rede C | GW-A para GW-C |
| ICMP: sem rota | destino sem par | GW-A para PC-A |

**Por que importa.** A regra "quem fala com quem" fica em um só lugar, fácil de revisar.

> **Grupo:** Quem não é par

Pacotes sem autenticação não recebem resposta, e um par autêntico não pode usar endereços alheios. Nível defensivo: aviso, efeito e defesa.

#### 6.3.3 Origem interna que não é do par

*Autêntico não quer dizer autorizado.*

**Configuração aplicada:** O que acontece = origem

O GW-B envia um pacote autêntico, mas com origem na rede C. O GW-A decifra, confere a origem na **tabela de pares** e descarta.

**Conceito.** Na entrada, depois de decifrar, o WireGuard procura a origem interna na mesma tabela e pergunta a que par ela pertence. Se não for o par que enviou, descarta (artigo, seções 2 e 3). O efeito é parecido com uma verificação de caminho reverso.

**O que observar**

- O pacote decifra sem erro.
- O descarte vem da tabela, não da criptografia.
- O pacote seguinte, com origem da rede B, passa.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_gwc as GW-C<br/>gateway da rede C
  Note over n_pca,n_gwc: Origem que não é do par
  n_gwb ->> n_gwa: [cifrado] Dados com origem 10.3.0.30
  Note over n_pca,n_gwc: Origem correta
  n_gwb ->> n_gwa: [cifrado] Dados, contador 1
  n_gwa ->> n_pca: ICMP Echo Request
```

*Figura 6.3.3 (Tipo B, sequência).* Mensagens do cenário "Origem interna que não é do par", na ordem do tempo, entre PC-A, GW-A, GW-B, GW-C: 3 mensagens, numeradas de 1 a 3 na ordem da comunicação (em 3 fases; 2 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados com origem 10.3.0.30 | origem da rede C | GW-B para GW-A |
| Dados | origem correta | GW-B para GW-A |

**Por que importa.** Um par comprometido não consegue se passar por outro. Por isso, listas amplas demais, como 0.0.0.0/0, enfraquecem a defesa.

#### 6.3.4 Silêncio para desconhecidos

*Sem autenticação, sem resposta.*

**Configuração aplicada:** O que acontece = mudo

Um terceiro envia três tipos de pacote à porta do WireGuard. Nenhum se autentica, e o GW-B **não responde a nenhum**.

**Conceito.** O WireGuard não guarda estado nem responde a mensagens que não se autenticam (artigo, seção 5.1). O mac1 usa a chave pública do destinatário: quem não a conhece é descartado com um cálculo barato. Quem a conhece, mas não está cadastrado, também não recebe resposta.

**O que observar**

- Não há nenhuma seta de volta.
- Os três descartes acontecem em pontos diferentes da verificação.

```mermaid
flowchart LR
  n_att["Terceiro<br/>fora do controle da VPN"]
  n_gwb("GW-B<br/>gateway da rede B")
  n_att -- "Internet" --- n_gwb
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.3d (Tipo A, topologia).* Elementos do modo "WireGuard": Terceiro (fora do controle da VPN); GW-B (gateway da rede B). Vale para os cenários (6.3.4).

```mermaid
sequenceDiagram
  autonumber
  participant n_att as Terceiro<br/>fora do controle da VPN
  participant n_gwb as GW-B<br/>gateway da rede B
  Note over n_att,n_gwb: Tentativas sem autenticação
  n_att ->> n_gwb: UDP qualquer
  n_att ->> n_gwb: Handshake Initiation (mac1 inválido)
  n_att ->> n_gwb: Handshake Initiation (chave não cadastrada)
```

*Figura 6.3.4 (Tipo B, sequência).* Mensagens do cenário "Silêncio para desconhecidos", na ordem do tempo, entre Terceiro, GW-B: 3 mensagens, numeradas de 1 a 3 na ordem da comunicação (em 2 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| UDP qualquer | não é WireGuard | Terceiro para GW-B |
| Handshake Initiation (mac1 inválido) | não conhece a chave pública | Terceiro para GW-B |
| Handshake Initiation (chave não cadastrada) | não é um par | Terceiro para GW-B |

**Por que importa.** O serviço não se anuncia a uma varredura. Isso reduz a exposição, mas não substitui o firewall nem o cuidado com as chaves.

> **Grupo:** Mobilidade e carga

O WireGuard não tem uma conexão a refazer: o par é a chave, não o endereço.

#### 6.3.5 O notebook muda de rede

*O par é a chave, não o endereço.*

**Configuração aplicada:** O que acontece = rede

O Notebook sai da rede de casa e entra na móvel. O primeiro pacote autêntico do endereço novo basta: o GW-B **atualiza o endereço externo** e a sessão continua, sem outro handshake.

**Conceito.** O receptor identifica o par pela sessão e usa o endereço externo do último pacote autêntico para responder (artigo, seção 2.1). Mudar de rede não exige outro handshake. No IKEv2, a função equivalente é o MOBIKE ([RFC 4555](https://www.rfc-editor.org/rfc/rfc4555)), uma extensão.

**O que observar**

- O endereço interno 10.8.0.2 não muda.
- A resposta vai para o endereço novo.
- A aba Associações mostra a tabela antes e depois.

```mermaid
flowchart LR
  n_nb["Notebook<br/>acesso remoto"]
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_nb -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
```

*Figura 6.3c (Tipo A, topologia).* Elementos do modo "WireGuard": Notebook (acesso remoto); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24). Vale para os cenários (6.3.5).

```mermaid
sequenceDiagram
  autonumber
  participant n_nb as Notebook<br/>acesso remoto
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_nb,n_srv: Rede de casa
  n_nb ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_nb: [cifrado] Dados, contador 0
  Note over n_nb,n_srv: Rede móvel
  n_nb ->> n_gwb: [cifrado] Dados, contador 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_nb: [cifrado] Dados, contador 1
```

*Figura 6.3.5 (Tipo B, sequência).* Mensagens do cenário "O notebook muda de rede", na ordem do tempo, entre Notebook, GW-B, Servidor B: 8 mensagens, numeradas de 1 a 8 na ordem da comunicação (em 3 fases; 4 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados | o pacote original dentro da cifra | entre os pares |

**Por que importa.** É prático em celulares e notebooks. A contrapartida, declarada pelo projeto: quem está no caminho pode alterar o endereço externo, embora não leia nem altere o conteúdo.

#### 6.3.6 Respondedor sob carga

*Prova do endereço antes do cálculo caro.*

**Configuração aplicada:** O que acontece = carga

O GW-B está sobrecarregado e responde com um **Cookie Reply**. O GW-A espera 5 s e tenta de novo com o **mac2**, que prova o endereço de origem.

**Conceito.** Sob carga, o respondedor não processa handshakes sem mac2 válido: devolve um cookie cifrado, ligado ao endereço de origem (artigo, seções 5.3 e 5.4.7). O iniciador guarda o cookie e espera o temporizador de 5 s, sem reenviar de imediato (seção 6.6).

**O que observar**

- O mac2 é zero no primeiro pedido.
- O Cookie Reply (64 bytes) é menor que o pedido (148).
- O segundo pedido tem outra chave efêmera.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: GW-B sob carga
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: Handshake Initiation
  n_gwb ->> n_gwa: Cookie Reply
  Note over n_pca,n_srv: Nova tentativa com mac2
  n_gwa ->> n_gwb: Handshake Initiation (com mac2)
  n_gwb ->> n_gwa: Handshake Response
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: ICMP Echo Request
```

*Figura 6.3.6 (Tipo B, sequência).* Mensagens do cenário "Respondedor sob carga", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 7 mensagens, numeradas de 1 a 7 na ordem da comunicação (em 4 fases; 1 cifrada). Corresponde ao diagrama de sequência e à aba Captura, no modo "WireGuard", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Handshake Initiation | 148 bytes: chave efêmera, chave estática cifrada e instante | GW-A para GW-B |
| Cookie Reply | 64 bytes, cookie cifrado | GW-B para GW-A |
| Handshake Initiation (com mac2) | prova do endereço | GW-A para GW-B |
| Handshake Response | 92 bytes: a outra chave efêmera | GW-B para GW-A |

**Por que importa.** É a mesma ideia do cookie do IKEv2, com o cuidado de cifrá-lo e de não amplificar tráfego.

### 6.4 Modo: Operação

```mermaid
flowchart LR
  n_nb["Notebook<br/>acesso remoto"]
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_web(["Site externo<br/>na Internet"])
  n_dns(["DNS externo<br/>resolvedor público"])
  n_nb -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
  n_nb -- "Internet" --- n_web
  n_nb -- "Internet" --- n_dns
```

*Figura 6.4a (Tipo A, topologia).* Elementos do modo "Operação": Notebook (acesso remoto); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24); Site externo (na Internet); DNS externo (resolvedor público). Vale para os cenários (6.4.2).

> **Grupo:** Comparação

As duas soluções protegem o mesmo pacote, com custos e escolhas diferentes.

#### 6.4.1 O mesmo ping nos dois túneis

*O mesmo resultado, com custos diferentes.*

**Configuração aplicada:** O que acontece = ping; Protocolo do túnel = ipsec; Tráfego que entra no túnel = dividido

O mesmo ping passa primeiro por um túnel **IPsec** e depois por um **WireGuard**, desde a negociação. A aba Comparação mostra mensagens e bytes de cada um.

**Conceito.** O IPsec negocia tudo em quatro mensagens e cria SAs que podem ter algoritmos diferentes. O WireGuard faz um handshake fixo de duas. Nos dados, os dois cifram o pacote inteiro; mudam os cabeçalhos e o preenchimento.

**O que observar**

- O ping de 84 bytes ocupa 140 no ESP e 156 no WireGuard.
- Com NAT no caminho, o ESP ganharia 8 bytes de UDP, que o WireGuard já usa sempre.
- A aba Comparação soma mensagens e bytes da negociação.

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_pca -- "rede interna" --- n_gwa
  n_gwa -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
```

*Figura 6.4c (Tipo A, topologia).* Elementos do modo "Operação": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24). Vale para os cenários (6.4.1; 6.4.4).

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: IPsec: negociação
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: IKE_SA_INIT (pedido)
  n_gwb ->> n_gwa: IKE_SA_INIT (resposta)
  n_gwa ->> n_gwb: [cifrado] IKE_AUTH (pedido)
  n_gwb ->> n_gwa: [cifrado] IKE_AUTH (resposta)
  Note over n_pca,n_srv: IPsec: dados
  n_gwa ->> n_gwb: [cifrado] ESP seq 1
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] ESP seq 1
  n_gwa ->> n_pca: ICMP Echo Reply
  Note over n_pca,n_srv: WireGuard: o mesmo ping
  n_pca ->> n_gwa: ICMP Echo Request
  Note over n_pca,n_srv: Handshake
  n_gwa ->> n_gwb: Handshake Initiation
  n_gwb ->> n_gwa: Handshake Response
  Note over n_pca,n_srv: Dados no túnel
  n_gwa ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: ICMP Echo Request
  n_srv ->> n_gwb: ICMP Echo Reply
  n_gwb ->> n_gwa: [cifrado] Dados, contador 0
  n_gwa ->> n_pca: ICMP Echo Reply
```

*Figura 6.4.1 (Tipo B, sequência).* Mensagens do cenário "O mesmo ping nos dois túneis", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 18 mensagens, numeradas de 1 a 18 na ordem da comunicação (em 6 fases; 6 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| IKE_SA_INIT (pedido) | algoritmos, valor Diffie-Hellman e nonce, em claro | GW-A para GW-B |
| IKE_SA_INIT (resposta) | a escolha, o outro valor e o outro nonce | GW-B para GW-A |
| IKE_AUTH (pedido) | identidade, prova e proposta da Child SA, cifradas | GW-A para GW-B |
| IKE_AUTH (resposta) | identidade, prova e aceite da Child SA | GW-B para GW-A |
| ESP seq 1 | o pacote protegido, com o SPI de quem recebe | nos dois sentidos |
| Handshake Initiation | 148 bytes: chave efêmera, chave estática cifrada e instante | GW-A para GW-B |
| Handshake Response | 92 bytes: a outra chave efêmera | GW-B para GW-A |
| Dados | o pacote original dentro da cifra | entre os pares |

**Por que importa.** A escolha depende mais de interoperabilidade, auditoria e gestão do que de poucos bytes por pacote.

> **Grupo:** O que passa pelo túnel

A política de rotas decide o que a VPN protege. Nível defensivo: aviso, efeito e defesa.

#### 6.4.2 Túnel dividido: o DNS fica de fora

*O que não está na lista não está protegido.*

**Configuração aplicada:** O que acontece = divisao; Protocolo do túnel = wg; Tráfego que entra no túnel = dividido

Só a rede da empresa entra no túnel. O resto sai direto: o site por HTTPS e a **consulta DNS em claro**, visível à rede local.

**Conceito.** No túnel dividido, só as redes da empresa entram na VPN. É a política de rotas, e não a cifra, que decide o que fica protegido. O DNS merece atenção: se a consulta sai pela rede local, ela revela os nomes procurados.

**O que observar**

- A consulta DNS aparece em claro.
- O site por HTTPS esconde o conteúdo, mas não o endereço.
- Só o acesso ao Servidor B é cifrado pela VPN.

```mermaid
sequenceDiagram
  autonumber
  participant n_nb as Notebook<br/>acesso remoto
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  participant n_web as Site externo<br/>na Internet
  participant n_dns as DNS externo<br/>resolvedor público
  Note over n_nb,n_dns: Acesso à rede da empresa
  n_nb ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: HTTPS para o Servidor B
  Note over n_nb,n_dns: Internet fora do túnel
  n_nb ->> n_dns: Consulta DNS (UDP 53)
  n_nb ->> n_web: HTTPS para o site
```

*Figura 6.4.2 (Tipo B, sequência).* Mensagens do cenário "Túnel dividido: o DNS fica de fora", na ordem do tempo, entre Notebook, GW-B, Servidor B, Site externo, DNS externo: 4 mensagens, numeradas de 1 a 4 na ordem da comunicação (em 3 fases; 1 cifrada). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados | tráfego da empresa | Notebook para GW-B |
| Consulta DNS (UDP 53) | em claro | Notebook para o DNS externo |
| HTTPS para o site | fora da VPN | Notebook para o site |

**Por que importa.** Defesa: enviar o DNS pelo túnel ou usar DNS cifrado, e decidir de forma consciente o que fica de fora.

#### 6.4.3 Túnel total: tudo pelo gateway

*A proteção acaba no gateway.*

**Configuração aplicada:** O que acontece = divisao; Protocolo do túnel = wg; Tráfego que entra no túnel = total

Todo o tráfego entra no túnel e sai para a Internet pelo GW-B. A rede local só vê pacotes cifrados. A proteção da VPN **termina no GW-B**.

**Conceito.** No túnel total, a rota padrão aponta para a VPN (no WireGuard, 0.0.0.0/0 como endereço permitido). A rede local só vê o túnel. No GW-B, o pacote é decifrado e segue para a Internet como qualquer outro.

**O que observar**

- Nenhum pacote sai direto do Notebook para a Internet.
- O site vê o endereço do GW-B.
- O DNS vai em claro do GW-B em diante.

```mermaid
flowchart LR
  n_nb["Notebook<br/>acesso remoto"]
  n_gwb("GW-B<br/>gateway da rede B")
  n_srv["Servidor B<br/>rede 10.2.0.0/24"]
  n_web(["Site externo<br/>na Internet"])
  n_dns(["DNS externo<br/>resolvedor público"])
  n_nb -- "Internet" --- n_gwb
  n_gwb -- "rede interna" --- n_srv
  n_gwb -- "Internet" --- n_web
  n_gwb -- "Internet" --- n_dns
```

*Figura 6.4b (Tipo A, topologia).* Elementos do modo "Operação": Notebook (acesso remoto); GW-B (gateway da rede B); Servidor B (rede 10.2.0.0/24); Site externo (na Internet); DNS externo (resolvedor público). Vale para os cenários (6.4.3).

```mermaid
sequenceDiagram
  autonumber
  participant n_nb as Notebook<br/>acesso remoto
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  participant n_web as Site externo<br/>na Internet
  participant n_dns as DNS externo<br/>resolvedor público
  Note over n_nb,n_dns: Acesso à rede da empresa
  n_nb ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: HTTPS para o Servidor B
  Note over n_nb,n_dns: Internet pelo túnel
  n_nb ->> n_gwb: [cifrado] Dados, contador 1
  n_gwb ->> n_dns: Consulta DNS (UDP 53)
  n_nb ->> n_gwb: [cifrado] Dados, contador 2
  n_gwb ->> n_web: HTTPS para o site
```

*Figura 6.4.3 (Tipo B, sequência).* Mensagens do cenário "Túnel total: tudo pelo gateway", na ordem do tempo, entre Notebook, GW-B, Servidor B, Site externo, DNS externo: 6 mensagens, numeradas de 1 a 6 na ordem da comunicação (em 3 fases; 3 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados | todo o tráfego | Notebook para GW-B |
| Consulta DNS e HTTPS | já fora do túnel | GW-B para a Internet |

**Por que importa.** Útil em redes não confiáveis. Em troca, o GW-B concentra a banda, vê os destinos e vira ponto único de falha.

> **Grupo:** MTU e disponibilidade

Problemas comuns de operação: o espaço do cabeçalho e o par que não responde.

#### 6.4.4 Pacote grande demais para o túnel

*O túnel ocupa parte dos 1500 bytes.*

**Configuração aplicada:** O que acontece = mtu; Protocolo do túnel = wg; Tráfego que entra no túnel = dividido

Um pacote de 1500 bytes cabe na rede local, mas não com o cabeçalho do túnel. O GW-A avisa a **MTU** por ICMP, e o PC-A ajusta o tamanho.

**Conceito.** O cabeçalho do túnel conta na MTU do enlace. O gateway avisa o tamanho máximo com ICMP 3/4 ([RFC 1191](https://www.rfc-editor.org/rfc/rfc1191)). No WireGuard, a interface usa 1420, que cabe mesmo com IPv6 externo; no ESP com AES-GCM e IPv4, cabem 1446.

**O que observar**

- O pacote de 1500 é descartado, não fragmentado.
- O aviso traz a MTU exata.
- Troque o protocolo e compare os valores.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>gateway da rede B
  participant n_srv as Servidor B<br/>rede 10.2.0.0/24
  Note over n_pca,n_srv: Pacote de 1500 bytes
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_pca: ICMP 3/4: fragmentação necessária
  Note over n_pca,n_srv: Pacote ajustado
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa ->> n_gwb: [cifrado] Dados, contador 0
  n_gwb ->> n_srv: ICMP Echo Request
```

*Figura 6.4.4 (Tipo B, sequência).* Mensagens do cenário "Pacote grande demais para o túnel", na ordem do tempo, entre PC-A, GW-A, GW-B, Servidor B: 5 mensagens, numeradas de 1 a 5 na ordem da comunicação (em 3 fases; 1 cifrada). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ICMP Echo Request | 1500 bytes, com DF | PC-A para GW-A |
| ICMP 3/4 | a MTU do túnel | GW-A para PC-A |
| pacote ajustado | cabe no túnel | até o Servidor B |

**Por que importa.** Quando um firewall bloqueia o ICMP, o ping pequeno funciona e a página não abre. O simulador de ICMP detalha o Path MTU Discovery.

#### 6.4.5 Par fora do ar: IPsec

*Pergunta explícita, com esperas crescentes.*

**Configuração aplicada:** O que acontece = caido; Protocolo do túnel = ipsec; Tráfego que entra no túnel = dividido

O GW-B desligou. O GW-A envia um **INFORMATIONAL vazio**, que exige resposta, e o repete com esperas crescentes. Sem resposta, apaga as SAs.

**Conceito.** O IKEv2 verifica a atividade com um INFORMATIONAL vazio, que exige resposta ([RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seção 2.4). O pedido é repetido com o mesmo Message ID e espera exponencial (seção 2.1). Só a falta de respostas autoriza concluir que o par caiu: um ICMP ou uma mensagem sem proteção não basta.

**O que observar**

- O Message ID não muda nas repetições.
- Cada espera é o dobro da anterior.
- No fim, todas as SAs são apagadas.

```mermaid
flowchart LR
  n_pca["PC-A<br/>rede 10.1.0.0/24"]
  n_gwa("GW-A<br/>gateway da rede A")
  n_gwb("GW-B<br/>desligado")
  n_pca -- "rede interna" --- n_gwa
  n_gwa -. "Internet" .- n_gwb
```

*Figura 6.4d (Tipo A, topologia).* Elementos do modo "Operação": PC-A (rede 10.1.0.0/24); GW-A (gateway da rede A); GW-B (desligado). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.4.5 e 6.4.6).

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>desligado
  Note over n_pca,n_gwb: O GW-B desligou
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa -x n_gwb: [cifrado] ESP seq 1
  Note over n_pca,n_gwb: Verificação de atividade
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio (repetido)
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio (repetido)
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio (repetido)
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio (repetido)
  n_gwa -x n_gwb: [cifrado] INFORMATIONAL vazio (repetido)
```

*Figura 6.4.5 (Tipo B, sequência).* Mensagens do cenário "Par fora do ar: IPsec", na ordem do tempo, entre PC-A, GW-A, GW-B: 8 mensagens, numeradas de 1 a 8 na ordem da comunicação (em 3 fases; 7 perdidas; 7 cifradas). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| ESP seq 1 | sem resposta | GW-A para GW-B |
| INFORMATIONAL vazio | está ativo? | GW-A para GW-B |

**Por que importa.** Sem a verificação, o gateway enviaria dados para o vazio até o fim da vida da SA. O número de tentativas aqui é menor que o sugerido pela RFC.

#### 6.4.6 Par fora do ar: WireGuard

*O silêncio é o sinal.*

**Configuração aplicada:** O que acontece = caido; Protocolo do túnel = wg; Tráfego que entra no túnel = dividido

O GW-A enviou dados e nada voltou em 15 s. Inicia novos **handshakes** a cada 5 s, por 90 s, e desiste.

**Conceito.** Todo pacote de dados merece alguma resposta: dados ou um keepalive após 10 s. Se nada volta em 15 s (10 + 5), o par é suspeito e o emissor inicia outro handshake (artigo, seção 6.5). Tenta a cada 5 s, por 90 s (seção 6.4).

**O que observar**

- A primeira tentativa sai 15 s depois dos dados.
- Cada tentativa tem uma chave efêmera nova.
- Um novo pacote do PC-A recomeça a contagem.

```mermaid
sequenceDiagram
  autonumber
  participant n_pca as PC-A<br/>rede 10.1.0.0/24
  participant n_gwa as GW-A<br/>gateway da rede A
  participant n_gwb as GW-B<br/>desligado
  Note over n_pca,n_gwb: O GW-B desligou
  n_pca ->> n_gwa: ICMP Echo Request
  n_gwa -x n_gwb: [cifrado] Dados, contador 0
  Note over n_pca,n_gwb: Novos handshakes
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
  n_gwa -x n_gwb: Handshake Initiation
```

*Figura 6.4.6 (Tipo B, sequência).* Mensagens do cenário "Par fora do ar: WireGuard", na ordem do tempo, entre PC-A, GW-A, GW-B: 20 mensagens, numeradas de 1 a 20 na ordem da comunicação (em 3 fases; 19 perdidas; 1 cifrada). Corresponde ao diagrama de sequência e à aba Captura, no modo "Operação", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados | sem resposta | GW-A para GW-B |
| Handshake Initiation | 18 tentativas | GW-A para GW-B |

**Por que importa.** Não há mensagem de verificação própria. Sem tráfego, os dois lados ficam em silêncio, e a queda só é notada quando alguém tenta enviar.

## 7. Referência

### 7.1 Para que serve

Uma **VPN** (rede privada virtual) cria um caminho protegido sobre uma rede não confiável. O simulador mostra duas soluções da camada de rede: o **IPsec**, com o IKEv2 para as chaves e o ESP para os dados, e o **WireGuard**.

### 7.2 Fontes conferidas

- **[RFC 7296](https://www.rfc-editor.org/rfc/rfc7296)** (IKEv2, Internet Standard): seções 1.2 (trocas iniciais), 1.3.3 (renovação), 1.4.1 (Delete), 2.1 (retransmissão), 2.4 (atividade), 2.6 (cookie), 2.7 (propostas), 2.8 (renovação), 2.9 (Traffic Selectors), 2.21.2 (erros), 2.23 (NAT) e 3 (formatos). Atualizada pelas RFCs 7427, 7670, 8247, 8983, 9370 e 9827; nenhuma muda o que é mostrado aqui.
- **[RFC 4301](https://www.rfc-editor.org/rfc/rfc4301)** (arquitetura e SAs), **[RFC 4303](https://www.rfc-editor.org/rfc/rfc4303)** (ESP), **[RFC 4106](https://www.rfc-editor.org/rfc/rfc4106)** (AES-GCM no ESP), **[RFC 5282](https://www.rfc-editor.org/rfc/rfc5282)** (AES-GCM no IKEv2) e **[RFC 3948](https://www.rfc-editor.org/rfc/rfc3948)** (ESP em UDP).
- **[RFC 8221](https://www.rfc-editor.org/rfc/rfc8221)** e **[RFC 8247](https://www.rfc-editor.org/rfc/rfc8247)** (algoritmos exigidos e desaconselhados) e **[RFC 9395](https://www.rfc-editor.org/rfc/rfc9395)** (fim do IKEv1).
- **WireGuard:** não é definido por RFC. As fontes são o artigo "WireGuard: Next Generation Kernel Network Tunnel", as páginas "Protocol & Cryptography" e "Known Limitations" de wireguard.com e o código do kernel Linux. O ChaCha20-Poly1305 está na **[RFC 8439](https://www.rfc-editor.org/rfc/rfc8439)**.

### 7.3 Notificações do IKEv2 no simulador

| Notificação | Quando aparece | O que resta |
| --- | --- | --- |
| NO_PROPOSAL_CHOSEN (14) | nenhum algoritmo em comum | nada |
| INVALID_KE_PAYLOAD (17) | valor Diffie-Hellman de outro grupo | novo pedido com o grupo indicado |
| AUTHENTICATION_FAILED (24) | prova de identidade inválida | nada |
| TS_UNACCEPTABLE (38) | redes que não combinam | a IKE SA, sem Child SA |
| NAT_DETECTION (16388 e 16389) | nas duas mensagens IKE_SA_INIT | indica se há NAT e de que lado |
| COOKIE (16390) | muitas negociações abertas | novo pedido com o cookie |
| USE_TRANSPORT_MODE (16391) | pedido de modo transporte | Child SA em modo transporte |
| REKEY_SA (16393) | renovação de uma Child SA | a SA nova, e depois o Delete da antiga |

### 7.4 Algoritmos

| Uso | Situação | Fonte |
| --- | --- | --- |
| ESP: AES-GCM com ICV de 16 bytes | MUST | [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) |
| ESP: ChaCha20-Poly1305 | SHOULD | [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) |
| ESP: 3DES | SHOULD NOT | [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) |
| ESP: DES; cifra sem autenticação | MUST NOT | [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) |
| IKEv2: grupo 14 (MODP de 2048 bits) | MUST | [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) |
| IKEv2: grupo 19 (P-256) | SHOULD | [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) |
| IKEv2: grupos 2 e 5 | SHOULD NOT | [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) |
| IKEv2: grupo 1 | MUST NOT | [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) |
| IKEv1 | descontinuado | [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395) |

### 7.5 Temporizadores e janelas

| Item | Valor | Fonte |
| --- | --- | --- |
| WireGuard: renovação da sessão | 120 s; ao receber dados, 165 s (180 - 10 - 5) | artigo, seção 6.2; o código do kernel confirma os 165 s, e a página do protocolo traz outra conta |
| WireGuard: validade máxima | 180 s | artigo, seção 6.1 |
| WireGuard: nova tentativa | 5 s, por até 90 s | artigo, seções 6.1 e 6.4; o acréscimo aleatório de até 333 ms não é simulado |
| WireGuard: keepalive passivo | 10 s | artigo, seção 6.5 |
| ESP: janela antirrepetição | mínimo 32, recomendado 64 | [RFC 4303](https://www.rfc-editor.org/rfc/rfc4303), seção 3.4.3 |
| NAT-keepalive | 20 s por padrão | [RFC 3948](https://www.rfc-editor.org/rfc/rfc3948), seção 4 |
| IKEv2: repetições | espera exponencial; ao menos uma dúzia, em vários minutos (sugestão) | [RFC 7296](https://www.rfc-editor.org/rfc/rfc7296), seções 2.1 e 2.4 |

### 7.6 Riscos e defesas (nível defensivo)

| Risco | Efeito | Defesa |
| --- | --- | --- |
| Chave pré-compartilhada curta | quem se passa pelo respondedor pode testar palpites | chave longa e aleatória, ou certificados |
| Algoritmos antigos | proteção abaixo do esperado | aceitar só os recomendados nas RFCs 8221 e 8247 |
| Pedidos com origem forjada | memória e processamento gastos | cookie do IKEv2 e Cookie Reply do WireGuard |
| Repetição ou alteração | pacote duplicado ou adulterado | janela antirrepetição e autenticação de cada pacote |
| Túnel dividido | DNS e outros acessos fora da VPN | DNS pelo túnel ou cifrado; política explícita |
| Endereços permitidos amplos demais | um par pode usar endereços alheios | lista mínima por par |
| Computação quântica no futuro | tráfego gravado hoje pode ser decifrado depois | trocas adicionais ([RFC 9370](https://www.rfc-editor.org/rfc/rfc9370)) ou chave pré-compartilhada ([RFC 8784](https://www.rfc-editor.org/rfc/rfc8784)); no WireGuard, a chave pré-compartilhada opcional |

### 7.7 O que o simulador simplifica

- Chaves, SPIs, índices, nonces e códigos são determinísticos e ilustrativos: não há criptografia real.
- Um túnel por vez, sem perda de pacotes (exceto no par fora do ar) e sem colisão de renovações.
- IKEv2 e ESP só com AES-GCM de 256 bits, exceto na proposta antiga. Sem AH, IKEv1, EAP, MOBIKE, compressão, fragmentação do IKE, ESN e preenchimento contra análise de tráfego.
- Os tamanhos dos certificados, da assinatura e do cookie do IKEv2 são ilustrativos. Os demais vêm da soma dos campos das especificações.
- As políticas do IPsec aparecem reduzidas a proteger, liberar ou descartar ([RFC 4301](https://www.rfc-editor.org/rfc/rfc4301), seção 4.4.1).
- São ilustrativos: a vida de 1 h da Child SA, o limite de negociações abertas, as 6 tentativas e a espera inicial de 1 s na verificação de atividade e os atrasos da rede.
- O MTU supõe IPv4 externo e enlace de 1500 bytes. A porta 51820 do WireGuard é configurável.
- O campo de tamanho das mensagens conta o quadro Ethernet sem FCS. A aba Encapsulamento mostra só o pacote IP.
- Endereços externos de documentação ([RFC 5737](https://www.rfc-editor.org/rfc/rfc5737)) e internos privados ([RFC 1918](https://www.rfc-editor.org/rfc/rfc1918)).


## 8. Glossário

Significado e finalidade das siglas usadas neste documento.

| Sigla | Significado | Para que serve |
| --- | --- | --- |
| **AES-GCM** | Advanced Encryption Standard, Galois/Counter Mode | cifra autenticada (AEAD) muito usada no TLS e no SSH |
| **AH** | Authentication Header, cabeçalho de autenticação | protocolo IPsec que autentica o pacote sem cifrar; por incluir o endereço IP, não atravessa o NAT |
| **BGP** | Border Gateway Protocol, protocolo de roteador de borda | troca rotas entre sistemas autônomos e sustenta o roteamento entre operadoras na Internet |
| **CA** | Certification Authority, autoridade certificadora | entidade que assina certificados digitais e é a âncora de confiança de quem os valida |
| **DF** | Don't Fragment, não fragmentar | flag do cabeçalho IPv4 que proíbe a fragmentação do pacote; é a base do PMTUD |
| **DNS** | Domain Name System, sistema de nomes de domínio | traduz nomes (www.exemplo.org) em endereços IP e guarda outros registros do domínio |
| **EAP** | Extensible Authentication Protocol, protocolo de autenticação extensível | arcabouço que transporta métodos de autenticação, como EAP-TLS, entre o cliente e o servidor de autenticação |
| **ESN** | Extended Sequence Number, número de sequência estendido | contador de 64 bits do ESP, do qual só 32 bits viajam no pacote ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303)) |
| **ESP** | Encapsulating Security Payload | protocolo IPsec que cifra e autentica os pacotes ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303)) |
| **FCS** | Frame Check Sequence, sequência de verificação do frame | código (CRC) no fim do frame que permite ao receptor descartar frames corrompidos |
| **HTTPS** | HTTP Secure | HTTP protegido por TLS: cifra o conteúdo e autentica o servidor |
| **ICMP** | Internet Control Message Protocol | leva mensagens de controle e de erro da camada IP, como o eco do ping e o aviso de destino inalcançável |
| **ICV** | Integrity Check Value, valor de verificação de integridade | código no fim do pacote ESP que revela qualquer alteração ([RFC 4303](https://www.rfc-editor.org/rfc/rfc4303)) |
| **ID** | Identifier, identificador | valor que distingue uma entidade ou uma consulta, como o router ID do BGP e o ID da consulta DNS |
| **IKE** | Internet Key Exchange | negocia as chaves e os parâmetros de uma associação IPsec |
| **IP** | Internet Protocol, protocolo de internet | endereça e encaminha pacotes entre redes, de origem a destino |
| **MOBIKE** | IKEv2 Mobility and Multihoming Protocol | extensão do IKEv2 que mantém o túnel quando o endereço externo muda ([RFC 4555](https://www.rfc-editor.org/rfc/rfc4555)) |
| **MODP** | Modular Exponentiation, exponenciação modular | família de grupos Diffie-Hellman clássicos, como o grupo 14, de 2048 bits |
| **MTU** | Maximum Transmission Unit, unidade máxima de transmissão | maior pacote que um enlace transporta sem fragmentar |
| **NAPT** | Network Address and Port Translation, tradução de endereço e porta de rede | NAT que traduz também as portas, para muitos hosts internos compartilharem um endereço público |
| **NAT** | Network Address Translation, tradução de endereços de rede | troca endereços e portas dos pacotes, para que uma rede privada compartilhe poucos endereços públicos |
| **NAT-T** | NAT Traversal, travessia de NAT | encapsula o IPsec ESP em UDP 4500 para atravessar um NAT ([RFC 3948](https://www.rfc-editor.org/rfc/rfc3948)) |
| **RFC** | Request for Comments, pedido de comentários | documento numerado do IETF que define ou descreve um protocolo da Internet; cada documento do projeto cita as RFCs com link para o RFC Editor |
| **SA** | Security Association, associação de segurança | reúne a chave, os algoritmos e os contadores de um sentido da comunicação protegida pelo IPsec ([RFC 4301](https://www.rfc-editor.org/rfc/rfc4301)) |
| **SHA-1** | Secure Hash Algorithm 1 | hash antigo, com colisões demonstradas; evitado em assinaturas |
| **SPI** | Security Parameter Index, índice de parâmetros de segurança | identifica a associação IPsec no ESP e no AH |
| **UDP** | User Datagram Protocol | entrega datagramas sem conexão nem confirmação, com baixo custo; usado em consultas curtas e em tempo real |
| **VPN** | Virtual Private Network, rede privada virtual | cria um canal protegido, em geral cifrado, sobre uma rede pública |


---

*Simul-Net é um projeto mantido pelo Prof. Dr. Laerte Peotta de Melo, com apoio de IA generativa no processo de desenvolvimento, com sua estrita supervisão, revisão técnica e responsabilidade. Uso exclusivo para fins de ensino e pesquisa. Universidade de Brasília (UnB) - Departamento de Engenharia Elétrica. Código aberto (licença MIT).*
