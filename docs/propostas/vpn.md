# Proposta: simulador de VPN (IPsec e WireGuard)

Situação: aprovada pelo autor em 22/12/2026 e implementada em `src/sims/vpn/`. As diferenças em relação ao texto aprovado estão na seção 11.
Data do levantamento: 22/12/2026.

## 1. Objetivo

Mostrar como dois pontos criam um túnel protegido sobre uma rede não confiável: como negociam as chaves, o que cada pacote ganha ao entrar no túnel e por que um pacote é recusado. O mesmo problema é resolvido por duas arquiteturas:

- **IPsec com IKEv2:** negocia algoritmos e políticas, e serve a muitos arranjos.
- **WireGuard:** usa um conjunto fixo de algoritmos e associa cada chave pública a uma lista de endereços.

Pergunta central para o aluno: **o que se ganha e o que se perde ao negociar tudo (IPsec) ou quase nada (WireGuard)?**

## 2. Identificação

| Campo | Valor proposto |
|---|---|
| `id` | `vpn` (já registrado como `planned`) |
| Título | VPN (IPsec e WireGuard) |
| Categoria | `protocolos-seguros` |
| Motor | `nativo` |

**Fronteira com os simuladores existentes:**

- `nat` já mostra o ESP atrás de NAPT e o NAT-T do ponto de vista da tabela de tradução. Aqui o foco é a detecção do NAT pelo IKE, sem repetir a tabela.
- `mpls` trata da L3VPN, que isola clientes, mas não cifra. A aba Referência registra a diferença.
- `icmp` já explica o PMTUD. Aqui entra só a causa: o cabeçalho a mais do túnel.
- `https` e `ssh` já detalham Diffie-Hellman e certificados. Aqui eles são só referenciados.

## 3. Topologia e atores

```text
PC-A ------ GW-A ------ Internet ------ GW-B ------ Servidor B
10.1.0.10   192.0.2.1    (NAT opcional)  203.0.113.1   10.2.0.20
            |<=========== túnel ===========>|
```

- **Site a site:** GW-A e GW-B protegem as redes 10.1.0.0/24 e 10.2.0.0/24.
- **Acesso remoto:** um notebook ocupa o lugar do GW-A e muda de rede no cenário de roaming.
- **Observador:** um ponto na Internet mostra o que é visível fora do túnel.

## 4. Modos e cenários

São 4 modos e 22 cenários.

### 4.1 IKEv2: negociação

| Cenário | O que ensina |
|---|---|
| Túnel estabelecido | IKE_SA_INIT e IKE_AUTH: quatro mensagens criam a IKE SA e a primeira Child SA (RFC 7296, seção 1.2) |
| Grupo Diffie-Hellman recusado | INVALID_KE_PAYLOAD indica o grupo aceito, e o iniciador tenta de novo (seções 1.2 e 2.7) |
| Sem proposta em comum | NO_PROPOSAL_CHOSEN: não há algoritmo aceito pelos dois lados (seção 2.7) |
| Falha de autenticação | AUTHENTICATION_FAILED: a chave ou o certificado não confere (seção 2.21.2) |
| Redes que não combinam | TS_UNACCEPTABLE: a IKE SA existe, mas a Child SA não é criada (seções 1.2 e 2.9) |
| Muitas negociações abertas | o respondedor exige um COOKIE antes de guardar estado (seção 2.6) |

### 4.2 ESP: proteção dos dados

| Cenário | O que ensina |
|---|---|
| Modo túnel | o pacote inteiro é cifrado e ganha outro cabeçalho IP (RFC 4303, seção 3.1.2) |
| Modo transporte | só o conteúdo é cifrado, e os endereços originais ficam visíveis (RFC 4303, seção 3.1.1) |
| Pacote repetido | a janela antirrepetição descarta o número de sequência já recebido (RFC 4303, seção 3.4.3) |
| Pacote alterado | o ICV não confere: descarte, sem avançar a janela (RFC 4303, seções 3.4.3 e 3.4.4) |
| NAT no caminho | os resumos NAT_DETECTION revelam o NAT, e IKE e ESP passam para UDP 4500 (RFC 7296, seção 2.23; RFC 3948) |
| Troca de chaves | CREATE_CHILD_SA cria a nova SA antes de remover a antiga (RFC 7296, seções 1.3.3 e 2.8) |

