// Topologia do simulador de VPN: os nós saem das colunas do trace, e o enlace entre os pares muda com o estado do túnel.
import type { Trace } from '../../sim-core';
import type { TopologyDef, TopoKind } from '../../sim-core/ui';
import type { PeerLog } from './engine';

const KIND: Record<string, TopoKind> = { pca: 'host', srv: 'host', nb: 'host', gwa: 'router', gwb: 'router', gwc: 'router', nat: 'router', web: 'cloud', dns: 'cloud', att: 'attacker' };

export const topology = (_sub: string, tr: Trace): TopologyDef => {
  const keys = tr.cols.map((c) => c.key);
  const has = (k: string) => keys.includes(k);
  // linha principal, na ordem do caminho; os demais nós ficam acima, longe dos textos que aparecem sob os gateways
  const main = ['pca', 'nb', 'gwa', 'nat', ...(has('att') && !has('gwa') ? ['att'] : []), 'gwb', 'srv'].filter(has);
  const above = keys.filter((k) => !main.includes(k));
  const x = (i: number, n: number) => (n === 2 ? 200 + i * 500 : 100 + (i * 700) / (n - 1));
  const nodes: TopologyDef['nodes'] = tr.cols.map((c) => {
    const i = main.indexOf(c.key);
    const base = i >= 0 ? { x: x(i, main.length), y: above.length ? 190 : 90 } : { x: above.length === 1 ? (c.key === 'gwc' ? x(main.length - 1, main.length) : 450) : 330 + above.indexOf(c.key) * 330, y: 50 };
    return { key: c.key, label: c.label, sub: c.sub, kind: tr.raw.ev === 'transporte' ? 'host' : KIND[c.key], w: 140, ...base };
  });
  const links: TopologyDef['links'] = [];
  const caiu = tr.raw.ev === 'caido';
  for (let i = 1; i < main.length; i++) {
    const [a, b] = [main[i - 1], main[i]];
    const lan = a === 'pca' || b === 'srv';
    links.push([a, b, { label: lan ? 'rede interna' : a === 'gwa' && b === 'nat' ? 'rede privada' : 'Internet', down: caiu && b === 'gwb' }]);
  }
  if (has('gwc')) links.push(['gwa', 'gwc', { label: 'Internet' }]);
  if (has('web')) links.push([tr.raw.total ? 'gwb' : 'nb', 'web', { label: 'Internet' }], [tr.raw.total ? 'gwb' : 'nb', 'dns', { label: 'Internet' }]);
  if (has('att') && has('gwa')) {
    if (tr.raw.ev === 'alterado') links.push(['gwa', 'att', { label: 'no caminho', dashed: true }]);
    links.push(['att', 'gwb', { label: 'Internet', dashed: true }]);
  }
  return {
    width: 900,
    height: above.length ? 300 : 200,
    nodes,
    links,
    notes: (t: Trace, now: number): Record<string, string[]> => {
      const out: Record<string, string[]> = {};
      const st = t.states.filter((s) => s.key === 'tunel' && s.t <= now + 1e-9).pop();
      const g = has('gwa') ? 'gwa' : 'gwb';
      if (st) out[g] = ['Túnel: ' + st.val];
      const p = (t.raw.peers as PeerLog[]).filter((q) => q.gw === 'GW-B' && q.t <= now + 1e-9).pop();
      if (p && t.raw.ev === 'rede') out.gwb = ['Notebook em ' + p.rows[0].end];
      return out;
    },
  };
};
