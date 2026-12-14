import api from '../client'

export interface StoragePool {
  storage:  string
  type:     string        // dir | lvm | lvmthin | nfs | cifs | pbs | zfspool | btrfs | ...
  content?: string        // "iso,backup,vztmpl" — liste CSV
  avail?:   number        // bytes
  total?:   number        // bytes
  used?:    number        // bytes
  active?:  number        // 0|1
  enabled?: number        // 0|1
  shared?:  number        // 0|1
  _node:    string        // noeud source (annoté par l'API Harmony)
  _shared:  boolean
}

export interface StorageItem {
  volid:   string
  content: string         // iso | backup | images | vztmpl | rootdir
  format?: string         // raw | qcow2 | vmdk | iso | tgz | vma.zst ...
  size?:   number         // bytes
  ctime?:  number         // unix timestamp
  notes?:  string
  vmid?:   number
}

export const listStorages = (
  clusterId: string
): Promise<{ storages: StoragePool[]; nodes: string[] }> =>
  api.get<{ storages: StoragePool[]; nodes: string[] }>(
    `/clusters/${clusterId}/storages`
  ).then(r => r.data)

export const listStorageContent = (
  clusterId: string,
  storage: string,
  node: string,
  content?: string
): Promise<StorageItem[]> =>
  api.get<{ content: StorageItem[] }>(
    `/clusters/${clusterId}/storages/${storage}/content`,
    { params: { node, ...(content ? { content } : {}) } }
  ).then(r => r.data.content)
