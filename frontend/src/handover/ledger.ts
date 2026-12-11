import { listRows } from '@/data/local-store'
import { MODULE_BY_KEY } from '@/data/modules'

export const materialKinds = ['简报正文', '离线摘录', '发布清单'] as const
export const receivingDesks = ['早班', '晚班', '发布值守'] as const
export type MaterialKind = typeof materialKinds[number]
export type Desk = typeof receivingDesks[number]

type Source = { module: string; row: number; title: string; state: string }
type Material = { id: string; title: string; kind: MaterialKind; revisions: Revision[] }
type Revision = { number: number; body: string; createdAt: string; state: '草稿' | '已核发' | '已撤回'; source?: Source }
type Handover = { id: string; materialId: string; revision: number; desk: Desk; state: '待领取' | '已领取' | '已办结' | '已退回'; createdAt: string; receipt?: Receipt }
type Receipt = { materialTitle: string; body: string; kind: MaterialKind; revision: number; source?: Source; receivedAt: string; resolution?: string; signoff?: CatalogSignoff }
type Event = { id: string; at: string; action: string; target: string; desk?: Desk }
export type ReceiptCheck = { id: string; title: string; revision: number; result: '相符' | '有出入'; note: string; checkedAt: string }

/** 公开清单里的一格：材料版本是交付与核签的共同锚点。 */
export type CatalogItem = { materialId: string; title: string; kind: MaterialKind; version: number; body: string }
/** 一次下载：点击时锁定受理范围，交付时再按最新核发状态收窄。 */
export type CatalogDelivery = {
  id: string
  acceptedAt: string
  completedAt?: string
  kind: string
  state: '已受理' | '已交付'
  accepted: CatalogItem[]
  delivered: CatalogItem[]
  withdrawn: CatalogItem[]
  newlyReleased: CatalogItem[]
  narrowed: boolean
  note: string
}
export type CatalogSignoff = {
  deliveryId: string
  signedAt: string
  note: string
  items: { title: string; kind: MaterialKind; version: number }[]
  noticeTitle: string
  noticeBody: string
  noticeRevision: number
}
type Ledger = { version: 1; materials: Material[]; handovers: Handover[]; events: Event[]; checks: ReceiptCheck[]; deliveries: CatalogDelivery[] }

