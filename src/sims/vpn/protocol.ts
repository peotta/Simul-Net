import type { ProtocolDef } from '../../sim-core/ui';
import { COLORS } from '../../sim-core';
import { controls } from './content/controls';
import { explain, setup } from './content/explain';
import { fundamentacao } from './content/fundamentacao';
import { reference } from './content/reference';
import { groupDoc, scenDoc, scenarios, stageTitles } from './content/scenarios';
import { tabs } from './content/tabs';
import { buildEsp, buildIke, buildOp, buildWg, type EspParams, type IkeParams, type OpParams, type WgParams } from './engine';
import { fmtTime } from './model';
import { topology } from './topology';

/** Simulador de VPN: IPsec (IKEv2 e ESP) e WireGuard. */
export const vpnProtocol: ProtocolDef = {
  id: 'vpn',
  label: 'VPN (IPsec e WireGuard)',
  stateTitle: 'Estado',
  rfcs: [
    [7296, 'IKEv2'],
    [4301, 'arquitetura do IPsec'],
    [4303, 'ESP'],
    [4106, 'AES-GCM no ESP'],
    [3948, 'ESP em UDP'],
    [8221, 'algoritmos do ESP'],
    [8247, 'algoritmos do IKEv2'],
    [9395, 'fim do IKEv1'],
  ],
  subs: [
    { key: 'ike', label: 'IKEv2', default: 'i-ok' },
    { key: 'esp', label: 'ESP', default: 'e-tunel' },
    { key: 'wg', label: 'WireGuard', default: 'w-ok' },
    { key: 'op', label: 'Operação', default: 'o-ping' },
  ],
  controls,
  scenarios,
  groupDoc,
  scenDoc,
  tabs,
  stageTitle: (sub) => stageTitles[sub],
  topology,
  topologyTitle: 'Topologia: redes, gateways e a Internet',
  timeLabel: fmtTime,
  legend: [
    { color: COLORS.plain, label: 'Negociação em claro (IKE_SA_INIT, handshake)' },
    { color: COLORS.enc, label: 'Controle cifrado (IKE_AUTH e seguintes, Cookie Reply)' },
    { color: COLORS.data, label: 'Dados no túnel (ESP, WireGuard)' },
    { color: COLORS.tcp, label: 'Tráfego fora do túnel' },
    { color: COLORS.bad, label: 'Recusado, perdido, forjado ou exposto' },
  ],
  build: (P, sub) => {
    if (sub === 'esp') return buildEsp(P as unknown as EspParams);
    if (sub === 'wg') return buildWg(P as unknown as WgParams);
    if (sub === 'op') return buildOp(P as unknown as OpParams);
    return buildIke(P as unknown as IkeParams);
  },
  explain: (tr) => explain(tr),
  reference,
  fundamentacao,
  setup,
};

export default vpnProtocol;
