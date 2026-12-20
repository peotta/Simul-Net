// Conformidade do simulador de segurança Wi-Fi com a IEEE Std 802.11-2024 (cláusula 12), escrita a partir do texto da norma
// e independente das impressões digitais (golden).
import { describe, expect, it } from 'vitest';
import type { Message } from '../../src/sim-core';
import { scenarioParams } from '../../src/sim-core/ui';
import { wifiSegurancaProtocol as P } from '../../src/sims/wifi-seguranca/protocol';
import { LEN } from '../../src/sims/wifi-seguranca/model';

const roda = (id: string) => {
  const s = P.scenarios.find((x) => x.id === id)!;
  return P.build(scenarioParams(P.controls, s), s.sub);
};
const todos = () => P.scenarios.map((s) => ({ id: s.id, tr: roda(s.id) }));
const campo = (m: Message, nome: string): string | undefined => {
  const f = m.fields.find((x) => Array.isArray(x) && String(x[0]).startsWith(nome)) as string[] | undefined;
  return f?.[1];
};
const bit = (m: Message, nome: string): number => Number(new RegExp(nome + '=(\\d)').exec(campo(m, 'Key Information') ?? '')?.[1]);
const ek = (msgs: Message[], rot: string) => msgs.filter((m) => !m.lost && String(m.label).startsWith('EAPOL-Key ' + rot));

describe('4-way handshake: bits da Key Information (12.7.6.2 a 12.7.6.5)', () => {
  const esperado: Record<string, Record<string, number>> = {
    '1/4': { 'Key Ack': 1, 'Key MIC': 0, Install: 0, Secure: 0 },
    '2/4': { 'Key Ack': 0, 'Key MIC': 1, Install: 0, Secure: 0 },
    '3/4': { 'Key Ack': 1, 'Key MIC': 1, Install: 1, Secure: 1, 'Encrypted Key Data': 1 },
    '4/4': { 'Key Ack': 0, 'Key MIC': 1, Install: 0, Secure: 1 },
  };
  it('cada mensagem tem os bits da norma, em todos os cenários', () => {
    let n = 0;
    todos().forEach(({ id, tr }) =>
      Object.entries(esperado).forEach(([rot, bits]) =>
        ek(tr.msgs, rot).forEach((m) => {
          n++;
          expect(campo(m, 'Key Information'), `${id}: ${m.label}`).toContain('Key Type=1 (Pairwise)');
          Object.entries(bits).forEach(([b, v]) => expect(bit(m, b), `${id}: ${m.label} ${b}`).toBe(v));
        }),
      ),
    );
    expect(n).toBeGreaterThan(40);
  });
  // Key Descriptor Version: 2 com as AKMs 1 e 2 e cifra diferente de TKIP; 0 com as demais (12.7.2, bits 0-2).
  it('Key Descriptor Version 2 com PSK e 802.1X, 0 com SAE e OWE', () => {
    const ver = (id: string) => bit(ek(roda(id).msgs, '1/4')[0], 'Key Descriptor Version');
    expect(ver('p-ok')).toBe(2);
    expect(ver('e-tls')).toBe(2);
    expect(ver('s-ok')).toBe(0);
    expect(ver('f-owe')).toBe(0);
  });
  // O ANonce tem o mesmo valor nas mensagens 1 e 3 (12.7.6.1).
  it('o ANonce da mensagem 3 é o da mensagem 1', () => {
    todos().forEach(({ id, tr }) => {
      const m1 = ek(tr.msgs, '1/4')[0];
      const m3 = ek(tr.msgs, '3/4')[0];
      if (m1 && m3) expect(campo(m3, 'Key Nonce'), id).toBe(campo(m1, 'Key Nonce'));
    });
  });
  // A mensagem 4 não leva nonce nem Key Data (12.7.6.5).
  it('a mensagem 4 não tem nonce nem Key Data', () => {
    todos().forEach(({ id, tr }) => ek(tr.msgs, '4/4').forEach((m) => {
      expect(campo(m, 'Key Nonce'), id).toBe('0');
      expect(campo(m, 'Key Data Length'), id).toBe('0');
    }));
  });
});

describe('Key Replay Counter (12.7.2, alínea d)', () => {
  it('o AP incrementa o contador a cada EAPOL-Key; a resposta repete o da mensagem respondida', () => {
    todos().forEach(({ id, tr }) => {
      const keys = tr.msgs.filter((m) => String(m.label).startsWith('EAPOL-Key') && !/Grupo/.test(String(m.label)));
      let last = 0;
      let pend = 0;
      keys.forEach((m) => {
        const r = Number(campo(m, 'Key Replay Counter'));
        if (bit(m, 'Key Ack') === 1) {
          expect(r, `${id}: ${m.label}`).toBeGreaterThan(last);
          last = r;
          if (!m.lost) pend = r;
        } else expect(r, `${id}: ${m.label}`).toBe(pend);
      });
    });
  });
});