const storageKey = 'inject-filter-desk:handover:v1'
const now = () => new Date().toISOString()
const id = () => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`

export function readLedger(): Ledger {
  const data = localStorage.getItem(storageKey)
  if (!data) return { version: 1, materials: [], handovers: [], events: [], checks: [], deliveries: [] }
  const loaded = JSON.parse(data) as Partial<Ledger>
  if (loaded.version !== 1 || !Array.isArray(loaded.materials) || !Array.isArray(loaded.handovers) || !Array.isArray(loaded.events)) {
    throw new Error('交接台账格式无法读取')
  }
  return { version: 1, materials: loaded.materials, handovers: loaded.handovers, events: loaded.events,
    checks: Array.isArray(loaded.checks) ? loaded.checks : [],
    deliveries: Array.isArray(loaded.deliveries) ? loaded.deliveries : [] }
}

function update<T>(operation: (ledger: Ledger) => T): T {
  const ledger = readLedger()
  const result = operation(ledger)
  localStorage.setItem(storageKey, JSON.stringify(ledger))
  return result
}

function append(ledger: Ledger, action: string, target: string, desk?: Desk) {
  ledger.events.push({ id: id(), at: now(), action, target, desk })
}

function materialAt(ledger: Ledger, key: string) {
  const item = ledger.materials.find(r => r.id === key)
  if (!item) throw new Error('没有找到此材料')
  return item
}

function revisionAt(item: Material, number: number) {
  const revision = item.revisions.find(r => r.number === number)
  if (!revision) throw new Error('没有找到此材料版本')
  return revision
}

function handoverAt(ledger: Ledger, key: string) {
  const item = ledger.handovers.find(r => r.id === key)
  if (!item) throw new Error('没有找到此交接')
  return item
}

export function listSourceRecords() {
  return ['filter', 'whitelist', 'sanitize', 'batch'].flatMap(module => {
    const info = MODULE_BY_KEY.get(module)
    return info ? listRows(module).map(row => ({ module, row: row.id, title: `${info.name} · ${row[info.fields[0]]}`, state: row.status })) : []
  })
}

function makeRevision(number: number, body: string, source?: Source): Revision {
  const text = body.trim()
  if (!text || text.length > 60000) throw new Error('正文须为 1 至 60000 字符')
  return { number, body: text, createdAt: now(), state: '草稿', source }
}

export function registerMaterial(title: string, kind: MaterialKind, body: string, source?: Source) {
  const label = title.trim()
  if (!label || label.length > 80) throw new Error('标题须为 1 至 80 字符')
  if (!materialKinds.includes(kind)) throw new Error('材料类别无效')
  return update(ledger => {
    const item = { id: id(), title: label, kind, revisions: [makeRevision(1, body, source)] }
    ledger.materials.push(item)
    append(ledger, '登记材料', item.id)
    return item.id
  })
}

export function reviseMaterial(key: string, body: string, source?: Source) {
  return update(ledger => {
    const item = materialAt(ledger, key)
    const number = item.revisions[item.revisions.length - 1].number + 1
    item.revisions.push(makeRevision(number, body, source))
    append(ledger, '登记修订', item.id)
  })
}

export function changeRelease(key: string, number: number, next: '已核发' | '已撤回') {
  return update(ledger => {
    const revision = revisionAt(materialAt(ledger, key), number)
    if (next === '已核发' && revision.state !== '草稿') throw new Error('只能核发草稿版本')
    if (next === '已撤回' && revision.state !== '已核发') throw new Error('只能撤回已核发版本')
    revision.state = next
    append(ledger, next === '已核发' ? '核发材料' : '撤回核发', key)
    const suspended = ledger.deliveries.filter(delivery => delivery.state === '已受理').length
    const message = next === '已核发' ? '版本已核发' : '已撤回核发'
    return { message, suspended }
  })
}

export function dispatchMaterial(key: string, number: number, desk: Desk) {
  if (!receivingDesks.includes(desk)) throw new Error('接班席无效')
  return update(ledger => {
    const item = materialAt(ledger, key)
    const revision = revisionAt(item, number)
    if (revision.state !== '已核发') throw new Error('该版本当前未核发')
    const transfer: Handover = { id: id(), materialId: key, revision: number, desk, state: '待领取', createdAt: now() }
    ledger.handovers.push(transfer)
    append(ledger, '送交接班席', transfer.id, desk)
    return transfer.id
  })
}

export function receiveHandover(key: string) {
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '待领取') throw new Error('此交接已经受理')
    const material = materialAt(ledger, handover.materialId)
    const revision = revisionAt(material, handover.revision)
    if (revision.state !== '已核发') throw new Error('材料已失去领取资格')
    handover.receipt = { materialTitle: material.title, body: revision.body, revision: revision.number,
      kind: material.kind, source: revision.source, receivedAt: now() }
    handover.state = '已领取'
    append(ledger, '领取材料', key, handover.desk)
  })
}

export function resolveHandover(key: string, next: '已办结' | '已退回', explanation: string) {
  const reason = explanation.trim()
  if (!reason || reason.length > 300) throw new Error('办理说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '已领取' || !handover.receipt) throw new Error('只有已领取的交接可以办结或退回')
    handover.state = next
    handover.receipt.resolution = reason
    append(ledger, next === '已办结' ? '办结交接' : '退回交接', key, handover.desk)
  })
}

export function publicCatalog(ledger: Ledger): CatalogItem[] {
  return ledger.materials.flatMap(material => material.revisions.filter(r => r.state === '已核发').map(revision => ({
    materialId: material.id, title: material.title, kind: material.kind, version: revision.number, body: revision.body,
  })))
}

/** 只按点击时已受理的范围下载；核发变动不会串进这一批。 */
export function exportCatalog(items: CatalogItem[]) {
  return { version: 1, materials: items.map(({ title, kind, version, body }) => ({ title, kind, version, body })) }
}

export type DeliveryChoice = 'deliver' | 'hold'

/**
 * 受理一次下载：把点击时看到的公开范围（所选类别）冻结成快照。
 * 此后即使核发状态再变，也以此快照为本次下载的受理范围。
 */
export function acceptCatalogDelivery(kind: string): CatalogDelivery {
  return update(ledger => {
    const items = publicCatalog(ledger).filter(item => kind === '全部' || item.kind === kind)
    const delivery: CatalogDelivery = { id: id(), acceptedAt: now(), kind, state: '已受理',
      accepted: items.map(item => ({ ...item })), delivered: [], withdrawn: [], newlyReleased: [], narrowed: false, note: '' }
    ledger.deliveries.push(delivery)
    append(ledger, '受理公开清单下载', delivery.id)
    return delivery
  })
}

/**
 * 交付一次已受理的下载。交付时重新读取台账：
 * - 已撤下的公告从本次范围中剔除，不能再交付；
 * - 受理之后才核发的公告不算这一批，留到下一次下载。
 * 若因此缩小了原范围，可选择照常交付收窄后的清单，或停在待确认等值守明确继续。
 */
export function completeCatalogDelivery(key: string, choice: DeliveryChoice, explanation = ''): { delivery: CatalogDelivery; changed: boolean } {
  return update(ledger => {
    const delivery = ledger.deliveries.find(r => r.id === key)
    if (!delivery) throw new Error('没有找到此下载受理记录')
    if (delivery.state !== '已受理') throw new Error('此次下载已经处理')
    const latest = publicCatalog(ledger)
    const still = new Map(latest.map(item => [`${item.materialId}:${item.version}`, item]))
    const delivered = delivery.accepted.filter(item => still.has(`${item.materialId}:${item.version}`)).map(item => ({ ...still.get(`${item.materialId}:${item.version}`)! }))
    const acceptedKeys = new Set(delivery.accepted.map(item => `${item.materialId}:${item.version}`))
    const withdrawn = delivery.accepted.filter(item => !still.has(`${item.materialId}:${item.version}`))
    const newlyReleased = latest.filter(item => !acceptedKeys.has(`${item.materialId}:${item.version}`) && (delivery.kind === '全部' || item.kind === delivery.kind))
    const changed = withdrawn.length > 0 || newlyReleased.length > 0
    delivery.withdrawn = withdrawn.map(item => ({ ...item }))
    delivery.newlyReleased = newlyReleased.map(item => ({ ...item }))
    delivery.narrowed = withdrawn.length > 0
    if (choice === 'hold') {
      append(ledger, '暂缓交付公开清单', delivery.id)
      delivery.note = explanation.trim().slice(0, 300)
      return { delivery, changed }
    }
    delivery.state = '已交付'
    delivery.delivered = delivered
    delivery.completedAt = now()
    delivery.note = explanation.trim().slice(0, 300)
    append(ledger, changed ? '按收窄范围交付公开清单' : '交付公开清单', delivery.id)
    return { delivery, changed }
  })
}

/** 值班接班人用实际交付的公开清单核签纸本查阅通知。 */
export function signOffCatalogDelivery(key: string, explanation: string) {
  const note = explanation.trim()
  if (!note || note.length > 300) throw new Error('核签说明须为 1 至 300 字符')
  return update(ledger => {
    const handover = handoverAt(ledger, key)
    if (handover.state !== '已领取' || !handover.receipt) throw new Error('只有已领取的交接可以核签')
    // 只认真正交付过这份材料版本的公开清单：受理时看到、但已撤下的公告不算数；
    // 受理后新核发的公告也还没进入任何一份公开清单。取最早交付的那一次，
    // 之后另发的下载不会改写这次核签所依据的清单。
    const deliveries = ledger.deliveries
      .filter(delivery => delivery.state === '已交付')
      .filter(delivery => delivery.delivered.some(item => item.materialId === handover.materialId && item.version === handover.revision))
      .sort((a, b) => (a.completedAt ?? '').localeCompare(b.completedAt ?? ''))
    const delivery = deliveries[0]
    if (!delivery) throw new Error('实际交付的公开清单里没有这份通知，无法核签')
    const notice = delivery.delivered.find(item => item.materialId === handover.materialId && item.version === handover.revision)!
    handover.receipt.signoff = { deliveryId: delivery.id, signedAt: now(), note,
      items: delivery.delivered.map(({ title, kind, version }) => ({ title, kind, version })),
      noticeTitle: notice.title, noticeBody: notice.body, noticeRevision: notice.version }
    append(ledger, '按公开清单核签纸本通知', handover.id, handover.desk)
    return handover
  })
}

/** 公开联动入口：核发/撤回变动后，记录一条带材料名的摘要事件，供发布目录与接班办理共同核对。 */
export function releaseChangeSummary(action: string, key: string, number: number) {
  return update(ledger => {
    const item = materialAt(ledger, key)
    append(ledger, action, `${item.title} · 第 ${number} 版`)
  })
}

export function internalReceipt(ledger: Ledger, key: string) {
  const handover = handoverAt(ledger, key)
  if (!handover.receipt) throw new Error('尚无领取凭据')
  const signoff = handover.receipt.signoff
  const notice = signoff ? { title: signoff.noticeTitle, body: signoff.noticeBody, revision: signoff.noticeRevision } : undefined
  return { version: 1, ...handover, receipt: { ...handover.receipt, ...(notice ? { notice } : {}) } }
}

export function recordReceiptCheck(title: string, revision: number, result: ReceiptCheck['result'], note: string) {
  const explanation = note.trim()
  if (!explanation || explanation.length > 300) throw new Error('核对说明须为 1 至 300 字符')
  return update(ledger => {
    const item = { id: id(), title, revision, result, note: explanation, checkedAt: now() }
    ledger.checks.push(item)
    append(ledger, `回执核对${result}`, item.id)
    return item.id
  })
}
