// Conformidade do simulador de VPN com as RFCs do IPsec (7296, 4303, 4106, 3948) e com o artigo oficial do WireGuard, escrita a
// partir do texto das especificações e independente das impressões digitais (golden).
import { describe, expect, it } from 'vitest';
import type { Message } from '../../src/sim-core';
import { scenarioParams, type Params } from '../../src/sim-core/ui';
import { espTransport, espTunnel, ikeLen, lookupPeer, maxInner, ReplayWindow, WG_LEN, WG_T, wgData } from '../../src/sims/vpn/model';
import { vpnProtocol as P } from '../../src/sims/vpn/protocol';

const roda = (id: string, extra: Params = {}) => {
  const s = P.scenarios.find((x) => x.id === id)!;
  return P.build({ ...scenarioParams(P.controls, s), ...extra }, s.sub);
};
const todos = () => P.scenarios.map((s) => ({ id: s.id, tr: roda(s.id) }));
const campo = (m: Message, nome: string): string | undefined => {
  const f = m.fields.find((x) => Array.isArray(x) && String(x[0]).startsWith(nome)) as string[] | undefined;
  return f?.[1];
};
const de = (msgs: Message[], proto: string) => msgs.filter((m) => m.proto === proto);
const rot = (msgs: Message[], r: string) => msgs.filter((m) => String(m.label).startsWith(r));
const ETH = 14;

describe('ESP: tamanho do pacote (RFC 4303, seções 2 e 3.1; RFC 4106, seções 3.1 e 6)', () => {
  // IP externo 20, SPI e sequência 8, IV 8, pacote interno, preenchimento até múltiplo de 4, Pad Length e Next Header 2, ICV 16.
  it('modo túnel com AES-GCM, com e sem UDP (RFC 3948)', () => {
    expect([84, 576, 1400].map((n) => espTunnel(n))).toEqual([140, 632, 1456]);
    expect([84, 576, 1400].map((n) => espTunnel(n, true))).toEqual([148, 640, 1464]);
  });
  it('modo transporte: sem o segundo cabeçalho IP', () => {
    expect(espTransport(84)).toBe(120);
    for (let n = 21; n < 1400; n++) expect(espTransport(n)).toBeLessThan(espTunnel(n));
  });
  it('maior pacote interno que cabe em 1500 bytes', () => {
    expect(maxInner('esp')).toBe(1446);
    expect(maxInner('esp-natt')).toBe(1438);
    expect(espTunnel(1446)).toBeLessThanOrEqual(1500);
    expect(espTunnel(1447)).toBeGreaterThan(1500);
  });
});

describe('ESP: antirrepetição (RFC 4303, seção 3.4.3)', () => {
  it('a janela padrão é de 64 e não pode ser menor que 32', () => {
    expect(new ReplayWindow().size).toBe(64);
    expect(() => new ReplayWindow(31)).toThrow();
  });
  it('aceita fora de ordem dentro da janela, recusa repetido e o que está à esquerda dela', () => {
    const w = new ReplayWindow(64);
    [1, 2, 5, 4, 3].forEach((s) => {
      expect(w.check(s)).toBe('ok');
      w.accept(s);
    });
    expect(w.check(4)).toBe('repetido');
    w.accept(100);
    expect(w.check(36)).toBe('antigo');
    expect(w.check(37)).toBe('ok');
  });
  it('o primeiro pacote da SA tem número 1 (seção 3.3.3): o zero é recusado', () => {
    expect(new ReplayWindow().check(0)).not.toBe('ok');
  });
  it('no cenário do pacote alterado, a janela não avança', () => {
    const j = roda('e-alterado').raw.win as { seq: number; res: string; right: number }[];
    const i = j.findIndex((x) => x.res === 'icv');
    expect(i).toBeGreaterThan(0);
    expect(j[i].seq).toBeGreaterThan(j[i - 1].right);
    expect(j[i].right).toBe(j[i - 1].right);
  });
  it('no cenário do pacote repetido, a cópia é idêntica e recusada', () => {
    const tr = roda('e-repetido');
    const j = tr.raw.win as { seq: number; res: string }[];
    const r = j.filter((x) => x.res === 'repetido');
    expect(r).toHaveLength(1);
    expect(j.filter((x) => x.seq === r[0].seq && x.res === 'ok')).toHaveLength(1);
    const c = de(tr.msgs, 'ESP').filter((m) => campo(m, 'Sequence Number') === String(r[0].seq));
    expect(campo(c[0], 'ICV')).toBe(campo(c[c.length - 1], 'ICV'));
  });
});

