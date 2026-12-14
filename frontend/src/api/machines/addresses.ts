import api from '../client'

export interface NetCard { iface: string; mac: string; bridge: string; ip: string }

/** Cartes réseau d'une machine, avec l'adresse IP quand elle est connue */
export const vmAddresses = (clusterId: string, kind: string, vmid: number, node: string) =>
  api.get<{ cards: NetCard[] }>(`/clusters/${clusterId}/vms/${kind}/${vmid}/addresses`, { params: { node } })
    .then(r => r.data.cards)
