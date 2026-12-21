// Fundamentação do simulador de segurança Wi-Fi, em Markdown: aparece na documentação (docs/simuladores/wifi-seguranca.md e na
// wiki), antes de "Como ler os diagramas".
export const fundamentacao: string = `
### O problema que a segurança do Wi-Fi resolve

No Wi-Fi, qualquer receptor no alcance ouve todos os frames, e qualquer transmissor pode enviar frames com qualquer endereço. A segurança precisa resolver três coisas: **quem pode entrar** (autenticação), **como cifrar o tráfego** (chaves de sessão) e **como impedir que terceiros falem pelo AP** (proteção dos frames de gerência). O padrão chama o conjunto de **RSNA** (*Robust Security Network Association*), na IEEE Std 802.11-2024, cláusula 12.

**O que você aprende com este simulador.**

- Explicar por que toda autenticação do Wi-Fi termina numa PMK e como o 4-way handshake gera as chaves de sessão.
- Ler os campos do EAPOL-Key: Key Information, Key Replay Counter, nonces, MIC e Key Data.
- Comparar o PSK, o SAE, o modo empresarial (802.1X/EAP) e o OWE quanto à origem da PMK e ao que um observador consegue fazer.
- Reconhecer os riscos (senha fraca, rebaixamento, AP falso, desautenticação forjada) e as defesas.

### Uma PMK, muitas origens

\`\`\`mermaid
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
\`\`\`

*Esquema 1 (a origem da PMK).* O que muda entre os modos é como a PMK nasce. O 4-way handshake é o mesmo em todos.

### O 4-way handshake

\`\`\`mermaid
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
\`\`\`

*Esquema 2 (o 4-way handshake, 12.7.6).* A PMK nunca trafega. Cada lado prova que a conhece com o MIC, e os nonces novos fazem a PTK mudar a cada conexão.

### Por que o SAE substitui o PSK

No PSK, as mensagens 1 e 2 bastam para conferir palpites de senha **fora do ar**. No SAE, cada lado se compromete com um único palpite (Commit) e prova a chave (Confirm); quem observa a troca não consegue testar palpites, e cada palpite exige uma nova troca com o AP (12.4.1). A PMK do SAE é nova a cada conexão, e conhecer a senha depois não revela PMKs antigas.

### PMF

Sem PMF, uma Deauthentication com o endereço do AP derruba o cliente. Com a PMF negociada (MFPC=1 nos dois lados), os frames de gerência unicast vão protegidos com a TK, os sem proteção são descartados (12.6.17) e o cliente pode confirmar a associação com o SA Query (11.13).

### O que cada modo e aba do simulador mostram

- **Modos:** *WPA2-Personal*, *SAE (WPA3-Personal)*, *Empresarial (802.1X)* e *PMF e OWE*.
- **Diagrama de sequência:** os frames 802.11, o EAPOL e o RADIUS; o 4-way handshake aparece em verde-azulado.
- **Aba Chaves:** a hierarquia da PMK à TK, com os valores ilustrativos do cenário, e o que aconteceu com cada chave até o instante atual.
- **Aba Comparação:** os modos lado a lado.

### Limites do modelo e do diagrama

- Valores criptográficos ilustrativos, sem criptografia real. Sem ACKs nem disputa do meio.
- Uma cifra (CCMP-128) e o grupo 19. Sem FILS, PASN, OCV, proteção de beacons nem 802.11r.
- WPA2, WPA3 e Enhanced Open são programas de certificação da Wi-Fi Alliance; a especificação deles não foi conferida, e o simulador descreve só os mecanismos do IEEE.
- Os cenários de risco ficam no nível defensivo: aviso, efeito e defesa.
`;