describe('Repetições do 4-way handshake (12.7.6.6)', () => {
  it('senha errada: a mensagem 1 sai dot11RSNAConfigPairwiseUpdateCount (3) vezes, a primeira repetição 100 ms depois, e o AP desautentica', () => {
    const tr = roda('p-senha');
    const m1 = ek(tr.msgs, '1/4');
    expect(m1).toHaveLength(3);
    const m2 = ek(tr.msgs, '2/4')[0];
    expect(m1[1].tSend - m2.tArr).toBeGreaterThanOrEqual(100);
    expect(m1[1].tSend - m2.tArr).toBeLessThan(101);
    expect(ek(tr.msgs, '3/4')).toHaveLength(0);
    expect(tr.msgs[tr.msgs.length - 1].label).toBe('Deauthentication');
  });
  it('mensagem 3 perdida: o AP a repete com contador maior e o cliente responde com esse valor', () => {
    const tr = roda('p-perda3');
    const m3 = tr.msgs.filter((m) => String(m.label).startsWith('EAPOL-Key 3/4'));
    expect(m3).toHaveLength(2);
    expect(m3[0].lost).toBe(true);
    const m4 = ek(tr.msgs, '4/4')[0];
    expect(Number(campo(m3[1], 'Key Replay Counter'))).toBeGreaterThan(Number(campo(m3[0], 'Key Replay Counter')));
    expect(campo(m4, 'Key Replay Counter')).toBe(campo(m3[1], 'Key Replay Counter'));
  });
});

describe('Handshake de grupo (12.7.7.1)', () => {
  it('mensagem 1: Group, Secure, MIC, Ack e Key Data cifrado; mensagem 2: Secure e MIC, sem Ack', () => {
    const tr = roda('p-grupo');
    const [g1] = ek(tr.msgs, 'Grupo 1/2');
    const [g2] = ek(tr.msgs, 'Grupo 2/2');
    expect(campo(g1, 'Key Information')).toContain('Key Type=0 (Group)');
    expect([bit(g1, 'Secure'), bit(g1, 'Key MIC'), bit(g1, 'Key Ack'), bit(g1, 'Install'), bit(g1, 'Encrypted Key Data')]).toEqual([1, 1, 1, 0, 1]);
    expect([bit(g2, 'Secure'), bit(g2, 'Key MIC'), bit(g2, 'Key Ack'), bit(g2, 'Install')]).toEqual([1, 1, 0, 0]);
  });
});

describe('SAE (12.4.7)', () => {
  const sae = (id: string) => roda(id).msgs.filter((m) => String(m.label).startsWith('SAE'));
  it('Commit e Confirm são Authentication com algoritmo 3 e sequências 1 e 2', () => {
    ['s-ok', 's-senha', 's-clog', 's-trans-def'].forEach((id) => sae(id).forEach((m) => {
      expect(campo(m, 'Subtipo'), `${id}: ${m.label}`).toBe('Authentication (11)');
      expect(campo(m, 'Authentication Algorithm'), `${id}: ${m.label}`).toBe('3 (SAE)');
      expect(campo(m, 'Transaction Sequence'), `${id}: ${m.label}`).toBe(/Commit/.test(String(m.label)) ? '1' : '2');
    }));
  });
  // Um lado confirma depois de ter se comprometido e de o par ter se comprometido (12.4.5.1).
  it('nenhum Confirm antes dos dois Commits', () => {
    ['s-ok', 's-senha', 's-trans-def'].forEach((id) => {
      const ms = sae(id);
      const firstConfirm = ms.findIndex((m) => /Confirm/.test(String(m.label)));
      const commits = ms.slice(0, firstConfirm).filter((m) => /Commit/.test(String(m.label)));
      expect(new Set(commits.map((m) => m.from)), id).toEqual(new Set(['sta', 'ap']));
    });
  });
  it('senha errada: o AP não envia Confirm e não há associação', () => {
    const tr = roda('s-senha');
    expect(tr.msgs.filter((m) => /Confirm/.test(String(m.label)) && m.from === 'ap')).toHaveLength(0);
    expect(tr.msgs.some((m) => /Association/.test(String(m.label)))).toBe(false);
  });
  it('token anti-clogging: status 76 e o Commit repetido leva o token (12.4.6 e 12.4.7.5)', () => {
    const ms = sae('s-clog');
    const req = ms.find((m) => /pede token/.test(String(m.label)))!;
    expect(campo(req, 'Status Code')).toMatch(/^76 /);
    const rep = ms.find((m) => /com token/.test(String(m.label)))!;
    expect(campo(rep, 'Anti-Clogging Token')).toBeDefined();
    expect(rep.len).toBe(LEN.saeCommit + LEN.saeToken);
  });
});