describe('IKEv2: mensagens (RFC 7296)', () => {
  const ike = (id: string, extra: Params = {}) => de(roda(id, extra).msgs, 'IKEv2');
  it('o túnel nasce em quatro mensagens: IKE_SA_INIT e IKE_AUTH (seção 1.2)', () => {
    expect(ike('i-ok').map((m) => campo(m, 'Exchange Type'))).toEqual(['IKE_SA_INIT (34)', 'IKE_SA_INIT (34)', 'IKE_AUTH (35)', 'IKE_AUTH (35)']);
  });
  it('o cabeçalho tem 28 bytes e a mensagem na porta 4500 leva 4 zeros antes (seções 3.1 e 2.23)', () => {
    expect(ikeLen([])).toBe(28);
    todos().forEach(({ id, tr }) =>
      de(tr.msgs, 'IKEv2').forEach((m) => {
        const p4500 = campo(m, 'Portas UDP')!.includes('4500');
        expect(!!campo(m, 'Non-ESP Marker'), `${id}: ${m.label}`).toBe(p4500);
        expect(m.len, `${id}: ${m.label}`).toBe(ETH + 20 + 8 + (p4500 ? 4 : 0) + Number(campo(m, 'Length')));
      }),
    );
  });
  it('o SPI do respondedor é zero no primeiro pedido e na resposta que pede nova tentativa (seções 2.6 e 3.1)', () => {
    todos().forEach(({ id, tr }) =>
      rot(de(tr.msgs, 'IKEv2'), 'IKE_SA_INIT').forEach((m) => {
        const pedido = campo(m, 'Flags')!.includes('Response=0');
        const nova = /COOKIE|INVALID_KE|NO_PROPOSAL/.test(String(m.label));
        if (pedido || nova) expect(campo(m, 'SPI do respondedor'), `${id}: ${m.label}`).toMatch(/^0x0{16}$/);
        else expect(campo(m, 'SPI do respondedor'), `${id}: ${m.label}`).not.toMatch(/^0x0{16}$/);
      }),
    );
  });
  it('Message ID: 0 em todo IKE_SA_INIT, inclusive repetido, e 1 no IKE_AUTH (seções 2.2 e 2.6)', () => {
    todos().forEach(({ id, tr }) =>
      de(tr.msgs, 'IKEv2').forEach((m) => {
        const x = campo(m, 'Exchange Type')!;
        if (x.startsWith('IKE_SA_INIT')) expect(campo(m, 'Message ID'), id).toBe('0');
        if (x.startsWith('IKE_AUTH')) expect(campo(m, 'Message ID'), id).toBe('1');
      }),
    );
  });
  it('grupo recusado: a resposta indica o grupo e o novo pedido repete todas as propostas (seções 1.2 e 2.7)', () => {
    const m = ike('i-grupo');
    expect(campo(m[1], 'Notify')).toContain('INVALID_KE_PAYLOAD (17)');
    expect(campo(m[0], 'KE')).toContain('grupo 14');
    expect(campo(m[2], 'KE')).toContain('grupo 19');
    expect(campo(m[2], 'SA')).toBe(campo(m[0], 'SA'));
  });
  it('cookie: volta como primeira carga, com as demais inalteradas (seção 2.6)', () => {
    const m = ike('i-cookie').filter((x) => x.from !== 'att' && x.to !== 'att');
    expect(campo(m[1], 'Notify')).toContain('COOKIE (16390)');
    expect(campo(m[2], 'Notify')).toBe(campo(m[1], 'Notify'));
    const cargas = (x: Message) => x.fields.slice(x.fields.findIndex((f) => !Array.isArray(f) && f.sec.startsWith('Cargas')) + 1).filter(Array.isArray).map((f) => (f as string[]).slice(0, 2));
    expect(cargas(m[2])[0][0]).toContain('Notify');
    expect(cargas(m[2]).slice(1)).toEqual(cargas(m[0]));
  });
  it('AUTHENTICATION_FAILED vai cifrada e nenhuma SA é criada (seção 2.21.2)', () => {
    for (const iauth of ['psk', 'cert']) {
      const tr = roda('i-auth', { iauth });
      const u = de(tr.msgs, 'IKEv2').pop()!;
      expect(campo(u, 'Notify')).toContain('AUTHENTICATION_FAILED (24)');
      expect(u.enc).toBe(true);
      expect(tr.raw.sas).toEqual([]);
    }
  });
  it('TS_UNACCEPTABLE: a IKE SA existe e a Child SA não (seção 1.2)', () => {
    const tr = roda('i-ts');
    const u = de(tr.msgs, 'IKEv2').pop()!;
    expect(campo(u, 'Notify')).toContain('TS_UNACCEPTABLE (38)');
    expect(campo(u, 'AUTH')).toBeTruthy();
    const k = (tr.raw.sas as { proto: string }[]).map((s) => s.proto);
    expect(k).toContain('IKE');
    expect(k).not.toContain('ESP');
  });
  // Cada lado escolhe o SPI da SA que vai receber; as SAs vêm em pares, uma por sentido (RFC 4301, seção 4.1).
  it('o ESP leva o SPI escolhido por quem recebe', () => {
    const tr = roda('i-ok');
    const [, , req, res] = de(tr.msgs, 'IKEv2');
    const spi = (m: Message) => /0x[0-9a-f]{8}/.exec(campo(m, 'SA')!)![0];
    const esp = de(tr.msgs, 'ESP');
    expect(campo(esp.find((m) => m.from === 'gwa')!, 'SPI')).toBe(spi(res));
    expect(campo(esp.find((m) => m.from === 'gwb')!, 'SPI')).toBe(spi(req));
  });
  it('troca de chaves: REKEY_SA com o SPI de entrada do iniciador; a SA nova vem antes de apagar a antiga (seções 1.3.3 e 2.8)', () => {
    const tr = roda('e-chaves');
    const m = de(tr.msgs, 'IKEv2');
    expect(m.map((x) => campo(x, 'Exchange Type'))).toEqual(['CREATE_CHILD_SA (36)', 'CREATE_CHILD_SA (36)', 'INFORMATIONAL (37)', 'INFORMATIONAL (37)']);
    const antigoEntradaA = campo(de(tr.msgs, 'ESP').find((x) => x.from === 'gwb')!, 'SPI')!;
    expect(campo(m[0], 'Notify')).toContain('REKEY_SA (16393)');
    expect(campo(m[0], 'Notify')).toContain(antigoEntradaA);
    expect(campo(m[2], 'Delete')).toContain(antigoEntradaA);
  });
  it('NAT: detecção com quatro resumos, IKE_AUTH e ESP na porta 4500 (seção 2.23)', () => {
    const tr = roda('e-nat');
    const init = rot(de(tr.msgs, 'IKEv2'), 'IKE_SA_INIT');
    init.forEach((m) => {
      expect(m.fields.some((f) => Array.isArray(f) && f[1].includes('NAT_DETECTION_SOURCE_IP (16388)'))).toBe(true);
      expect(m.fields.some((f) => Array.isArray(f) && f[1].includes('NAT_DETECTION_DESTINATION_IP (16389)'))).toBe(true);
      expect(campo(m, 'Portas UDP')).toContain('500');
      expect(campo(m, 'Portas UDP')).not.toContain('4500');
    });
    rot(de(tr.msgs, 'IKEv2'), 'IKE_AUTH').forEach((m) => expect(campo(m, 'Portas UDP')).toContain('4500'));
    de(tr.msgs, 'ESP').forEach((m) => expect(campo(m, 'Portas UDP')).toContain('4500'));
    const ka = rot(tr.msgs, 'NAT-keepalive')[0];
    expect(campo(ka, 'Conteúdo')).toContain('0xff');
    expect(ka.from).toBe('gwa');
  });
  it('par fora do ar: INFORMATIONAL vazio, mesmo Message ID e esperas crescentes (seções 2.1 e 2.4)', () => {
    const m = ike('o-caido-ipsec');
    expect(m.length).toBeGreaterThan(3);
    expect(new Set(m.map((x) => campo(x, 'Message ID'))).size).toBe(1);
    const d = m.slice(1).map((x, i) => x.tSend - m[i].tSend);
    d.slice(1).forEach((x, i) => expect(x).toBeGreaterThan(d[i]));
  });
});