### 4.3 WireGuard

As seções citadas são do artigo oficial (seção 8.2 desta proposta).

| Cenário | O que ensina |
|---|---|
| Handshake em uma ida e volta | duas mensagens; o respondedor só envia dados após receber o primeiro pacote do iniciador (seção 5.4) |
| Chave define a rota | na saída, o destino escolhe o par pela lista de endereços permitidos (seções 2 e 3) |
| Origem não permitida | o pacote é autêntico, mas a origem interna não pertence àquele par: descarte (seções 2 e 3) |
| Par desconhecido | sem autenticação válida não há resposta alguma (seção 5.1) |
| Mudança de rede | o endereço externo do par é atualizado pelo último pacote autêntico (seção 2.1) |
| Respondedor sob carga | Cookie Reply e o segundo código de autenticação, `mac2` (seções 5.3 e 5.4.7) |

### 4.4 Operação e comparação

| Cenário | O que ensina |
|---|---|
| O mesmo ping nos dois túneis | mensagens, bytes acrescentados e o que o observador enxerga |
| Túnel total ou dividido | o que passa pelo túnel e o que sai direto para a Internet, inclusive o DNS |
| Pacote grande demais | o cabeçalho do túnel reduz a MTU útil |
| Par fora do ar | verificação de atividade no IKEv2 (RFC 7296, seção 2.4) e temporizadores do WireGuard (seção 6 do artigo) |

## 5. Controles e abas próprias

**Controles:** protocolo, modo do ESP, algoritmos de cada lado, autenticação (chave pré-compartilhada ou certificado), redes de cada lado, NAT no caminho, ataque observado (nenhum, repetição ou alteração), tamanho do pacote e tipo de túnel.

**Abas próprias, além das abas padrão:**

1. **Encapsulamento:** o pacote antes e depois do túnel, com a marcação do que está cifrado, só autenticado ou visível.
2. **Associações:** no IPsec, as SAs com SPI, sentido e contador; no WireGuard, os pares, os endereços permitidos e a sessão.
3. **Antirrepetição:** a janela do receptor e a decisão sobre cada pacote.
4. **Comparação:** IPsec e WireGuard lado a lado, com valores calculados pelo motor.

## 6. Números de referência para os testes

### 6.1 Tamanho do pacote externo

Valores em bytes, com cabeçalho IP externo e sem o cabeçalho Ethernet. ESP em modo túnel com AES-GCM: IV de 8 e ICV de 16 bytes (RFC 4106), alinhamento de 4 bytes (RFC 4303, seção 2.4). No WireGuard: 16 bytes de cabeçalho, preenchimento até múltiplo de 16 e 16 bytes de autenticação.

| Pacote interno | ESP, IPv4 externo | ESP com NAT-T | WireGuard, IPv4 externo | WireGuard, IPv6 externo |
|---|---|---|---|---|
| 84 (ping padrão) | 140 | 148 | 156 | 176 |
| 576 | 632 | 640 | 636 | 656 |
| 1400 | 1456 | 1464 | 1468 | 1488 |
| Maior que cabe em 1500 | 1446 | 1438 | 1440 | 1420 |

O último valor explica a MTU de 1420 que aparece no exemplo do artigo do WireGuard: ela cabe até com IPv6 externo. O cálculo supõe que o preenchimento não ultrapassa a MTU do túnel.

### 6.2 Mensagens do WireGuard

Tamanhos somados a partir dos campos da especificação, sem UDP e IP:

| Mensagem | Tipo | Bytes |
|---|---|---|
| Handshake Initiation | 1 | 148 |
| Handshake Response | 2 | 92 |
| Cookie Reply | 3 | 64 |
| Dados, sem conteúdo (keepalive) | 4 | 32 |

### 6.3 Temporizadores e janelas

| Item | Valor | Fonte |
|---|---|---|
| Troca de chaves do WireGuard | 120 s | artigo, seção 6 |
| Validade máxima da sessão | 180 s | artigo, seção 6 |
| Nova tentativa de handshake | 5 s, por até 90 s | artigo, seção 6 |
| Keepalive passivo | 10 s | artigo, seção 6 |
| Janela antirrepetição do WireGuard | cerca de 2000 pacotes na página do protocolo; 8128 no código do kernel Linux (8192 menos uma palavra de 64 bits) | página do protocolo e código |
| Janela antirrepetição do ESP | mínimo de 32 e padrão recomendado de 64 | RFC 4303, seção 3.4.3 |
| NAT-keepalive | 20 s por padrão | RFC 3948, seção 4 |

## 7. Segurança (nível defensivo)

Cada risco segue o formato aviso, efeito e defesa, sem passo a passo ofensivo:

- **Algoritmos antigos:** o IKEv1 foi descontinuado pela RFC 9395. Na RFC 8247, os grupos 2 e 5 são "SHOULD NOT" e o grupo 1 é "MUST NOT"; na RFC 8221, o DES é "MUST NOT" e o 3DES, "SHOULD NOT".
- **Cifra sem autenticação:** proibida pela RFC 8221.
- **Exposição do par:** a VPN esconde o conteúdo, mas não a existência do túnel, os endereços externos, os tamanhos e os horários.
- **Túnel dividido:** o tráfego fora do túnel, inclusive o DNS, segue sem a proteção da VPN.
- **Computação quântica:** no IKEv2, trocas de chaves adicionais (RFC 9370) ou chave pré-compartilhada (RFC 8784). O WireGuard não é resistente por padrão, mas aceita chave pré-compartilhada.

## 8. Fontes

### 8.1 RFCs conferidas no rfc-editor.org

Nenhuma foi substituída.

