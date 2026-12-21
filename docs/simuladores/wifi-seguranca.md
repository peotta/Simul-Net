# Wi-Fi: segurança (WPA2 e WPA3)

Autenticação e proteção em redes sem fio: o handshake de quatro vias, PSK e SAE (WPA3), o modo empresarial com 802.1X e EAP, a proteção de frames de gerência (PMF) e as defesas contra desautenticação e evil twin.

- **Categoria:** Protocolos de rede seguros
- **Motor:** nativo (TypeScript puro, apresentado pela bancada genérica)
- **Código-fonte:** `src/sims/wifi-seguranca/`
- **RFCs e padrões:** [RFC 3748](https://www.rfc-editor.org/rfc/rfc3748) (EAP), [RFC 5216](https://www.rfc-editor.org/rfc/rfc5216) (EAP-TLS), [RFC 9190](https://www.rfc-editor.org/rfc/rfc9190) (EAP-TLS 1.3), [RFC 7664](https://www.rfc-editor.org/rfc/rfc7664) (Dragonfly (base do SAE)), [RFC 8110](https://www.rfc-editor.org/rfc/rfc8110) (OWE)
- **Tópicos:** PSK, PMK e o handshake de quatro vias; Senha errada, repetição e o Key Replay Counter; Chave de grupo (GTK) e o handshake de grupo; SAE: Commit, Confirm e o token anti-clogging; Rede mista PSK e SAE e o rebaixamento; Modo empresarial: EAP-TLS, PEAP e a PMK da MSK; AP falso e a validação do certificado; PMF, desautenticação forjada e SA Query; OWE (Enhanced Open)

## 1. Modos

| Modo | Cenário inicial | Cenários |
| --- | --- | --- |
| WPA2-Personal | Conexão com PSK: 4-way handshake completo | 6.1.1 a 6.1.6 |
| SAE (WPA3-Personal) | SAE completo: Commit, Confirm, associação e 4-way | 6.2.1 a 6.2.5 |
| Empresarial (802.1X) | EAP-TLS: certificados nos dois lados | 6.3.1 a 6.3.5 |
| PMF e OWE | Sem PMF: o cliente cai | 6.4.1 a 6.4.5 |

## 2. Fundamentação

### 2.1 O problema que a segurança do Wi-Fi resolve

No Wi-Fi, qualquer receptor no alcance ouve todos os frames, e qualquer transmissor pode enviar frames com qualquer endereço. A segurança precisa resolver três coisas: **quem pode entrar** (autenticação), **como cifrar o tráfego** (chaves de sessão) e **como impedir que terceiros falem pelo AP** (proteção dos frames de gerência). O padrão chama o conjunto de **RSNA** (*Robust Security Network Association*), na IEEE Std 802.11-2024, cláusula 12.

**O que você aprende com este simulador.**

- Explicar por que toda autenticação do Wi-Fi termina numa PMK e como o 4-way handshake gera as chaves de sessão.
- Ler os campos do EAPOL-Key: Key Information, Key Replay Counter, nonces, MIC e Key Data.
- Comparar o PSK, o SAE, o modo empresarial (802.1X/EAP) e o OWE quanto à origem da PMK e ao que um observador consegue fazer.
- Reconhecer os riscos (senha fraca, rebaixamento, AP falso, desautenticação forjada) e as defesas.

### 2.2 Uma PMK, muitas origens

```mermaid
flowchart LR
  A["Senha da rede"] -- "PBKDF2 com o SSID" --> PSK["PSK"]
  A -- "troca SAE" --> SAE["PMK do SAE"]
  E["EAP no servidor RADIUS"] -- "MSK, primeiros 256 bits" --> ENT["PMK do EAP"]
  D["Diffie-Hellman na associação"] -- "OWE" --> OWE["PMK do OWE"]
  PSK --> PMK["PMK"]
  SAE --> PMK
  ENT --> PMK
  OWE --> PMK
  PMK -- "4-way handshake: ANonce e SNonce" --> PTK["PTK = KCK + KEK + TK"]
```

*Esquema 1 (a origem da PMK).* O que muda entre os modos é como a PMK nasce. O 4-way handshake é o mesmo em todos.

### 2.3 O 4-way handshake

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant A as AP
  A->>C: 1/4 ANonce (sem MIC)
  Note over C: deriva a PTK
  C->>A: 2/4 SNonce e MIC (KCK)
  Note over A: deriva a PTK e confere o MIC
  A->>C: 3/4 Install, GTK cifrada (KEK), MIC
  C->>A: 4/4 confirmação
  Note over C,A: instalam a TK e a porta controlada abre
```

*Esquema 2 (o 4-way handshake, 12.7.6).* A PMK nunca trafega. Cada lado prova que a conhece com o MIC, e os nonces novos fazem a PTK mudar a cada conexão.

### 2.4 Por que o SAE substitui o PSK

No PSK, as mensagens 1 e 2 bastam para conferir palpites de senha **fora do ar**. No SAE, cada lado se compromete com um único palpite (Commit) e prova a chave (Confirm); quem observa a troca não consegue testar palpites, e cada palpite exige uma nova troca com o AP (12.4.1). A PMK do SAE é nova a cada conexão, e conhecer a senha depois não revela PMKs antigas.

### 2.5 PMF

Sem PMF, uma Deauthentication com o endereço do AP derruba o cliente. Com a PMF negociada (MFPC=1 nos dois lados), os frames de gerência unicast vão protegidos com a TK, os sem proteção são descartados (12.6.17) e o cliente pode confirmar a associação com o SA Query (11.13).

### 2.6 O que cada modo e aba do simulador mostram

- **Modos:** *WPA2-Personal*, *SAE (WPA3-Personal)*, *Empresarial (802.1X)* e *PMF e OWE*.
- **Diagrama de sequência:** os frames 802.11, o EAPOL e o RADIUS; o 4-way handshake aparece em verde-azulado.
- **Aba Chaves:** a hierarquia da PMK à TK, com os valores ilustrativos do cenário, e o que aconteceu com cada chave até o instante atual.
- **Aba Comparação:** os modos lado a lado.

### 2.7 Limites do modelo e do diagrama

- Valores criptográficos ilustrativos, sem criptografia real. Sem ACKs nem disputa do meio.
- Uma cifra (CCMP-128) e o grupo 19. Sem FILS, PASN, OCV, proteção de beacons nem 802.11r.
- WPA2, WPA3 e Enhanced Open são programas de certificação da Wi-Fi Alliance; a especificação deles não foi conferida, e o simulador descreve só os mecanismos do IEEE.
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

- [Figura 6.1a](#61-modo-wpa2-personal): topologia do modo "WPA2-Personal", variante a
- [Figura 6.1b](#615-handshake-capturado-e-senha-fraca): topologia do modo "WPA2-Personal", variante b
- [Figura 6.2a](#62-modo-sae-wpa3-personal): topologia do modo "SAE (WPA3-Personal)", variante a
- [Figura 6.2b](#624-ap-falso-que-só-anuncia-psk): topologia do modo "SAE (WPA3-Personal)", variante b
- [Figura 6.3a](#63-modo-empresarial-8021x): topologia do modo "Empresarial (802.1X)", variante a
- [Figura 6.3b](#633-peap-sem-validar-o-certificado-do-servidor): topologia do modo "Empresarial (802.1X)", variante b
- [Figura 6.4a](#64-modo-pmf-e-owe): topologia do modo "PMF e OWE", variante a
- [Figura 6.4d](#643-ap-exige-pmf-e-o-cliente-não-tem): topologia do modo "PMF e OWE", variante d
- [Figura 6.4b](#644-rede-aberta-tudo-em-claro): topologia do modo "PMF e OWE", variante b
- [Figura 6.4c](#645-owe-cifra-sem-senha): topologia do modo "PMF e OWE", variante c

**Tipo B (sequência)**

- [Figura 6.1.1](#611-conexão-com-psk-4-way-handshake-completo): sequência de "Conexão com PSK: 4-way handshake completo"
- [Figura 6.1.2](#612-senha-errada-o-mic-da-mensagem-2-não-confere): sequência de "Senha errada: o MIC da mensagem 2 não confere"
- [Figura 6.1.3](#613-mensagem-3-perdida-e-repetida): sequência de "Mensagem 3 perdida e repetida"
- [Figura 6.1.4](#614-um-cliente-sai-e-o-ap-troca-a-gtk): sequência de "Um cliente sai e o AP troca a GTK"
- [Figura 6.1.5](#615-handshake-capturado-e-senha-fraca): sequência de "Handshake capturado e senha fraca"
- [Figura 6.1.6](#616-defesa-senha-longa-e-aleatória): sequência de "Defesa: senha longa e aleatória"
- [Figura 6.2.1](#621-sae-completo-commit-confirm-associação-e-4-way): sequência de "SAE completo: Commit, Confirm, associação e 4-way"
- [Figura 6.2.2](#622-senha-errada-o-confirm-não-confere): sequência de "Senha errada: o Confirm não confere"
- [Figura 6.2.3](#623-excesso-de-commits-e-o-token-anti-clogging): sequência de "Excesso de Commits e o token anti-clogging"
- [Figura 6.2.4](#624-ap-falso-que-só-anuncia-psk): sequência de "AP falso que só anuncia PSK"
- [Figura 6.2.5](#625-defesa-perfil-só-sae): sequência de "Defesa: perfil só SAE"
- [Figura 6.3.1](#631-eap-tls-certificados-nos-dois-lados): sequência de "EAP-TLS: certificados nos dois lados"
- [Figura 6.3.2](#632-peap-certificado-no-servidor-senha-no-cliente): sequência de "PEAP: certificado no servidor, senha no cliente"
- [Figura 6.3.3](#633-peap-sem-validar-o-certificado-do-servidor): sequência de "PEAP sem validar o certificado do servidor"
- [Figura 6.3.4](#634-defesa-validar-a-ca-e-o-nome-do-servidor): sequência de "Defesa: validar a CA e o nome do servidor"
- [Figura 6.3.5](#635-pmksa-em-cache-reconexão-sem-eap): sequência de "PMKSA em cache: reconexão sem EAP"
- [Figura 6.4.1](#641-sem-pmf-o-cliente-cai): sequência de "Sem PMF: o cliente cai"
- [Figura 6.4.2](#642-com-pmf-frame-descartado-e-sa-query): sequência de "Com PMF: frame descartado e SA Query"
- [Figura 6.4.3](#643-ap-exige-pmf-e-o-cliente-não-tem): sequência de "AP exige PMF e o cliente não tem"
- [Figura 6.4.4](#644-rede-aberta-tudo-em-claro): sequência de "Rede aberta: tudo em claro"
- [Figura 6.4.5](#645-owe-cifra-sem-senha): sequência de "OWE: cifra sem senha"

## 4. Abas da bancada

Cenário, Captura, Mensagem, Chaves, Comparação, Experimento, Referência e Log.

## 5. Configurações (campos do painel)

### 5.1 WPA2-Personal

- **O que acontece**. Valores: Conexão normal: 4-way handshake completo; Senha errada no cliente; Mensagem 3 perdida e repetida; Um cliente sai e o AP troca a GTK; Handshake capturado e teste de senhas fora do ar. Padrão: Conexão normal: 4-way handshake completo. Modos: WPA2-Personal.
  - Com PSK, a senha da rede gera a PMK, igual para todos os clientes.
  - **Conexão normal:** depois da associação, o 4-way handshake prova que os dois lados conhecem a PMK, sem enviá-la, e instala a PTK e a GTK (IEEE 802.11-2024, 12.7.6).
  - **Senha errada:** o MIC da mensagem 2 não confere. O AP descarta em silêncio, repete a mensagem 1 e, ao fim das tentativas, desautentica.
  - **Mensagem 3 perdida:** o AP repete a mensagem 3 com o Key Replay Counter incrementado.
  - **Cliente sai:** o AP pode trocar a GTK e a entrega aos que ficaram pelo handshake de grupo (12.7.7).
  - **Teste fora do ar:** nível defensivo. Mostra o que um observador passivo guarda do handshake e por que a senha fraca é o ponto fraco do PSK.
- **Senha da rede (teste fora do ar)**. Valores: Curta e comum (está em dicionários); Longa e aleatória (20 caracteres ou mais). Padrão: Curta e comum (está em dicionários). Modos: WPA2-Personal.
  - Vale para o cenário de teste fora do ar.
  - A senha passa pelo PBKDF2 com o SSID e 4096 iterações para virar o PSK (anexo J.4). O padrão adverte que senhas de menos de cerca de 20 caracteres dificilmente detêm ataques de dicionário (J.4.1).
  - A defesa estrutural é o SAE (modo WPA3-Personal), em que cada palpite exige uma troca com o AP.

### 5.2 SAE (WPA3-Personal)

- **O que acontece**. Valores: Conexão normal: Commit, Confirm, associação e 4-way; Senha errada no cliente; Excesso de Commits e o token anti-clogging; Rede mista PSK e SAE diante de um AP falso. Padrão: Conexão normal: Commit, Confirm, associação e 4-way. Modos: SAE (WPA3-Personal).
  - O SAE autentica com senha sem permitir teste de palpites fora do ar (12.4.1).
  - **Conexão normal:** dois Commits e dois Confirms em frames Authentication com algoritmo 3. A PMK sai da troca, nova a cada conexão.
  - **Senha errada:** o Confirm não confere e o AP não responde. A falha acontece antes da associação.
  - **Excesso de Commits:** nível defensivo. O AP passa a exigir um token ligado ao endereço de origem (12.4.6).
  - **Rede mista:** nível defensivo. Quando o perfil aceita PSK, um AP falso que só anuncia PSK obtém o handshake para testes fora do ar.
- **Perfil do cliente (rede mista)**. Valores: Aceita PSK ou SAE; Só SAE para esta rede (defesa). Padrão: Aceita PSK ou SAE. Modos: SAE (WPA3-Personal).
  - Vale para o cenário da rede mista.
  - **Aceita PSK ou SAE:** o cliente usa a AKM que o AP anunciar. Um AP falso pode anunciar só PSK e rebaixar a conexão.
  - **Só SAE:** o cliente ignora qualquer AP com esse SSID que não ofereça a AKM 8 (SAE).

### 5.3 Modo empresarial (802.1X)

- **O que acontece**. Valores: EAP-TLS: certificados nos dois lados; PEAP: certificado no servidor, senha no cliente; AP falso com o SSID corporativo (PEAP); Reconexão com PMKSA em cache. Padrão: EAP-TLS: certificados nos dois lados. Modos: Empresarial (802.1X).
  - O EAP autentica cada usuário; a PMK sai da MSK do método.
  - **EAP-TLS e PEAP:** o EAP vai em EAPOL até o AP e em RADIUS até o servidor. A MSK gera a PMK, única por usuário e sessão (12.7.1.3).
  - **AP falso:** nível defensivo. Mostra o efeito de não validar o certificado do servidor.
  - **PMKSA em cache:** o cliente envia o PMKID na associação e o AP pula o EAP (12.6.8.3).
- **Validação do servidor (AP falso)**. Valores: Não valida o certificado; Valida a CA e o nome do servidor (defesa). Padrão: Não valida o certificado. Modos: Empresarial (802.1X).
  - Vale para o cenário do AP falso.
  - Sem validação, o cliente abre o túnel com qualquer servidor e entrega a credencial dentro dele.
  - Com a CA e o nome do servidor configurados, e sem permitir que o usuário aceite um certificado novo, o cliente interrompe o túnel.

### 5.4 PMF e OWE

- **O que acontece**. Valores: Desautenticação forjada; AP exige PMF e o cliente não tem; Rede sem senha: aberta ou OWE. Padrão: Desautenticação forjada. Modos: PMF e OWE.
  - A PMF (802.11w, hoje na 802.11-2024) protege frames de gerência; o OWE cifra redes sem senha.
  - **Desautenticação forjada:** nível defensivo. Sem PMF, um frame com o endereço do AP derruba o cliente. Com PMF, o frame é descartado (12.6.17) e o cliente confere a associação com o SA Query (11.13).
  - **AP exige PMF:** com MFPR=1 no AP e MFPC=0 no cliente, a associação não acontece (Tabela 12-5).
  - **Aberta ou OWE:** compara a rede aberta com o OWE (12.14; [RFC 8110](https://www.rfc-editor.org/rfc/rfc8110)).
- **PMF negociada (desautenticação forjada)**. Valores: caixa de seleção. Padrão: não. Modos: PMF e OWE.
  - Proteção dos frames de gerência.
  - Negociada quando os dois lados anunciam MFPC=1 no RSNE (12.6.17, nota 1). Com ela, Deauthentication, Disassociation e Actions robustas unicast vão protegidas com a TK.
- **Rede sem senha**. Valores: Aberta; OWE (Enhanced Open). Padrão: Aberta. Modos: PMF e OWE.
  - Vale para o cenário da rede sem senha.
  - **Aberta:** nada é cifrado no ar.
  - **OWE:** uma troca Diffie-Hellman na associação gera a PMK, e o 4-way handshake instala as chaves. Cifra, mas não autentica o AP ([RFC 8110](https://www.rfc-editor.org/rfc/rfc8110), seção 7).

## 6. Cenários

### 6.1 Modo: WPA2-Personal

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>ponto de acesso (autenticador)")
  n_stb["Cliente B<br/>outro cliente da rede"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_stb -- "rádio" --- n_ap
```

*Figura 6.1a (Tipo A, topologia).* Elementos do modo "WPA2-Personal": Notebook (cliente (suplicante)); AP-01 (ponto de acesso (autenticador)); Cliente B (outro cliente da rede). Vale para os cenários (6.1.1 a 6.1.4).

> **Grupo:** WPA2-Personal: o handshake de quatro vias

No WPA2-Personal, a senha da rede gera o PSK, que é a própria PMK. O 4-way handshake (IEEE 802.11-2024, 12.7.6) prova que os dois lados conhecem a PMK, deriva a PTK com nonces novos e instala as chaves antes de abrir a porta controlada.

#### 6.1.1 Conexão com PSK: 4-way handshake completo

*A PMK nunca trafega; a PTK sai de nonces novos.*

**Configuração aplicada:** O que acontece = ok

Depois da autenticação aberta e da associação, a **porta controlada** continua fechada. O AP e o Notebook trocam as quatro mensagens EAPOL-Key: provam que conhecem a mesma PMK, sem enviá-la, derivam a **PTK** e instalam as chaves. Só então os dados passam, cifrados.

**Conceito.** No WPA2-Personal, a senha passa pelo PBKDF2 com o SSID e 4096 iterações e vira o PSK, de 256 bits (anexo J.4); o PSK é a PMK. Depois da associação, o AP envia o ANonce (mensagem 1). O cliente gera o SNonce, deriva a PTK com a PMK, os dois nonces e os dois endereços (12.7.1.3) e responde com o SNonce e um MIC calculado com a KCK (mensagem 2). O AP deriva a mesma PTK e confere o MIC. Na mensagem 3, o AP manda instalar as chaves e entrega a GTK cifrada com a KEK; a mensagem 4 confirma. A porta controlada só abre no fim.

**O que observar**

- A mensagem 1 não tem MIC: o AP ainda não tem a PTK.
- O Key Replay Counter da resposta repete o da mensagem que ela responde.
- O bit Secure só aparece nas mensagens 3 e 4.
- A aba Chaves mostra a PTK dividida em KCK, KEK e TK.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_ap: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_ap: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.1.1 (Tipo B, sequência).* Mensagens do cenário "Conexão com PSK: 4-way handshake completo", na ordem do tempo, entre Notebook, AP-01: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |
| EAPOL-Key 3/4 | Install, a GTK cifrada com a KEK e o MIC | AP para Notebook |
| EAPOL-Key 4/4 | a confirmação | Notebook para AP |

**Por que importa.** É o mecanismo comum ao WPA2 e ao WPA3: toda forma de autenticação termina numa PMK, e o 4-way handshake transforma a PMK em chaves de sessão.

#### 6.1.2 Senha errada: o MIC da mensagem 2 não confere

*Senha errada aparece como MIC inválido, em silêncio.*

**Configuração aplicada:** O que acontece = senha

O Notebook tem outra senha, logo outro PSK e outra PTK. O AP recalcula o **MIC** da mensagem 2, que não confere, e descarta em silêncio. Repete a mensagem 1 com o contador incrementado e, esgotadas as tentativas, envia uma **Deauthentication**.

**Conceito.** Com outra senha, o cliente tem outro PSK e calcula o MIC da mensagem 2 com outra KCK. O AP descarta a mensagem em silêncio (12.7.6.3), espera e repete a mensagem 1 com o contador incrementado: 100 ms na primeira espera, metade do Listen Interval na segunda e o Listen Interval nas seguintes (12.7.6.6). Depois de dot11RSNAConfigPairwiseUpdateCount transmissões (padrão 3) e da espera final, desautentica o cliente.

**O que observar**

- O AP não avisa que o MIC falhou.
- O SNonce é o mesmo nas repetições.
- O motivo da Deauthentication descreve o prazo esgotado, não a senha errada.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_ap: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_ap: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 1/4 (repetida)
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 1/4 (repetida)
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: Deauthentication
```

*Figura 6.1.2 (Tipo B, sequência).* Mensagens do cenário "Senha errada: o MIC da mensagem 2 não confere", na ordem do tempo, entre Notebook, AP-01: 12 mensagens, numeradas de 1 a 12 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAPOL-Key 1/4 (repetida) | contador incrementado | AP para Notebook |
| EAPOL-Key 2/4 | MIC calculado com a KCK errada | Notebook para AP |
| Deauthentication | motivo 15, prazo do 4-way handshake | AP para Notebook |

**Por que importa.** Explica o sintoma mais comum de suporte: "conecta e cai". A causa só aparece no log do AP, como falha de MIC ou prazo esgotado.

#### 6.1.3 Mensagem 3 perdida e repetida

*O contador de repetição separa repetição legítima de reenvio malicioso.*

**Configuração aplicada:** O que acontece = perda3

A mensagem 3 se perde. Depois de 100 ms sem a mensagem 4, o AP a repete com o **Key Replay Counter** incrementado. O cliente aceita, porque o contador é maior que o último visto, e responde com o mesmo valor.

**Conceito.** O Key Replay Counter começa em zero na associação e o AP o incrementa a cada EAPOL-Key (12.7.2, alínea d). O cliente descarta mensagens com contador menor ou igual ao último visto. A mensagem 3 repetida leva um contador maior e é aceita; a mensagem 4 repete esse valor.

**O que observar**

- A primeira mensagem 3 aparece como perdida.
- A repetição sai 100 ms depois, com contador maior.
- A mensagem 4 usa o contador da mensagem 3 que foi aceita.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_ap: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_ap: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap -x n_sta: EAPOL-Key 3/4
  n_ap ->> n_sta: EAPOL-Key 3/4 (repetida)
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.1.3 (Tipo B, sequência).* Mensagens do cenário "Mensagem 3 perdida e repetida", na ordem do tempo, entre Notebook, AP-01: 11 mensagens, numeradas de 1 a 11 na ordem da comunicação (em 4 fases; 1 perdida). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAPOL-Key 3/4 (perdida) | contador 2 | AP para Notebook |
| EAPOL-Key 3/4 (repetida) | contador 3 | AP para Notebook |
| EAPOL-Key 4/4 | contador 3 | Notebook para AP |

**Por que importa.** O Wi-Fi perde frames. O contador permite repetir sem abrir espaço para reenvio de mensagens antigas.

> **Grupo:** WPA2-Personal: chave de grupo

O tráfego de grupo usa uma chave compartilhada por todos os clientes, a GTK. O handshake de grupo (12.7.7) entrega uma GTK nova sem refazer o 4-way handshake.

#### 6.1.4 Um cliente sai e o AP troca a GTK

*Quem sai leva a GTK antiga; o AP pode trocá-la.*

**Configuração aplicada:** O que acontece = grupo

O Cliente B sai da rede, mas ainda conhece a **GTK**, a chave do tráfego de grupo. O AP gera uma GTK nova e a entrega ao Notebook pelo **handshake de grupo**, cifrada com a KEK da PTK dele.

**Conceito.** A GTK é comum a todos os clientes do BSS. Quem sai continua conhecendo a GTK atual. O autenticador pode trocar a GTK quando um cliente se desassocia (12.7.1.4) e a entrega aos que ficaram pelo handshake de grupo (12.7.7): a mensagem 1 leva a GTK nova cifrada com a KEK de cada cliente, e a mensagem 2 confirma.

**O que observar**

- A Disassociation do Cliente B com o motivo 8.
- A GTK nova vai cifrada com a KEK do Notebook, que o Cliente B não conhece.
- O broadcast seguinte usa o Key ID 2.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_stb as Cliente B<br/>outro cliente da rede
  Note over n_sta,n_stb: Um cliente sai da rede
  n_stb ->> n_ap: Disassociation
  Note over n_sta,n_stb: Handshake de grupo (12.7.7)
  n_ap ->> n_sta: EAPOL-Key Grupo 1/2
  n_sta ->> n_ap: EAPOL-Key Grupo 2/2
  n_ap ->> n_sta: Dados de grupo (Key ID 2)
```

*Figura 6.1.4 (Tipo B, sequência).* Mensagens do cenário "Um cliente sai e o AP troca a GTK", na ordem do tempo, entre Notebook, AP-01, Cliente B: 4 mensagens, numeradas de 1 a 4 na ordem da comunicação (em 3 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Disassociation | motivo 8, saída do BSS | Cliente B para AP |
| EAPOL-Key Grupo 1/2 | GTK nova cifrada | AP para Notebook |
| EAPOL-Key Grupo 2/2 | confirmação | Notebook para AP |

**Por que importa.** Mostra por que a chave de grupo precisa de um ciclo de vida próprio, separado da PTK.

> **Grupo:** Risco do PSK: senha testada fora do ar

As mensagens 1 e 2 do handshake bastam para conferir palpites de senha sem contato com a rede. Nível defensivo: aviso, efeito e defesa.

#### 6.1.5 Handshake capturado e senha fraca

*As mensagens 1 e 2 bastam para conferir palpites.*

**Configuração aplicada:** O que acontece = dic; Senha da rede (teste fora do ar) = fraca

Um observador passivo guarda as mensagens 1 e 2. Elas bastam para **conferir palpites de senha fora do ar**, sem contato com a rede. Uma senha curta e comum cai, e com ela as chaves da sessão.

**Conceito.** Com o SSID, os dois endereços, o ANonce, o SNonce e o MIC da mensagem 2, cada palpite de senha pode ser conferido fora do ar: o palpite gera um PSK, o PSK gera uma KCK, e a KCK gera um MIC comparável ao capturado. A rede não participa e não tem como limitar as tentativas. O padrão adverte que senhas de menos de cerca de 20 caracteres dificilmente detêm ataques de dicionário (anexo J.4.1). Descoberta a senha, quem guardou os nonces obtém a PTK da sessão capturada. O simulador mostra apenas o efeito, sem ferramentas nem procedimento.

**O que observar**

- O observador não transmite nada.
- A fase fora do ar está fora de escala.
- A aba Chaves marca o material exposto.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>ponto de acesso (autenticador)")
  n_att["Observador passivo<br/>só escuta o ar"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.1b (Tipo A, topologia).* Elementos do modo "WPA2-Personal": Notebook (cliente (suplicante)); AP-01 (ponto de acesso (autenticador)); Observador passivo (só escuta o ar). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.1.5 e 6.1.6).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_att as Observador passivo<br/>só escuta o ar
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.1.5 (Tipo B, sequência).* Mensagens do cenário "Handshake capturado e senha fraca", na ordem do tempo, entre Notebook, AP-01, Observador passivo: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 5 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |

**Por que importa.** É a fraqueza estrutural do PSK: toda a segurança depende da força de uma senha compartilhada.

#### 6.1.6 Defesa: senha longa e aleatória

*Senha longa e aleatória, ou SAE.*

**Configuração aplicada:** O que acontece = dic; Senha da rede (teste fora do ar) = longa

A mesma captura, mas a senha é longa e aleatória. Nenhum palpite confere. A defesa estrutural é o **SAE**, em que cada palpite exige uma troca com o AP.

**Conceito.** A captura é a mesma, mas a senha é longa e aleatória e não está em dicionários. O espaço de busca é grande demais. A solução estrutural é o SAE, em que observar a troca não permite testar palpites fora do ar (12.4.1).

**O que observar**

- O handshake capturado é idêntico ao do cenário anterior.
- O resultado depende só da senha.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_att as Observador passivo<br/>só escuta o ar
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.1.6 (Tipo B, sequência).* Mensagens do cenário "Defesa: senha longa e aleatória", na ordem do tempo, entre Notebook, AP-01, Observador passivo: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 5 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "WPA2-Personal", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |

**Por que importa.** Mostra a defesa possível no WPA2-Personal e motiva o SAE.

### 6.2 Modo: SAE (WPA3-Personal)

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>ponto de acesso (autenticador)")
  n_att["Equipamento de terceiro<br/>envia Commits com endereços forjados"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.2a (Tipo A, topologia).* Elementos do modo "SAE (WPA3-Personal)": Notebook (cliente (suplicante)); AP-01 (ponto de acesso (autenticador)); Equipamento de terceiro (envia Commits com endereços forjados). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.2.1 a 6.2.3).

> **Grupo:** SAE: autenticação por senha sem dicionário fora do ar

O SAE (12.4) é uma troca de chaves autenticada por senha, variante do Dragonfly ([RFC 7664](https://www.rfc-editor.org/rfc/rfc7664)). Observar a troca não permite testar palpites fora do ar: cada palpite exige uma troca com o AP.

#### 6.2.1 SAE completo: Commit, Confirm, associação e 4-way

*Dois Commits, dois Confirms, e a PMK sai da troca.*

**Configuração aplicada:** O que acontece = ok

Antes da associação, o Notebook e o AP trocam dois **Commits** e dois **Confirms** em frames Authentication com algoritmo 3. A PMK sai da troca, nova a cada conexão. Depois vêm a associação, com PMF exigida, e o 4-way handshake.

**Conceito.** O SAE (12.4) é uma variante do Dragonfly, uma troca de chaves autenticada por senha. Na troca de compromisso, cada lado envia um Commit (algoritmo 3, sequência 1) com um escalar e um elemento derivados da senha, comprometendo-se com um único palpite. Na confirmação, cada lado envia um Confirm (sequência 2) que prova ter chegado à mesma chave (12.4.5). A PMK é nova a cada troca: comprometer uma PMK antiga ou a senha não revela outras PMKs (12.4.1). Depois vêm a associação e o 4-way handshake, com o PMKID do SAE na mensagem 1.

**O que observar**

- O SAE acontece antes da associação, em frames Authentication.
- Os dois lados enviam Commit e Confirm: são pares, sem papel fixo.
- O RSNE anuncia a AKM 8 e MFPR=1.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: SAE: troca de compromisso (Commit)
  n_sta ->> n_ap: SAE Commit
  n_ap ->> n_sta: SAE Commit
  Note over n_sta,n_ap: SAE: confirmação (Confirm)
  n_sta ->> n_ap: SAE Confirm
  n_ap ->> n_sta: SAE Confirm
  Note over n_sta,n_ap: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_ap: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.2.1 (Tipo B, sequência).* Mensagens do cenário "SAE completo: Commit, Confirm, associação e 4-way", na ordem do tempo, entre Notebook, AP-01: 12 mensagens, numeradas de 1 a 12 na ordem da comunicação (em 5 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "SAE (WPA3-Personal)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| SAE Commit | escalar e elemento (grupo 19) | nos dois sentidos |
| SAE Confirm | prova da chave | nos dois sentidos |
| Association Request | AKM 8 (SAE) | Notebook para AP |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |
| EAPOL-Key 3/4 | Install, a GTK cifrada com a KEK e o MIC | AP para Notebook |
| EAPOL-Key 4/4 | a confirmação | Notebook para AP |

**Por que importa.** É a autenticação do WPA3-Personal. Resolve o teste de senhas fora do ar do PSK.

#### 6.2.2 Senha errada: o Confirm não confere

*Cada palpite custa uma troca com o AP.*

**Configuração aplicada:** O que acontece = senha

O Confirm do Notebook não confere. O AP encerra a instância e **não responde**. O cliente repete o Confirm e desiste. Cada palpite errado custou uma troca com o AP.

**Conceito.** Com a senha errada, o Confirm do cliente não confere com o verificador do AP (12.4.5.6). O AP marca BadAuth, encerra a instância e não responde. O cliente repete o Confirm quando o temporizador t0 expira (dot11RSNASAERetransPeriod, padrão 2000 ms) e desiste quando o contador Sync passa de dot11RSNASAESync (12.4.8.6.5). Nada chega à associação. Quem observou a troca não consegue testar outros palpites: cada um exige uma nova troca (12.4.1).

**O que observar**

- A falha acontece antes da associação.
- O AP não responde ao Confirm inválido.
- O limite de repetições é uma capacidade do equipamento: o valor é ilustrativo.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: SAE: troca de compromisso (Commit)
  n_sta ->> n_ap: SAE Commit
  n_ap ->> n_sta: SAE Commit
  Note over n_sta,n_ap: SAE: confirmação (Confirm)
  n_sta ->> n_ap: SAE Confirm
  n_sta ->> n_ap: SAE Confirm (repetido)
  n_sta ->> n_ap: SAE Confirm (repetido)
```

*Figura 6.2.2 (Tipo B, sequência).* Mensagens do cenário "Senha errada: o Confirm não confere", na ordem do tempo, entre Notebook, AP-01: 6 mensagens, numeradas de 1 a 6 na ordem da comunicação (em 3 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "SAE (WPA3-Personal)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| SAE Commit | nos dois sentidos |  |
| SAE Confirm | não confere | Notebook para AP |
| SAE Confirm (repetido) | ignorado | Notebook para AP |

**Por que importa.** Compara com o PSK: lá, a senha errada só aparece no 4-way handshake e o handshake capturado serve para testes fora do ar.

> **Grupo:** SAE: excesso de pedidos

Cada Commit custa ao AP um cálculo caro. O token anti-clogging (12.4.6) limita o efeito de Commits com endereços forjados. Nível defensivo: aviso, efeito e defesa.

#### 6.2.3 Excesso de Commits e o token anti-clogging

*O token separa quem recebe frames de quem só os inventa.*

**Configuração aplicada:** O que acontece = clog

Commits com endereços de origem inventados enchem o AP de instâncias abertas. Ao atingir o limite, o AP responde aos Commits com um **token** ligado ao endereço de origem, sem fazer o cálculo caro. O cliente legítimo repete o Commit com o token e segue.

**Conceito.** Processar um Commit exige um cálculo caro. Commits com endereços forjados poderiam esgotar o AP. Quando o contador Open atinge dot11RSNASAEAntiCloggingThreshold, o AP responde a cada Commit com o status 76 (ANTI_CLOGGING_TOKEN_REQUIRED) e um token ligado ao endereço de origem, sem guardar estado (12.4.6). Só quem recebe frames naquele endereço repete o Commit com o token.

**O que observar**

- Os Commits forjados usam endereços inventados.
- O AP responde ao Notebook com o status 76 e o token.
- O Commit com o token é aceito.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_att as Equipamento de terceiro<br/>envia Commits com endereços forjados
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_att: Excesso de Commits (12.4.6)
  n_att ->> n_ap: SAE Commit (origem forjada 1)
  n_att ->> n_ap: SAE Commit (origem forjada 2)
  n_att ->> n_ap: SAE Commit (origem forjada 3)
  n_att ->> n_ap: SAE Commit (origem forjada 4)
  n_att ->> n_ap: SAE Commit (origem forjada 5)
  Note over n_sta,n_att: SAE: troca de compromisso (Commit)
  n_sta ->> n_ap: SAE Commit
  n_ap ->> n_sta: SAE Commit (pede token)
  n_sta ->> n_ap: SAE Commit (com token)
  n_ap ->> n_sta: SAE Commit
  Note over n_sta,n_att: SAE: confirmação (Confirm)
  n_sta ->> n_ap: SAE Confirm
  n_ap ->> n_sta: SAE Confirm
```

*Figura 6.2.3 (Tipo B, sequência).* Mensagens do cenário "Excesso de Commits e o token anti-clogging", na ordem do tempo, entre Notebook, AP-01, Equipamento de terceiro: 12 mensagens, numeradas de 1 a 12 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "SAE (WPA3-Personal)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| SAE Commit (forjado) | endereço inventado | terceiro para AP |
| SAE Commit (pede token) | status 76 | AP para Notebook |
| SAE Commit (com token) | repetido com o token | Notebook para AP |

**Por que importa.** Mostra como um protocolo caro se protege contra excesso de pedidos sem bloquear o cliente legítimo.

> **Grupo:** Rede mista PSK e SAE

Uma rede que aceita PSK e SAE deixa a escolha ao cliente. Se o perfil do cliente também aceitar as duas, um AP falso pode rebaixar a conexão para PSK. Nível defensivo: aviso, efeito e defesa.

#### 6.2.4 AP falso que só anuncia PSK

*Aceitar PSK abre a porta ao rebaixamento.*

**Configuração aplicada:** O que acontece = trans; Perfil do cliente (rede mista) = none

A rede legítima aceita PSK e SAE. Um AP falso com o mesmo SSID anuncia só **PSK**. O perfil do Notebook aceita PSK, e ele entrega ao AP falso as mensagens 1 e 2 do handshake: material para testar a senha fora do ar.

**Conceito.** Uma rede que anuncia as AKMs 2 (PSK) e 8 (SAE) no mesmo RSNE atende clientes antigos e novos. Se o perfil do cliente também aceita as duas, um AP falso com o mesmo SSID que anuncia só PSK é aceito. O cliente deriva o PSK da senha e responde à mensagem 1 com o SNonce e o MIC. O AP falso não conhece a senha e não completa o handshake, mas fica com o material para testes fora do ar, como no WPA2-Personal.

**O que observar**

- Os dois beacons anunciam o mesmo SSID.
- A mensagem 3 nunca chega.
- Para o usuário, foi só uma falha de conexão.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>anuncia PSK e SAE (modo misto)")
  n_att["AP falso<br/>mesmo SSID, só PSK"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.2b (Tipo A, topologia).* Elementos do modo "SAE (WPA3-Personal)": Notebook (cliente (suplicante)); AP-01 (anuncia PSK e SAE (modo misto)); AP falso (mesmo SSID, só PSK). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.2.4 e 6.2.5).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>anuncia PSK e SAE (modo misto)
  participant n_att as AP falso<br/>mesmo SSID, só PSK
  n_ap ->> n_sta: Beacon
  n_att ->> n_sta: Beacon (AP falso)
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_att: Authentication (Open, 1)
  n_att ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_att: Association Request
  n_att ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_att ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_att: EAPOL-Key 2/4
```

*Figura 6.2.4 (Tipo B, sequência).* Mensagens do cenário "AP falso que só anuncia PSK", na ordem do tempo, entre Notebook, AP-01, AP falso: 8 mensagens, numeradas de 1 a 8 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "SAE (WPA3-Personal)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Beacon (AP falso) | só AKM 2 (PSK) | AP falso para Notebook |
| EAPOL-Key 1/4 | ANonce do AP falso | AP falso para Notebook |
| EAPOL-Key 2/4 | SNonce e MIC | Notebook para AP falso |

**Por que importa.** A rede mista é comum na migração para o WPA3. O risco está no perfil do cliente.

#### 6.2.5 Defesa: perfil só SAE

*O perfil decide a AKM, não o beacon.*

**Configuração aplicada:** O que acontece = trans; Perfil do cliente (rede mista) = def

O perfil do Notebook exige SAE para esta rede. O AP falso, que só oferece PSK, é **ignorado**, e a conexão usa SAE com o AP legítimo.

**Conceito.** Com o perfil restrito à AKM 8 para esta rede, o cliente ignora o AP falso, que só oferece PSK, e usa SAE com o AP legítimo. Manter a rede mista por pouco tempo e passar os clientes para SAE reduz a exposição.

**O que observar**

- O beacon do AP falso aparece, mas o cliente não responde a ele.
- A conexão segue com SAE e PMF.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>anuncia PSK e SAE (modo misto)
  participant n_att as AP falso<br/>mesmo SSID, só PSK
  n_ap ->> n_sta: Beacon
  n_att ->> n_sta: Beacon (AP falso)
  Note over n_sta,n_att: SAE com o AP legítimo
  n_sta ->> n_ap: SAE Commit
  n_ap ->> n_sta: SAE Commit
  n_sta ->> n_ap: SAE Confirm
  n_ap ->> n_sta: SAE Confirm
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.2.5 (Tipo B, sequência).* Mensagens do cenário "Defesa: perfil só SAE", na ordem do tempo, entre Notebook, AP-01, AP falso: 13 mensagens, numeradas de 1 a 13 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "SAE (WPA3-Personal)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| SAE Commit | com o AP legítimo |  |
| SAE Confirm | com o AP legítimo |  |

**Por que importa.** Mostra que a defesa contra o rebaixamento fica no cliente.

### 6.3 Modo: Empresarial (802.1X)

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>ponto de acesso (autenticador)")
  n_srv("RADIUS<br/>servidor de autenticação")
  n_sta -- "rádio, RSNA" --- n_ap
  n_ap -- "RADIUS UDP/1812" --- n_srv
```

*Figura 6.3a (Tipo A, topologia).* Elementos do modo "Empresarial (802.1X)": Notebook (cliente (suplicante)); AP-01 (ponto de acesso (autenticador)); RADIUS (servidor de autenticação). Vale para os cenários (6.3.1 e 6.3.2; 6.3.5).

> **Grupo:** Modo empresarial: EAP e a PMK por usuário

No modo empresarial, o 802.1X e o EAP autenticam cada usuário num servidor RADIUS. A PMK sai da MSK do método EAP (12.7.1.3): é diferente para cada usuário e cada sessão.

#### 6.3.1 EAP-TLS: certificados nos dois lados

*A PMK sai da MSK, uma por usuário e sessão.*

**Configuração aplicada:** O que acontece = tls

O AP pede a identidade e repassa o EAP ao servidor **RADIUS**. Ao fim do EAP-TLS, o servidor envia a **MSK** ao AP no Access-Accept. A PMK são os primeiros 256 bits da MSK, e o 4-way handshake instala as chaves.

**Conceito.** No modo empresarial, a autenticação 802.11 é o sistema aberto. Depois da associação, o AP, como autenticador 802.1X, pede a identidade em EAPOL e repassa o EAP ao servidor RADIUS. No EAP-TLS, os dois lados se autenticam por certificado. Ao fim, o servidor exporta a MSK ([RFC 5216](https://www.rfc-editor.org/rfc/rfc5216), seção 2.3) e a envia ao AP nos atributos MS-MPPE-Recv-Key e MS-MPPE-Send-Key; a PMK são os primeiros 256 bits da MSK (12.7.1.3). O 4-way handshake é o mesmo do PSK.

**O que observar**

- O EAP viaja em EAPOL no ar e em RADIUS na rede cabeada.
- O Access-Accept leva a MSK ao AP.
- A aba Chaves mostra a PMK extraída da MSK.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_srv as RADIUS<br/>servidor de autenticação
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_srv: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_srv: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_srv: EAP sobre EAPOL e RADIUS
  n_ap ->> n_sta: EAP-Request/Identity
  n_sta ->> n_ap: EAP-Response/Identity
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/EAP-TLS (Start)
  n_sta ->> n_ap: EAP-Response/EAP-TLS (ClientHello)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/EAP-TLS (ServerHello, Certificate, CertificateRequest)
  n_sta ->> n_ap: EAP-Response/EAP-TLS (Certificate, CertificateVerify, Finished)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/EAP-TLS (Finished)
  n_sta ->> n_ap: EAP-Response/EAP-TLS (confirmação)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Accept
  n_ap ->> n_sta: EAP-Success
  Note over n_sta,n_srv: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.3.1 (Tipo B, sequência).* Mensagens do cenário "EAP-TLS: certificados nos dois lados", na ordem do tempo, entre Notebook, AP-01, RADIUS: 27 mensagens, numeradas de 1 a 27 na ordem da comunicação (em 5 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "Empresarial (802.1X)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAP-Request/Identity | o AP pede a identidade | AP para Notebook |
| Access-Request e Access-Challenge | o EAP-TLS | AP e RADIUS |
| Access-Accept | com a MSK | RADIUS para AP |
| EAP-Success | fim do EAP | AP para Notebook |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |
| EAPOL-Key 3/4 | Install, a GTK cifrada com a KEK e o MIC | AP para Notebook |
| EAPOL-Key 4/4 | a confirmação | Notebook para AP |

**Por que importa.** Sem senha compartilhada: cada usuário tem a própria PMK, e desligar um usuário não exige trocar a senha de todos.

#### 6.3.2 PEAP: certificado no servidor, senha no cliente

*Senha do usuário dentro de um túnel TLS.*

**Configuração aplicada:** O que acontece = peap

O servidor se autentica por certificado e abre um **túnel TLS**. Dentro dele, o usuário prova a senha. A PMK também sai da MSK.

**Conceito.** No PEAP, o servidor se autentica por certificado e abre um túnel TLS; dentro dele, o usuário prova a senha com MSCHAPv2. A PMK também sai da MSK. O PEAP não é um padrão da IETF, e o simulador agrupa as mensagens do túnel.

**O que observar**

- A identidade externa é anônima.
- As rodadas de dentro do túnel aparecem em verde-azulado.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_srv as RADIUS<br/>servidor de autenticação
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_srv: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_srv: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_srv: EAP sobre EAPOL e RADIUS
  n_ap ->> n_sta: EAP-Request/Identity
  n_sta ->> n_ap: EAP-Response/Identity
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/PEAP (Start)
  n_sta ->> n_ap: EAP-Response/PEAP (ClientHello)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/PEAP (ServerHello, Certificate)
  n_sta ->> n_ap: EAP-Response/PEAP (troca de chaves, Finished)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/PEAP (Finished + desafio MSCHAPv2)
  n_sta ->> n_ap: EAP-Response/PEAP (resposta MSCHAPv2)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Challenge
  n_ap ->> n_sta: EAP-Request/PEAP (MSCHAPv2 Success)
  n_sta ->> n_ap: EAP-Response/PEAP (confirmação)
  n_ap ->> n_srv: Access-Request
  n_srv ->> n_ap: Access-Accept
  n_ap ->> n_sta: EAP-Success
  Note over n_sta,n_srv: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.3.2 (Tipo B, sequência).* Mensagens do cenário "PEAP: certificado no servidor, senha no cliente", na ordem do tempo, entre Notebook, AP-01, RADIUS: 31 mensagens, numeradas de 1 a 31 na ordem da comunicação (em 5 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "Empresarial (802.1X)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAP-Request/PEAP (ServerHello, Certificate) | o certificado do servidor | AP para Notebook |
| EAP-Response/PEAP (resposta MSCHAPv2) | a prova da senha, no túnel | Notebook para AP |

**Por que importa.** É o método mais comum em redes sem certificados de cliente. Prepara o cenário do AP falso.

> **Grupo:** AP falso com o SSID corporativo

O túnel TLS do PEAP só protege se o cliente conferir com quem o abriu. Nível defensivo: aviso, efeito e defesa.

#### 6.3.3 PEAP sem validar o certificado do servidor

*O túnel protegeu o caminho, não o destino.*

**Configuração aplicada:** O que acontece = evil; Validação do servidor (AP falso) = none

Um AP falso anuncia o SSID corporativo e faz também o papel do servidor. O Notebook **não confere o certificado**, abre o túnel e entrega a identidade real e a prova da senha.

**Conceito.** Um equipamento de terceiro anuncia o SSID corporativo e faz o papel do AP e do servidor. Se o cliente não confere o certificado do servidor ([RFC 5216](https://www.rfc-editor.org/rfc/rfc5216), seção 5.3, para o EAP-TLS; o mesmo princípio vale para o PEAP), abre o túnel com ele e entrega a identidade real e a resposta MSCHAPv2, que permite tentar descobrir a senha fora do ar. O simulador mostra apenas o efeito, sem procedimento.

**O que observar**

- O certificado não termina na CA da organização.
- A resposta MSCHAPv2 aparece em vermelho: chegou ao destino errado.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_att["AP e servidor falsos<br/>mesmo SSID corporativo"]
  n_sta -- "rádio, mesmo SSID" --- n_att
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.3b (Tipo A, topologia).* Elementos do modo "Empresarial (802.1X)": Notebook (cliente (suplicante)); AP e servidor falsos (mesmo SSID corporativo). Vale para os cenários (6.3.3 e 6.3.4).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_att as AP e servidor falsos<br/>mesmo SSID corporativo
  n_att ->> n_sta: Beacon (AP falso)
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_att: Authentication (Open, 1)
  n_att ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_att: Association Request
  n_att ->> n_sta: Association Response
  Note over n_sta,n_att: EAP com o equipamento falso
  n_att ->> n_sta: EAP-Request/Identity
  n_sta ->> n_att: EAP-Response/Identity
  n_att ->> n_sta: EAP-Request/PEAP (Start)
  n_sta ->> n_att: EAP-Response/PEAP (ClientHello)
  n_att ->> n_sta: EAP-Request/PEAP (ServerHello, Certificate)
  n_sta ->> n_att: EAP-Response/PEAP (troca de chaves, Finished)
  n_att ->> n_sta: EAP-Request/PEAP (Finished + desafio MSCHAPv2)
  n_sta ->> n_att: EAP-Response/PEAP (resposta MSCHAPv2)
```

*Figura 6.3.3 (Tipo B, sequência).* Mensagens do cenário "PEAP sem validar o certificado do servidor", na ordem do tempo, entre Notebook, AP e servidor falsos: 13 mensagens, numeradas de 1 a 13 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "Empresarial (802.1X)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAP-Request/PEAP (ServerHello, Certificate) | certificado do equipamento falso | AP falso para Notebook |
| EAP-Response/PEAP (resposta MSCHAPv2) | a credencial, no túnel errado | Notebook para AP falso |

**Por que importa.** A validação do certificado do servidor é parte da segurança do modo empresarial, e não um detalhe.

#### 6.3.4 Defesa: validar a CA e o nome do servidor

*Validar a CA e o nome do servidor.*

**Configuração aplicada:** O que acontece = evil; Validação do servidor (AP falso) = def

O Notebook confere a cadeia até a CA configurada e o nome do servidor. Nada confere: ele **interrompe o túnel** e desautentica, sem enviar nenhuma credencial.

**Conceito.** Com a CA da organização e o nome do servidor RADIUS configurados no perfil, e sem permitir que o usuário aceite um certificado novo, o cliente recusa o certificado do equipamento falso e desautentica com o motivo 23 (802_1_X_AUTH_FAILED) antes de enviar qualquer credencial.

**O que observar**

- O cliente para na rodada do certificado.
- Nenhum dado do usuário sai do Notebook.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_att as AP e servidor falsos<br/>mesmo SSID corporativo
  n_att ->> n_sta: Beacon (AP falso)
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_att: Authentication (Open, 1)
  n_att ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_att: Association Request
  n_att ->> n_sta: Association Response
  Note over n_sta,n_att: EAP com o equipamento falso
  n_att ->> n_sta: EAP-Request/Identity
  n_sta ->> n_att: EAP-Response/Identity
  n_att ->> n_sta: EAP-Request/PEAP (Start)
  n_sta ->> n_att: EAP-Response/PEAP (ClientHello)
  n_att ->> n_sta: EAP-Request/PEAP (ServerHello, Certificate)
  n_sta ->> n_att: Deauthentication
```

*Figura 6.3.4 (Tipo B, sequência).* Mensagens do cenário "Defesa: validar a CA e o nome do servidor", na ordem do tempo, entre Notebook, AP e servidor falsos: 11 mensagens, numeradas de 1 a 11 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "Empresarial (802.1X)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| EAP-Request/PEAP (ServerHello, Certificate) | recusado | AP falso para Notebook |
| Deauthentication | motivo 23 | Notebook para AP falso |

**Por que importa.** É a configuração que fecha o risco do cenário anterior.

> **Grupo:** Reconexão rápida

Uma PMKSA guardada evita repetir o EAP inteiro ao voltar ao mesmo AP (12.6.8.3).

#### 6.3.5 PMKSA em cache: reconexão sem EAP

*PMKID na associação, e o EAP fica de fora.*

**Configuração aplicada:** O que acontece = cache

O Notebook volta a um AP onde já se autenticou. Envia o **PMKID** na associação; o AP encontra a PMKSA e vai direto ao 4-way handshake, **sem nenhuma mensagem RADIUS**.

**Conceito.** Um cliente pode guardar as PMKSAs que estabeleceu (12.6.8.3). Ao voltar a um AP com o qual tem uma PMKSA válida, ele faz a autenticação aberta e inclui o PMKID no RSNE da Association Request. Se o autenticador tem a PMKSA com a mesma AKM, começa o 4-way handshake logo depois da associação, com o PMKID na mensagem 1. Se não tem e a PMKSA veio do 802.1X, faz o EAP completo.

**O que observar**

- Nenhuma mensagem RADIUS.
- O PMKID aparece na Association Request e na mensagem 1.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_srv as RADIUS<br/>servidor de autenticação
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_srv: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_srv: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_srv: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.3.5 (Tipo B, sequência).* Mensagens do cenário "PMKSA em cache: reconexão sem EAP", na ordem do tempo, entre Notebook, AP-01, RADIUS: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "Empresarial (802.1X)", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Association Request | RSNE com o PMKID | Notebook para AP |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |
| EAPOL-Key 3/4 | Install, a GTK cifrada com a KEK e o MIC | AP para Notebook |
| EAPOL-Key 4/4 | a confirmação | Notebook para AP |

**Por que importa.** O EAP completo custa várias idas e voltas até o servidor. O cache reduz o tempo de reconexão.

### 6.4 Modo: PMF e OWE

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>ponto de acesso (autenticador)")
  n_att["Equipamento de terceiro<br/>fora do controle da rede"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.4a (Tipo A, topologia).* Elementos do modo "PMF e OWE": Notebook (cliente (suplicante)); AP-01 (ponto de acesso (autenticador)); Equipamento de terceiro (fora do controle da rede). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.4.1 e 6.4.2).

> **Grupo:** Desautenticação forjada

Sem PMF, os frames de gerência não provam a origem. Com PMF, os unicast vão protegidos com a TK (12.6.17). Nível defensivo: aviso, efeito e defesa.

#### 6.4.1 Sem PMF: o cliente cai

*Sem PMF, qualquer um fala pelo AP.*

**Configuração aplicada:** O que acontece = deauth; PMF negociada (desautenticação forjada) = não

Um terceiro envia uma **Deauthentication** com o endereço do AP. Sem PMF, nada prova quem a enviou: o Notebook apaga as chaves, cai e precisa refazer a conexão.

**Conceito.** Frames de gerência sem PMF não provam a origem: o FCS só detecta erros de transmissão. Uma Deauthentication com o endereço do AP no Address 2 faz o cliente apagar as chaves e voltar ao estado 1. Ele precisa refazer a autenticação, a associação e o 4-way handshake. O simulador mostra o efeito, sem procedimento.

**O que observar**

- O Address 2 da Deauthentication é o MAC do AP.
- Protected Frame=0.
- A aba Chaves mostra as chaves descartadas.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_att as Equipamento de terceiro<br/>fora do controle da rede
  Note over n_sta,n_att: Tráfego normal
  n_sta ->> n_ap: Dados (CCMP)
  Note over n_sta,n_att: Desautenticação forjada
  n_att ->> n_sta: Deauthentication (forjada)
  Note over n_sta,n_att: Reconexão
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.4.1 (Tipo B, sequência).* Mensagens do cenário "Sem PMF: o cliente cai", na ordem do tempo, entre Notebook, AP-01, Equipamento de terceiro: 11 mensagens, numeradas de 1 a 11 na ordem da comunicação (em 7 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "PMF e OWE", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Deauthentication (forjada) | motivo 7, sem proteção | terceiro para Notebook |
| Authentication, Association e 4-way | reconexão | Notebook e AP |

**Por que importa.** Mostra por que a proteção dos frames de gerência foi acrescentada ao padrão.

#### 6.4.2 Com PMF: frame descartado e SA Query

*Frame sem proteção é descartado; o SA Query confirma.*

**Configuração aplicada:** O que acontece = deauth; PMF negociada (desautenticação forjada) = sim

Com PMF negociada, o Notebook **descarta** a Deauthentication sem proteção e pergunta ao AP, com um **SA Query** protegido, se a associação ainda vale. O AP confirma e nada cai.

**Conceito.** Com PMF negociada (MFPC=1 nos dois lados), a STA não transmite e descarta Deauthentication e Disassociation unicast sem proteção (12.6.17). Ao receber uma com o motivo 6 ou 7, pode verificar a associação com o SA Query (11.13): envia um SA Query Request protegido a cada dot11AssociationSAQueryRetryTimeout (201 TU) até a resposta ou até dot11AssociationSAQueryMaximumTimeout (1000 TU). Com uma resposta válida, mantém a associação.

**O que observar**

- A Deauthentication forjada não tem efeito.
- O SA Query vai protegido nos dois sentidos.
- O identificador da resposta é o mesmo do pedido.

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>ponto de acesso (autenticador)
  participant n_att as Equipamento de terceiro<br/>fora do controle da rede
  Note over n_sta,n_att: Tráfego normal
  n_sta ->> n_ap: Dados (CCMP)
  Note over n_sta,n_att: Desautenticação forjada
  n_att ->> n_sta: Deauthentication (forjada)
  Note over n_sta,n_att: SA Query (11.13)
  n_sta ->> n_ap: SA Query Request
  n_ap ->> n_sta: SA Query Response
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.4.2 (Tipo B, sequência).* Mensagens do cenário "Com PMF: frame descartado e SA Query", na ordem do tempo, entre Notebook, AP-01, Equipamento de terceiro: 5 mensagens, numeradas de 1 a 5 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "PMF e OWE", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Deauthentication (forjada) | descartada | terceiro para Notebook |
| SA Query Request | protegido | Notebook para AP |
| SA Query Response | protegido | AP para Notebook |

**Por que importa.** É a defesa do padrão contra a desautenticação forjada.

> **Grupo:** Política de PMF

Os bits MFPC e MFPR do RSNE decidem se a PMF é negociada e se a associação pode acontecer (Tabela 12-5).

#### 6.4.3 AP exige PMF e o cliente não tem

*MFPR=1 recusa clientes sem PMF.*

**Configuração aplicada:** O que acontece = mfpr

O AP anuncia **MFPR=1** (PMF obrigatória). O Notebook antigo anuncia MFPC=0. Pela Tabela 12-5, a associação é **recusada**.

**Conceito.** O AP e o cliente usam a Tabela 12-5 e os bits MFPC e MFPR do RSNE para decidir se podem se associar. Um AP com MFPR=1 exige PMF; um cliente com MFPC=0 não a oferece; a associação não pode acontecer. O simulador usa o status 31 (ROBUST_MANAGEMENT_POLICY_VIOLATION). A exigência de PMF por programa de certificação (WPA2, WPA3) é definida pela Wi-Fi Alliance, cuja especificação não foi conferida neste simulador.

**O que observar**

- O beacon anuncia MFPC=1 e MFPR=1.
- A Association Request do cliente leva MFPC=0.
- A resposta é uma recusa.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente sem PMF (MFPC=0)"]
  n_ap("AP-01<br/>exige PMF (MFPR=1)")
  n_sta -- "rádio, RSNA" --- n_ap
```

*Figura 6.4d (Tipo A, topologia).* Elementos do modo "PMF e OWE": Notebook (cliente sem PMF (MFPC=0)); AP-01 (exige PMF (MFPR=1)). Vale para os cenários (6.4.3).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente sem PMF (MFPC=0)
  participant n_ap as AP-01<br/>exige PMF (MFPR=1)
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_ap: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_ap: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response (recusada)
```

*Figura 6.4.3 (Tipo B, sequência).* Mensagens do cenário "AP exige PMF e o cliente não tem", na ordem do tempo, entre Notebook, AP-01: 5 mensagens, numeradas de 1 a 5 na ordem da comunicação (em 3 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "PMF e OWE", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Association Request | MFPC=0 | Notebook para AP |
| Association Response (recusada) | status 31 | AP para Notebook |

**Por que importa.** Mostra o custo de exigir PMF: clientes antigos ficam de fora.

> **Grupo:** Redes sem senha

Uma rede aberta não cifra nada. O OWE (12.14; [RFC 8110](https://www.rfc-editor.org/rfc/rfc8110)) cifra sem senha, mas sem autenticar o AP.

#### 6.4.4 Rede aberta: tudo em claro

*Rede aberta: o ar é um meio compartilhado.*

**Configuração aplicada:** O que acontece = owe; Rede sem senha = aberta

Sem senha e sem cifra. Um observador passivo **lê o conteúdo** de todos os frames de dados.

**Conceito.** Sem RSNE, não há PMK nem chaves: os frames de dados vão com Protected Frame=0, e qualquer receptor no alcance lê o conteúdo que não estiver cifrado em camadas superiores.

**O que observar**

- Não há 4-way handshake.
- O frame de dados aparece em vermelho: em claro.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>rede aberta")
  n_att["Observador passivo<br/>só escuta o ar"]
  n_sta -- "rádio, sem cifra" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.4b (Tipo A, topologia).* Elementos do modo "PMF e OWE": Notebook (cliente (suplicante)); AP-01 (rede aberta); Observador passivo (só escuta o ar). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.4.4).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>rede aberta
  participant n_att as Observador passivo<br/>só escuta o ar
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  n_sta ->> n_ap: Dados (em claro)
```

*Figura 6.4.4 (Tipo B, sequência).* Mensagens do cenário "Rede aberta: tudo em claro", na ordem do tempo, entre Notebook, AP-01, Observador passivo: 6 mensagens, numeradas de 1 a 6 na ordem da comunicação (em 3 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "PMF e OWE", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Dados (em claro) | Protected Frame=0 | Notebook para AP |

**Por que importa.** Serve de comparação para o OWE.

#### 6.4.5 OWE: cifra sem senha

*Cifra sem senha, mas sem autenticação.*

**Configuração aplicada:** O que acontece = owe; Rede sem senha = owe

Com o **OWE**, o Notebook e o AP fazem uma troca Diffie-Hellman dentro da associação. A PMK sai dessa troca, o 4-way handshake instala as chaves e os dados vão cifrados. O OWE **não autentica** o AP.

**Conceito.** No OWE (802.11-2024, 12.14; [RFC 8110](https://www.rfc-editor.org/rfc/rfc8110)), o cliente envia uma chave pública Diffie-Hellman efêmera na Association Request e o AP responde com a dele na Association Response ([RFC 8110](https://www.rfc-editor.org/rfc/rfc8110), seção 4.3, que exige o grupo 19). A PMK é derivada do segredo compartilhado (seção 4.4), e o 4-way handshake instala as chaves. Um observador passivo só vê dados cifrados. O OWE não autentica: um AP falso também faria OWE (seção 7).

**O que observar**

- O elemento Diffie-Hellman Parameter nas duas mensagens de associação.
- O RSNE com a AKM 18.
- Os dados com Protected Frame=1.

```mermaid
flowchart LR
  n_sta["Notebook<br/>cliente (suplicante)"]
  n_ap("AP-01<br/>rede aberta com OWE")
  n_att["Observador passivo<br/>só escuta o ar"]
  n_sta -- "rádio, RSNA" --- n_ap
  n_att -. "rádio" .- n_sta
  classDef atacante fill:#fde2e2,stroke:#b42318,color:#111
  class n_att atacante
```

*Figura 6.4c (Tipo A, topologia).* Elementos do modo "PMF e OWE": Notebook (cliente (suplicante)); AP-01 (rede aberta com OWE); Observador passivo (só escuta o ar). Linhas tracejadas: enlaces alternativos, forjados ou caídos. Vale para os cenários (6.4.5).

```mermaid
sequenceDiagram
  autonumber
  participant n_sta as Notebook<br/>cliente (suplicante)
  participant n_ap as AP-01<br/>rede aberta com OWE
  participant n_att as Observador passivo<br/>só escuta o ar
  n_ap ->> n_sta: Beacon
  Note over n_sta,n_att: Autenticação (sistema aberto)
  n_sta ->> n_ap: Authentication (Open, 1)
  n_ap ->> n_sta: Authentication (Open, 2)
  Note over n_sta,n_att: Associação
  n_sta ->> n_ap: Association Request
  n_ap ->> n_sta: Association Response
  Note over n_sta,n_att: 4-way handshake (12.7.6)
  n_ap ->> n_sta: EAPOL-Key 1/4
  n_sta ->> n_ap: EAPOL-Key 2/4
  n_ap ->> n_sta: EAPOL-Key 3/4
  n_sta ->> n_ap: EAPOL-Key 4/4
  n_sta ->> n_ap: Dados (CCMP)
```

*Figura 6.4.5 (Tipo B, sequência).* Mensagens do cenário "OWE: cifra sem senha", na ordem do tempo, entre Notebook, AP-01, Observador passivo: 10 mensagens, numeradas de 1 a 10 na ordem da comunicação (em 4 fases). Corresponde ao diagrama de sequência e à aba Captura, no modo "PMF e OWE", com a configuração aplicada acima.

**Mensagens**

| Mensagem | Significado | Origem |
| --- | --- | --- |
| Association Request | chave pública do cliente | Notebook para AP |
| Association Response | chave pública do AP | AP para Notebook |
| EAPOL-Key 1/4 | o ANonce do AP, sem MIC | AP para Notebook |
| EAPOL-Key 2/4 | o SNonce e o MIC calculado com a KCK | Notebook para AP |
| EAPOL-Key 3/4 | Install, a GTK cifrada com a KEK e o MIC | AP para Notebook |
| EAPOL-Key 4/4 | a confirmação | Notebook para AP |

**Por que importa.** Melhora redes públicas sem senha contra a escuta passiva, sem resolver o AP falso.

## 7. Referência

### 7.1 Para que serve

Mostra como uma rede Wi-Fi autentica os clientes e cria as chaves que protegem o tráfego. O mecanismo é a **RSNA** (Robust Security Network Association), definida na **IEEE Std 802.11-2024, cláusula 12**, que incorpora as antigas emendas 802.11i (segurança) e 802.11w (proteção de frames de gerência). WPA2, WPA3 e Enhanced Open são nomes de programas de certificação da Wi-Fi Alliance, construídos sobre esses mecanismos.

### 7.2 Fontes conferidas

- **IEEE Std 802.11-2024:** 12.4 (SAE), 12.6.3 e Tabela 12-5 (MFPC e MFPR), 12.6.8.3 (PMKSA em cache), 12.6.17 (frames de gerência robustos), 12.7.1.3 e 12.7.1.4 (hierarquias de chaves), 12.7.2 (EAPOL-Key), 12.7.6 (4-way handshake), 12.7.7 (handshake de grupo), 12.14 (OWE), 11.13 (SA Query), Tabelas 9-79 e 9-80 (motivos e status), anexo C (valores padrão) e anexo J.4 (da senha ao PSK).
- **IEEE Std 802.1X-2020:** o EAPOL (seção 11.3).
- **[RFC 3748](https://www.rfc-editor.org/rfc/rfc3748)** (EAP), **[RFC 5216](https://www.rfc-editor.org/rfc/rfc5216)** (EAP-TLS: seção 2.3, derivação da MSK; seção 5.3, validação de certificados), **[RFC 9190](https://www.rfc-editor.org/rfc/rfc9190)** (EAP-TLS com TLS 1.3), **[RFC 7664](https://www.rfc-editor.org/rfc/rfc7664)** (Dragonfly, informativa, da IRTF), **[RFC 8110](https://www.rfc-editor.org/rfc/rfc8110)** (OWE: seções 4.3, 4.4 e 7) e **[RFC 2548](https://www.rfc-editor.org/rfc/rfc2548)** (atributos MS-MPPE, citada na nota 1 de 12.7.1.3).
- A especificação WPA3 da Wi-Fi Alliance tem acesso restrito e **não foi conferida**. Por isso o simulador descreve os mecanismos do IEEE e não afirma as exigências de cada programa de certificação.

### 7.3 A hierarquia de chaves

| Chave | Origem | Uso |
| --- | --- | --- |
| PMK | PSK (anexo J.4: PBKDF2 da senha com o SSID, 4096 iterações, 256 bits), SAE (12.4.5.4), primeiros 256 bits da MSK do EAP (12.7.1.3) ou OWE ([RFC 8110](https://www.rfc-editor.org/rfc/rfc8110), seção 4.4) | segredo da PMKSA; nunca trafega |
| PTK | PRF(PMK, "Pairwise key expansion", Min(AA,SPA) \|\| Max(AA,SPA) \|\| Min(ANonce,SNonce) \|\| Max(ANonce,SNonce)) | dividida em KCK (MIC dos EAPOL-Key), KEK (cifra do Key Data) e TK (dados unicast) |
| GTK | gerada pelo AP (12.7.1.4) | tráfego de grupo; entregue cifrada com a KEK na mensagem 3 ou no handshake de grupo |
| IGTK | gerada pelo AP, quando a PMF é negociada | protege os frames de gerência de grupo |

### 7.4 O 4-way handshake (12.7.6)

| Mensagem | Bits da Key Information | Conteúdo |
| --- | --- | --- |
| 1 (AP para cliente) | Pairwise, Ack | ANonce e o PMKID; sem MIC |
| 2 (cliente para AP) | Pairwise, MIC | SNonce, o RSNE da associação e o MIC |
| 3 (AP para cliente) | Pairwise, Install, Ack, MIC, Secure, Encrypted Key Data | o mesmo ANonce, o RSNE do beacon e a GTK (e a IGTK, com PMF) cifradas com a KEK |
| 4 (cliente para AP) | Pairwise, MIC, Secure | confirmação |

O **Key Replay Counter** começa em zero na associação; o AP o incrementa a cada EAPOL-Key e o cliente descarta valores já vistos (12.7.2). Sem resposta, o AP repete a mensagem até dot11RSNAConfigPairwiseUpdateCount vezes (padrão 3), com esperas de 100 ms, metade do Listen Interval e o Listen Interval, e então desautentica (12.7.6.6). Uma mensagem 2 com MIC inválido é descartada em silêncio (12.7.6.3).

### 7.5 SAE (12.4)

- Variante do Dragonfly, uma troca de chaves autenticada por senha. Resiste a ataques de dicionário: cada ataque permite um único palpite (12.4.1).
- Commit: Authentication com algoritmo 3 e sequência 1, com grupo, escalar e elemento (12.4.7.3). Confirm: sequência 2, com Send-Confirm e Confirm (12.4.7.4).
- Confirm inválido: o AP marca BadAuth e encerra a instância sem responder; o cliente repete pelo temporizador t0 (dot11RSNASAERetransPeriod, padrão 2000 ms) até o limite dot11RSNASAESync (12.4.8.6.5).
- Token anti-clogging: com o contador Open no limite dot11RSNASAEAntiCloggingThreshold, o AP responde com o status 76 e um token ligado ao endereço de origem (12.4.6).
- dot11RSNASAESync e dot11RSNASAEAntiCloggingThreshold são capacidades do equipamento, sem valor padrão no anexo C: o simulador usa 2 e 5, valores ilustrativos.

### 7.6 PMF e SA Query

- A PMF é negociada quando os dois lados anunciam MFPC=1. MFPR=1 indica que ela é obrigatória; a Tabela 12-5 diz quais combinações permitem a associação.
- Com PMF, a STA não envia e descarta Deauthentication, Disassociation e Actions robustas unicast sem proteção (12.6.17).
- SA Query (11.13): ao receber uma Deauthentication ou Disassociation sem proteção com o motivo 6 ou 7, o cliente pode verificar a associação, repetindo o pedido a cada 201 TU até 1000 TU (valores padrão do anexo C).

### 7.7 Códigos usados

| Código | Nome | Onde aparece |
| --- | --- | --- |
| Motivo 7 | INVALID_CLASS3_FRAME | Deauthentication forjada |
| Motivo 8 | LEAVING_NETWORK_DISASSOC | o cliente que sai, no handshake de grupo |
| Motivo 15 | 4WAY_HANDSHAKE_TIMEOUT | o AP desiste do 4-way handshake |
| Motivo 23 | 802_1_X_AUTH_FAILED | o cliente recusa o servidor falso |
| Status 31 | ROBUST_MANAGEMENT_POLICY_VIOLATION | AP exige PMF e o cliente não tem |
| Status 76 | ANTI_CLOGGING_TOKEN_REQUIRED | o AP pede o token do SAE |

O padrão diz que o AP deve desautenticar ao esgotar o 4-way handshake, sem fixar o motivo; o simulador usa o motivo que descreve o sintoma.

### 7.8 Riscos e defesas (nível defensivo)

| Risco | Efeito | Defesa |
| --- | --- | --- |
| Senha fraca no PSK | as mensagens 1 e 2 permitem testar palpites fora do ar | senha longa e aleatória; SAE |
| Rede mista PSK e SAE | um AP falso pode rebaixar a conexão para PSK | perfil do cliente restrito a SAE; rede mista só na migração |
| Excesso de Commits SAE | consome processamento do AP | token anti-clogging (12.4.6) |
| AP falso no modo empresarial | a credencial é entregue dentro de um túnel com o equipamento falso | validar a CA e o nome do servidor; bloquear a aceitação manual de certificados |
| Desautenticação forjada | o cliente cai e reconecta | PMF (12.6.17) e SA Query (11.13) |
| Rede aberta | o conteúdo trafega em claro | OWE contra a escuta passiva; o OWE não autentica o AP |

### 7.9 O que o simulador simplifica

- Valores de chaves, nonces, MICs, escalares, elementos e tokens são ilustrativos (determinísticos). Não há criptografia real.
- Sem ACKs nem disputa do meio, mostrados no simulador Wi-Fi: operação. Os tempos de transmissão são aproximados; os temporizadores do protocolo (100 ms, Listen Interval, 2000 ms, 201 TU) seguem o padrão.
- Uma só cifra (CCMP-128), o grupo 19 no SAE e no OWE, e AKMs com PMK de 256 bits. Os tamanhos dos frames seguem essa escolha e são aproximados nos corpos resumidos.
- O EAP aparece resumido, com o handshake TLS agrupado, como no simulador de 802.1X. O trecho entre o AP e o servidor RADIUS tem tempo ilustrativo.
- O SAE aparece só na forma do infraestrutura (cliente e AP), sem hash-to-element, identificadores de senha nem grupos rejeitados.
- Sem FILS, sem PASN, sem validação de canal (OCV), sem proteção de beacons e sem transição rápida (802.11r, mostrada no simulador Wi-Fi: operação). WEP e TKIP são obsoletos e não aparecem.
- A troca da GTK na saída de um cliente é permitida (12.7.1.4), não obrigatória; muitas redes a fazem só por tempo.
- Os cenários de risco mostram aviso, efeito e defesa, sem ferramentas nem procedimentos.
- Os endereços MAC seguem a faixa de documentação ([RFC 9542](https://www.rfc-editor.org/rfc/rfc9542)) e os endereços IP, as redes de documentação ([RFC 5737](https://www.rfc-editor.org/rfc/rfc5737)).


## 8. Glossário

Significado e finalidade das siglas usadas neste documento.

| Sigla | Significado | Para que serve |
| --- | --- | --- |
| **AA** | Authenticator Address, endereço do autenticador | o endereço MAC do AP, uma das entradas da derivação da PTK |
| **AKM** | Authentication and Key Management, autenticação e gerência de chaves | o método de autenticação negociado no RSNE, como PSK, SAE, 802.1X ou OWE |
| **AP** | Access Point, ponto de acesso | liga os clientes sem fio à rede cabeada e faz a ponte entre o 802.11 e o Ethernet |
| **BGP** | Border Gateway Protocol, protocolo de roteador de borda | troca rotas entre sistemas autônomos e sustenta o roteamento entre operadoras na Internet |
| **BSS** | Basic Service Set, conjunto básico de serviço | um AP e os clientes associados a ele; é a célula básica de uma rede Wi-Fi |
| **CA** | Certification Authority, autoridade certificadora | entidade que assina certificados digitais e é a âncora de confiança de quem os valida |
| **CCMP-128** | Counter Mode with CBC-MAC Protocol, 128 bits | cifra do 802.11 baseada no AES que cifra e autentica os dados com uma chave de 128 bits |
| **EAP** | Extensible Authentication Protocol, protocolo de autenticação extensível | arcabouço que transporta métodos de autenticação, como EAP-TLS, entre o cliente e o servidor de autenticação |
| **EAP-TLS** | Extensible Authentication Protocol, Transport Layer Security | método EAP com autenticação mútua por certificados digitais, do cliente e do servidor; é o mais robusto |
| **EAPOL** | Extensible Authentication Protocol over LAN | leva o EAP entre o cliente e o switch ou AP no 802.1X, antes de a porta liberar tráfego |
| **FCS** | Frame Check Sequence, sequência de verificação do frame | código (CRC) no fim do frame que permite ao receptor descartar frames corrompidos |
| **FILS** | Fast Initial Link Setup, configuração rápida do enlace | autenticação rápida do 802.11 que não é tratada no simulador |
| **GTK** | Group Temporal Key, chave temporal de grupo | chave compartilhada pelos clientes de um BSS para o tráfego de grupo e broadcast |
| **ID** | Identifier, identificador | valor que distingue uma entidade ou uma consulta, como o router ID do BGP e o ID da consulta DNS |
| **IEEE** | Institute of Electrical and Electronics Engineers | entidade que publica padrões de redes locais, como o 802.3 (Ethernet), o 802.1 (comutação) e o 802.11 (Wi-Fi) |
| **IETF** | Internet Engineering Task Force | organização aberta que desenvolve e publica os padrões da Internet, as RFCs |
| **IGTK** | Integrity Group Temporal Key, chave de integridade de grupo | chave que protege os frames de gerência de grupo quando a PMF está ativa |
| **IP** | Internet Protocol, protocolo de internet | endereça e encaminha pacotes entre redes, de origem a destino |
| **IRTF** | Internet Research Task Force | grupo de pesquisa ligado ao IETF; publica RFCs informativas, como a do Dragonfly ([RFC 7664](https://www.rfc-editor.org/rfc/rfc7664)) |
| **KCK** | Key Confirmation Key, chave de confirmação | parte da PTK que calcula e confere o MIC das mensagens EAPOL-Key |
| **KEK** | Key Encryption Key, chave de cifra de chaves | parte da PTK que cifra o Key Data, como a GTK, nas mensagens EAPOL-Key |
| **MAC** | Media Access Control | camada de enlace que controla o acesso ao meio; também nomeia o endereço físico de 48 bits de uma interface |
| **MFPC** | Management Frame Protection Capable, PMF suportada | bit do RSNE que indica suporte à proteção dos frames de gerência |
| **MFPR** | Management Frame Protection Required, PMF exigida | bit do RSNE que indica que a proteção dos frames de gerência é obrigatória |
| **MIC** | Message Integrity Code, código de integridade da mensagem | valor que prova que a mensagem não foi alterada e que veio de quem tem a chave |
| **MS-MPPE** | Microsoft Point-to-Point Encryption (atributos RADIUS) | atributos RADIUS ([RFC 2548](https://www.rfc-editor.org/rfc/rfc2548)) que levam ao AP as duas metades da MSK |
| **MSK** | Master Session Key, chave mestra da sessão | chave derivada do método EAP e entregue ao autenticador para gerar as chaves da sessão |
| **OCV** | Operating Channel Validation, validação do canal de operação | verificação do canal nas mensagens de chave, não tratada no simulador |
| **OWE** | Opportunistic Wireless Encryption, cifra sem fio oportunista | cifra o tráfego de redes abertas sem exigir senha (Enhanced Open, [RFC 8110](https://www.rfc-editor.org/rfc/rfc8110)) |
| **PASN** | Pre-Association Security Negotiation, negociação de segurança antes da associação | mecanismo do 802.11 que não é tratado no simulador |
| **PBKDF2** | Password-Based Key Derivation Function 2, função de derivação de chave por senha | transforma a senha da rede no PSK de 256 bits com o SSID e 4096 iterações (IEEE 802.11-2024, anexo J.4) |
| **PEAP** | Protected Extensible Authentication Protocol | método EAP que abre um túnel TLS, validado pelo certificado do servidor, e autentica o usuário por senha dentro dele |
| **PMF** | Protected Management Frames, frames de gerência protegidos | proteção do 802.11w contra Deauthentication e Disassociation forjados; obrigatória no WPA3 |
| **PMK** | Pairwise Master Key, chave mestra par a par | segredo de 256 bits resultante da autenticação (PSK, SAE, EAP ou OWE), do qual o 4-way handshake deriva as chaves da sessão |
| **PMKID** | Pairwise Master Key Identifier, identificador da PMK | valor de 128 bits que identifica uma PMKSA, enviado na associação e na mensagem 1 do 4-way handshake |
| **PMKSA** | Pairwise Master Key Security Association, associação de segurança da PMK | a PMK com seus atributos; pode ser guardada para reconectar sem refazer a autenticação |
| **PRF** | Pseudo-Random Function, função pseudoaleatória | função do TLS 1.2 que gera as chaves a partir do segredo e dos números aleatórios; o TLS 1.3 usa o HKDF |
| **PSK** | Pre-Shared Key, chave pré-compartilhada | senha única conhecida por todos os participantes, da qual se derivam as chaves da sessão; é o modo pessoal do WPA2 |
| **PTK** | Pairwise Transient Key, chave transitória par a par | chave da sessão derivada da PMK e dos nonces, dividida em KCK, KEK e TK |
| **RADIUS** | Remote Authentication Dial-In User Service, serviço de autenticação remota de usuários | protocolo ([RFC 2865](https://www.rfc-editor.org/rfc/rfc2865)) em que o switch ou o AP consulta um servidor central para autenticar o usuário e autorizar o acesso |
| **RSNA** | Robust Security Network Association, associação de rede de segurança robusta | o conjunto de mecanismos de segurança do 802.11 (cláusula 12 da IEEE 802.11-2024): autenticação, chaves e proteção de frames |
| **RSNE** | Robust Security Network Element, elemento RSN | elemento de informação em que o AP e o cliente anunciam as cifras, as AKMs e as capacidades de proteção |
| **SA** | Security Association, associação de segurança | o estado de segurança compartilhado entre o cliente e o AP; o SA Query verifica se ela ainda vale |
| **SAE** | Simultaneous Authentication of Equals, autenticação simultânea de iguais | troca de chaves do WPA3 a partir de uma senha, que resiste a tentativas de adivinhar a senha offline |
| **SPA** | Supplicant Address, endereço do suplicante | o endereço MAC do cliente, uma das entradas da derivação da PTK |
| **SSID** | Service Set Identifier, identificador do conjunto de serviço | nome da rede sem fio, de até 32 bytes; vários APs com o mesmo SSID formam uma só rede onde o cliente pode circular |
| **STA** | Station, estação | qualquer dispositivo com rádio 802.11 que se associa a uma rede, como notebook ou celular |
| **TK** | Temporal Key, chave temporal | parte da PTK que cifra os dados unicast entre o cliente e o AP |
| **TKIP** | Temporal Key Integrity Protocol | cifra de transição do WPA, obsoleta |
| **TLS** | Transport Layer Security, segurança da camada de transporte | estabelece um canal cifrado e autenticado entre dois pontos, a base do HTTPS |
| **TU** | Time Unit, unidade de tempo | unidade de 1024 microssegundos usada nos temporizadores do 802.11, como o intervalo do beacon (100 TU) |
| **WEP** | Wired Equivalent Privacy | segurança original do Wi-Fi, obsoleta e insegura |
| **WPA2** | Wi-Fi Protected Access 2 | segurança de redes Wi-Fi com PSK ou 802.1X e cifra AES; é a geração anterior ao WPA3 |
| **WPA3** | Wi-Fi Protected Access 3 | segurança atual do Wi-Fi: usa SAE no lugar da senha compartilhada simples e exige a proteção dos frames de gerência (PMF) |


---

*Simul-Net é um projeto mantido pelo Prof. Dr. Laerte Peotta de Melo, com apoio de IA generativa no processo de desenvolvimento, com sua estrita supervisão, revisão técnica e responsabilidade. Uso exclusivo para fins de ensino e pesquisa. Universidade de Brasília (UnB) - Departamento de Engenharia Elétrica. Código aberto (licença MIT).*