describe('WireGuard (artigo oficial, seções 2, 5 e 6)', () => {
  it('tamanhos das mensagens (seção 5.4)', () => {
    expect(WG_LEN).toEqual({ init: 148, resp: 92, cookie: 64, data0: 32 });
    expect([84, 576, 1400].map((n) => wgData(n))).toEqual([156, 636, 1468]);
    expect([84, 576, 1400].map((n) => wgData(n, true))).toEqual([176, 656, 1488]);
    expect(maxInner('wg')).toBe(1440);
    expect(maxInner('wg-v6')).toBe(1420);
  });
  it('temporizadores (seção 6.1)', () => {
    expect(WG_T).toEqual({ rekeyAfter: 120000, rejectAfter: 180000, rekeyAttempt: 90000, rekeyTimeout: 5000, keepalive: 10000 });
  });
  it('o respondedor só envia dados depois de receber dados do iniciador (seção 5.4)', () => {
    ['w-ok', 'w-carga', 'o-ping'].forEach((id) => {
      const m = de(roda(id).msgs, 'WireGuard');
      const resp = rot(m, 'Handshake Response').pop()!;
      const dados = m.filter((x) => x.id > resp.id);
      expect(dados[0].from, id).toBe(resp.to);
      expect(String(dados[0].label), id).toMatch(/^Dados/);
    });
  });
  it('tabela de pares: o prefixo mais específico decide, e pode não haver par (seções 2 e 3)', () => {
    const t = [{ peer: 'x', ips: ['0.0.0.0/0'] }, { peer: 'b', ips: ['10.2.0.0/24'] }];
    expect(lookupPeer(t, '10.2.0.20')).toBe('b');
    expect(lookupPeer(t, '10.3.0.1')).toBe('x');
    expect(lookupPeer([t[1]], '10.3.0.1')).toBeUndefined();
  });
  it('par desconhecido: nenhuma resposta (seção 5.1)', () => {
    expect(roda('w-mudo').msgs.filter((m) => m.from === 'gwb')).toEqual([]);
  });
  it('sob carga: o iniciador guarda o cookie e espera o temporizador; o mac2 passa a valer (seções 5.3 e 6.6)', () => {
    const m = de(roda('w-carga').msgs, 'WireGuard');
    const i = rot(m, 'Handshake Initiation');
    const c = rot(m, 'Cookie Reply')[0];
    expect(campo(i[0], 'mac2')).toMatch(/^0+$/);
    expect(campo(i[1], 'mac2')).not.toMatch(/^0+$/);
    expect(i[1].tSend - i[0].tSend).toBe(WG_T.rekeyTimeout);
    expect(c.len).toBeLessThan(i[0].len);
    expect(campo(i[1], 'unencrypted_ephemeral')).not.toBe(campo(i[0], 'unencrypted_ephemeral'));
  });
  it('mudança de rede: o destino da resposta é a última origem autêntica (seção 2.1)', () => {
    const m = de(roda('w-rede').msgs, 'WireGuard');
    const dst = (x: Message) => campo(x, 'IP de destino');
    const src = (x: Message) => campo(x, 'IP de origem');
    const ida = m.filter((x) => x.from === 'nb');
    const volta = m.filter((x) => x.from === 'gwb');
    expect(src(ida[0])).not.toBe(src(ida[ida.length - 1]));
    expect(dst(volta[volta.length - 1])).toBe(src(ida[ida.length - 1]));
  });
  it('par fora do ar: nova tentativa 15 s depois do envio, a cada 5 s, por 90 s (seções 6.4 e 6.5)', () => {
    const tr = roda('o-caido-wg');
    const d = rot(tr.msgs, 'Dados')[0];
    const i = rot(tr.msgs, 'Handshake Initiation');
    expect(i[0].tSend - d.tSend).toBe(WG_T.keepalive + WG_T.rekeyTimeout);
    i.slice(1).forEach((x, k) => expect(x.tSend - i[k].tSend).toBeCloseTo(WG_T.rekeyTimeout, 6));
    expect(i).toHaveLength(WG_T.rekeyAttempt / WG_T.rekeyTimeout);
  });
});