| RFC | Uso no simulador | Atualizada por |
|---|---|---|
| [RFC 7296](https://www.rfc-editor.org/rfc/rfc7296) | IKEv2 (Internet Standard) | 7427, 7670, 8247, 8983, 9370 e 9827 |
| [RFC 4301](https://www.rfc-editor.org/rfc/rfc4301) | arquitetura, SAs e políticas | 6040 e 7619 |
| [RFC 4303](https://www.rfc-editor.org/rfc/rfc4303) | ESP | nenhuma |
| [RFC 4106](https://www.rfc-editor.org/rfc/rfc4106) | AES-GCM no ESP | nenhuma |
| [RFC 3948](https://www.rfc-editor.org/rfc/rfc3948) | ESP em UDP | nenhuma |
| [RFC 8221](https://www.rfc-editor.org/rfc/rfc8221) | algoritmos do ESP | 9395 |
| [RFC 8247](https://www.rfc-editor.org/rfc/rfc8247) | algoritmos do IKEv2 | 9395 |
| [RFC 9395](https://www.rfc-editor.org/rfc/rfc9395) | descontinuação do IKEv1 | nenhuma |

Citadas na Referência, sem simulação: [RFC 9370](https://www.rfc-editor.org/rfc/rfc9370), [RFC 8784](https://www.rfc-editor.org/rfc/rfc8784), [RFC 4302](https://www.rfc-editor.org/rfc/rfc4302) (AH), [RFC 4555](https://www.rfc-editor.org/rfc/rfc4555) (MOBIKE), [RFC 7383](https://www.rfc-editor.org/rfc/rfc7383) (fragmentação do IKE) e [RFC 9329](https://www.rfc-editor.org/rfc/rfc9329) (IPsec sobre TCP).

### 8.2 WireGuard

O WireGuard não é definido por RFC. As fontes são as do próprio projeto, e a aba Referência deve dizer isso:

- [artigo técnico](https://www.wireguard.com/papers/wireguard.pdf);
- [protocolo e criptografia](https://www.wireguard.com/protocol/);
- [limitações conhecidas](https://www.wireguard.com/known-limitations/).

### 8.3 Pontos de atenção

- **Divergência entre as fontes do WireGuard:** ao receber dados, o iniciador renova uma sessão antiga aos 165 s segundo o artigo (seção 6.2: 180 - 10 - 5), mas aos 105 s segundo a página do protocolo (120 - 10 - 5). O código do kernel Linux usa 165 s, como o artigo. O simulador cita o valor na Referência e não simula esse gatilho.
- A página do WireGuard cita a RFC 7539 para o ChaCha20-Poly1305. A referência atual é a [RFC 8439](https://www.rfc-editor.org/rfc/rfc8439).
- As atualizações [RFC 8983](https://www.rfc-editor.org/rfc/rfc8983) (tipos de notificação para IPv4 e IPv6) e [RFC 9827](https://www.rfc-editor.org/rfc/rfc9827) (novo nome do parâmetro ESN) do IKEv2 e as erratas da RFC 7296 não mudam o que é simulado.

## 9. Simplificações a declarar

- Criptografia ilustrativa: chaves, SPIs, índices e códigos de autenticação são determinísticos.
- Um túnel por vez, com um par de Child SAs; sem colisão de trocas de chaves.
- Sem AH, IKEv1, EAP, MOBIKE, compressão e fragmentação do IKE.
- Sem ESN (número de sequência de 64 bits) e sem preenchimento contra análise de tráfego.
- Consultas às políticas (SPD) reduzidas a três resultados: proteger, liberar ou descartar.
- Sem comandos de configuração de produtos.

## 10. Entregas

1. **Fontes:** RFCs 8983 e 9827, erratas e o gatilho de renovação do WireGuard.
2. **Testes de conformidade:** `tests/conformidade/vpn.test.ts`, escrito antes do motor, com os números da seção 6.
3. **Modos IKEv2 e ESP.**
4. **Modo WireGuard.**
5. **Modo Operação e comparação:** depende dos anteriores.
6. **Integração:** `registry.ts` (situação e lista completa de RFCs), `native.ts`, impressões digitais, teste da página nativa e glossário (faltam ICV, SPD, ESN e IPsec como verbetes; SA já existe).
7. **Documentação:** `docs/simuladores/vpn.md` e página da wiki.

Critério de aceite: `npm run typecheck`, `npm test` e `npm run test:e2e` sem falhas, e cada ponto técnico com a fonte e a seção na aba Referência.

## 11. Decisões do autor

| Decisão | Recomendação | Motivo |
|---|---|---|
| IPsec e WireGuard juntos ou separados | juntos | a comparação é o principal ganho didático |
| Autenticação do IKEv2 | chave pré-compartilhada e certificado, sem EAP | o EAP já está em `802-1x` e `wifi-seguranca` |
| Troca de chaves pós-quântica | só na aba Referência | acrescenta mensagens e desvia do fluxo básico |
| OpenVPN e VPN sobre TLS | deixar fora | o OpenVPN não segue uma RFC, e o TLS já tem simulador |

## 11. Diferenças entre a proposta e a implementação

- **24 cenários em vez de 22:** "Túnel total ou dividido" e "Par fora do ar" viraram dois cenários cada, um por variante.
- **Menos controles:** algoritmos, redes, NAT e ataque observado não são campos separados. Cada situação é escolhida em um único campo por modo, com autenticação, tamanho do pacote, protocolo e tipo de túnel como opções à parte. Assim não há combinações sem sentido.
- **Observador:** não é um nó da topologia. O que ele enxerga está na aba Encapsulamento.