describe('PMF e SA Query (12.6.17 e 11.13)', () => {
  it('sem PMF, a Deauthentication forjada derruba o cliente; com PMF, segue um SA Query protegido e não há reconexão', () => {
    const sem = roda('f-deauth');
    const com = roda('f-deauth-pmf');
    expect(sem.msgs.some((m) => /Association Request/.test(String(m.label)))).toBe(true);
    expect(com.msgs.some((m) => /Association Request/.test(String(m.label)))).toBe(false);
    const forj = com.msgs.find((m) => /forjada/.test(String(m.label)))!;
    expect(campo(forj, 'Flags')).toContain('Protected Frame=0');
    expect(campo(forj, 'Address 2 (TA)')).toBe(com.cols.find((c) => c.key === 'ap')!.addr);
    const q = com.msgs.filter((m) => /SA Query/.test(String(m.label)));
    expect(q.map((m) => campo(m, 'Action'))).toEqual(['0 (Request)', '1 (Response)']);
    q.forEach((m) => expect(campo(m, 'Flags')).toContain('Protected Frame=1'));
    expect(campo(q[0], 'Transaction Identifier')).toBe(campo(q[1], 'Transaction Identifier'));
  });
  it('AP com MFPR=1 e cliente com MFPC=0: associação recusada (Tabela 12-5)', () => {
    const tr = roda('f-mfpr');
    expect(campo(tr.msgs[tr.msgs.length - 1], 'Status Code')).toMatch(/^31 /);
    expect(tr.msgs.some((m) => String(m.label).startsWith('EAPOL-Key'))).toBe(false);
  });
  it('com PMF negociada, a mensagem 3 entrega também a IGTK', () => {
    ['s-ok', 'e-tls', 'f-owe'].forEach((id) => expect(JSON.stringify(ek(roda(id).msgs, '3/4')[0].fields), id).toContain('IGTK KDE'));
    expect(JSON.stringify(ek(roda('p-ok').msgs, '3/4')[0].fields)).not.toContain('IGTK KDE');
  });
});

describe('PMKSA em cache e OWE', () => {
  it('reconexão com PMKID: nenhuma mensagem RADIUS nem EAP (12.6.8.3)', () => {
    const tr = roda('e-cache');
    expect(tr.msgs.some((m) => m.proto === 'RADIUS' || /^EAP-/.test(String(m.label)))).toBe(false);
    expect(campo(tr.msgs.find((m) => m.label === 'Association Request')!, 'RSN')).toContain('PMKID');
  });
  it('OWE: o Diffie-Hellman Parameter nas duas mensagens de associação e a AKM 18 (12.14.2)', () => {
    const tr = roda('f-owe');
    ['Association Request', 'Association Response'].forEach((l) => expect(campo(tr.msgs.find((m) => m.label === l)!, 'Diffie-Hellman Parameter'), l).toContain('grupo 19'));
    expect(campo(tr.msgs.find((m) => m.label === 'Association Request')!, 'RSN')).toContain('00-0F-AC:18');
  });
  it('rede aberta: dados com Protected Frame=0; nos demais cenários, dados só depois da mensagem 4', () => {
    expect(campo(roda('f-aberta').msgs.find((m) => /Dados/.test(String(m.label)))!, 'Flags')).toContain('Protected Frame=0');
    todos().filter(({ id }) => !['f-aberta', 'p-grupo', 'f-deauth', 'f-deauth-pmf'].includes(id)).forEach(({ id, tr }) => {
      const d = tr.msgs.findIndex((m) => String(m.label).startsWith('Dados'));
      if (d < 0) return;
      const m4 = tr.msgs.findIndex((m) => String(m.label).startsWith('EAPOL-Key 4/4'));
      expect(m4, id).toBeGreaterThanOrEqual(0);
      expect(m4, id).toBeLessThan(d);
    });
  });
});

describe('Tamanhos (convenção em docs/arquitetura.md)', () => {
  it('EAPOL-Key sem Key Data: 24 + 8 + 4 + 95 + 4 = 135 bytes', () => {
    expect(ek(roda('p-ok').msgs, '4/4')[0].len).toBe(135);
  });
  it('Deauthentication: cabeçalho de 24, motivo de 2 e FCS de 4', () => expect(LEN.deauth).toBe(30));
  it('SAE Commit no grupo 19: 24 + 6 + 2 + 32 + 64 + 4 bytes', () => expect(LEN.saeCommit).toBe(132));
});