describe('MTU do túnel', () => {
  it('o aviso informa a MTU e o pacote ajustado cabe em 1500 bytes', () => {
    (['ipsec', 'wg'] as const).forEach((oproto) => {
      const tr = roda('o-mtu', { oproto });
      const av = de(tr.msgs, 'ICMP').find((m) => String(m.label).startsWith('ICMP 3/4'))!;
      expect(campo(av, 'MTU do próximo salto')).toBe(oproto === 'wg' ? '1420' : '1446');
      de(tr.msgs, oproto === 'wg' ? 'WireGuard' : 'ESP').forEach((m) => expect(m.len - ETH).toBeLessThanOrEqual(1500));
    });
  });
});

describe('associações: todo pacote de dados usa um identificador criado pelo receptor', () => {
  it('SPI do ESP e receiver_index do WireGuard existem na entrada de quem recebe', () => {
    todos().forEach(({ id, tr }) => {
      const sas = tr.raw.sas as { gw: string; dir: string; id: string }[];
      const nome = (k: string) => tr.cols.find((c) => c.key === k)!.label;
      tr.msgs.filter((m) => m.proto === 'ESP' || (m.proto === 'WireGuard' && campo(m, 'type') === '4')).forEach((m) => {
        if (['nat', 'att'].includes(m.to)) return;
        const v = m.proto === 'ESP' ? campo(m, 'SPI') : campo(m, 'receiver_index');
        expect(sas.some((s) => s.dir === 'entrada' && s.gw === nome(m.to) && s.id === v), id + ' ' + m.label).toBe(true);
      });
    });
  });
  it('nenhuma anotação divide o instante com o envio de uma mensagem para o lado do texto', () => {
    todos().forEach(({ id, tr }) => {
      tr.events.forEach((e) => expect(tr.msgs.some((m) => m.from === e.who && Math.abs(m.tSend - e.t) < 1e-9), id + ' ' + e.text).toBe(false));
    });
  });
});
