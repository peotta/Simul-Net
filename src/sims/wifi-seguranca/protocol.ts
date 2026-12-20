import type { ProtocolDef } from '../../sim-core/ui';
import { COLORS } from '../../sim-core';
import { controls } from './content/controls';
import { fundamentacao } from './content/fundamentacao';
import { explain, setup } from './content/explain';
import { reference } from './content/reference';
import { groupDoc, scenDoc, scenarios, stageTitles } from './content/scenarios';
import { tabs } from './content/tabs';
import { buildEnt, buildPmf, buildPsk, buildSae, type EntParams, type PmfParams, type PskParams, type SaeParams } from './engine';
import { fmtTime, GREEN } from './model';
import { topology } from './topology';

/** Simulador de segurança Wi-Fi (RSNA, IEEE 802.11-2024, cláusula 12) nativo. */
export const wifiSegurancaProtocol: ProtocolDef = {
  id: 'wifi-seguranca',
  label: 'Wi-Fi: segurança (WPA2 e WPA3)',
  stateTitle: 'Estado',
  rfcs: [
    [3748, 'EAP'],
    [5216, 'EAP-TLS'],
    [9190, 'EAP-TLS 1.3'],
    [7664, 'Dragonfly (base do SAE)'],
    [8110, 'OWE'],
  ],
  subs: [
    { key: 'psk', label: 'WPA2-Personal', default: 'p-ok' },
    { key: 'sae', label: 'SAE (WPA3-Personal)', default: 's-ok' },
    { key: 'ent', label: 'Empresarial (802.1X)', default: 'e-tls' },
    { key: 'pmf', label: 'PMF e OWE', default: 'f-deauth' },
  ],
  controls,
  scenarios,
  groupDoc,
  scenDoc,
  tabs,
  stageTitle: (sub) => stageTitles[sub],
  topology,
  topologyTitle: 'Topologia: cliente, ponto de acesso, servidor e terceiros',
  timeLabel: fmtTime,
  legend: [
    { color: COLORS.plain, label: 'Gerência e EAP (autenticação, associação)' },
    { color: COLORS.enc, label: 'Chaves e frames protegidos (EAPOL-Key, SA Query, túnel)' },
    { color: COLORS.data, label: 'Dados cifrados' },
    { color: COLORS.tcp, label: 'RADIUS e respostas de controle' },
    { color: GREEN, label: 'Access-Accept' },
    { color: COLORS.bad, label: 'Perdido, forjado, em claro ou recusado' },
  ],
  build: (P, sub) => {
    if (sub === 'sae') return buildSae(P as unknown as SaeParams);
    if (sub === 'ent') return buildEnt(P as unknown as EntParams);
    if (sub === 'pmf') return buildPmf(P as unknown as PmfParams);
    return buildPsk(P as unknown as PskParams);
  },
  explain: (tr) => explain(tr),
  reference,
  fundamentacao,
  setup,
};

export default wifiSegurancaProtocol;
