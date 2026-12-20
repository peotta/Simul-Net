// Topologia do simulador de segurança Wi-Fi: o cliente, o AP, o servidor RADIUS (modo empresarial) e, nos cenários de risco,
// o equipamento de terceiro. Os nós e enlaces saem das colunas do trace.
import type { Trace } from '../../sim-core';
import type { TopologyDef } from '../../sim-core/ui';

const POS: Record<string, { x: number; y: number; kind: 'host' | 'router' | 'attacker'; w?: number }> = {
  sta: { x: 130, y: 110, kind: 'host' },
  ap: { x: 450, y: 110, kind: 'router', w: 150 },
  srv: { x: 770, y: 110, kind: 'router' },
  att: { x: 450, y: 230, kind: 'attacker', w: 190 },
  stb: { x: 130, y: 230, kind: 'host' },
};

export const topology = (_sub: string, tr: Trace): TopologyDef => {
  const keys = tr.cols.map((c) => c.key);
  const evil = !keys.includes('ap');
  const nodes: TopologyDef['nodes'] = tr.cols.map((c) => {
    const p = evil && c.key === 'att' ? { ...POS.ap, kind: 'attacker' as const, w: 190 } : POS[c.key];
    return { key: c.key, label: c.label, sub: c.sub, x: p.x, y: p.y, kind: p.kind, w: p.w };
  });
  const links: TopologyDef['links'] = [];
  if (keys.includes('ap')) links.push(['sta', 'ap', { label: 'rádio, ' + (tr.raw.sub === 'pmf' && tr.raw.fev === 'owe' && tr.raw.owe !== 'owe' ? 'sem cifra' : 'RSNA') }]);
  if (keys.includes('srv')) links.push(['ap', 'srv', { label: 'RADIUS UDP/1812' }]);
  if (keys.includes('att')) links.push(evil ? ['sta', 'att', { label: 'rádio, mesmo SSID' }] : ['att', 'sta', { label: 'rádio', dashed: true }]);
  if (keys.includes('stb')) links.push(['stb', 'ap', { label: 'rádio' }]);
  return {
    width: 900,
    height: keys.includes('att') || keys.includes('stb') ? 300 : 220,
    nodes,
    links,
    notes: (t: Trace, now: number): Record<string, string[]> => {
      const p = ((t.raw.port || []) as { t: number; open: boolean }[]).filter((x) => x.t <= now + 1e-9).pop();
      return keys.includes('ap') ? { ap: [p?.open ? 'Porta controlada aberta' : 'Porta controlada fechada'] } : {};
    },
  };
};
