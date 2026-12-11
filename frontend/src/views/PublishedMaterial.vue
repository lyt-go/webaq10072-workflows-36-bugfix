<script setup lang="ts">
import { computed, ref } from 'vue'
import { acceptCatalogDelivery, completeCatalogDelivery, exportCatalog, materialKinds, publicCatalog, type DeliveryChoice } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, refresh } = useLedger()
const kind = ref('全部')
const available = computed(() => publicCatalog(ledger.value).filter(r => kind.value === '全部' || r.kind === kind.value))
const pending = computed(() => ledger.value.deliveries.filter(r => r.state === '已受理').slice().reverse())
const history = computed(() => ledger.value.deliveries.filter(r => r.state === '已交付').slice().reverse())
const busy = ref(false)
const notes = ref<Record<string, string>>({})
// 正在等下载脚本响应的那次受理；值守可在等待期间改选暂缓交付。
let inflight = ''
const holding = ref(false)

function label(items: { title: string; version: number }[]) {
  return items.map(item => `${item.title} · 第 ${item.version} 版`).join('、')
}

function describe(delivery: { delivered: { title: string; version: number }[]; withdrawn: { title: string; version: number }[]; newlyReleased: { title: string; version: number }[] }) {
  let text = delivery.delivered.length
    ? `已交付公开清单：${label(delivery.delivered)}`
    : '本次没有可交付的已核发材料'
  if (delivery.withdrawn.length) text += `。原范围已撤下 ${label(delivery.withdrawn)}，不再交付`
  if (delivery.newlyReleased.length) text += `。${label(delivery.newlyReleased)} 属受理后新核发，需另发一次下载`
  return text
}

/** 交付动作：重读台账确认撤下/新增，再把已经冻结的范围写文件。 */
async function deliver(key: string, choice: DeliveryChoice) {
  const { downloadJson } = await import('@/handover/download')
  // 让脚本响应之后再结算，确保等待期间发生的核发变动不会混进本批。
  const { delivery } = completeCatalogDelivery(key, choice, notes.value[key] ?? '')
  refresh()
  if (choice === 'hold') {
    notice.value = '已暂缓交付，等待值守明确继续；已撤下的公告不会再交付'
    return
  }
  downloadJson('released-materials.json', exportCatalog(delivery.delivered))
  notice.value = describe(delivery)
}

/**
 * 点击即锁定受理范围：先冻结本次所选类别的公开清单，再让下载脚本响应。
 * 脚本响应期间发生的核发变动，不会改变这一次的受理范围。
 */
async function startDownload() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const accepted = acceptCatalogDelivery(kind.value)
    refresh()
    inflight = accepted.id
    holding.value = false
    notice.value = `已受理本次下载：${accepted.accepted.length ? label(accepted.accepted) : '所选类别暂无已核发材料'}`
    const { downloadJson } = await import('@/handover/download')
    if (holding.value) {
      // 值守在等响应时已明确暂缓：停在待确认，不产生下载。
      completeCatalogDelivery(accepted.id, 'hold', notes.value[accepted.id] ?? '')
      refresh()
      notice.value = '已暂缓交付，等待值守明确继续；已撤下的公告不会再交付'
      return
    }
    const { delivery } = completeCatalogDelivery(accepted.id, 'deliver', notes.value[accepted.id] ?? '')
    refresh()
    downloadJson('released-materials.json', exportCatalog(delivery.delivered))
    notice.value = describe(delivery)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '下载公开清单失败'
  } finally {
    inflight = ''
    busy.value = false
  }
}

/** 等待期间选择暂缓：脚本响应返回后停在待确认。 */
function requestHold(key: string) {
  if (inflight === key) {
    holding.value = true
    notice.value = '已请求暂缓，下载脚本响应后停在待确认'
    return
  }
  busy.value = true
  try {
    completeCatalogDelivery(key, 'hold', notes.value[key] ?? '')
    refresh()
    notice.value = '已暂缓交付，等待值守明确继续；已撤下的公告不会再交付'
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '暂缓交付失败'
  } finally {
    busy.value = false
  }
}

async function continueDelivery(key: string) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try { await deliver(key, 'deliver') }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '继续交付失败' }
  finally { busy.value = false }
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>发布目录</h2><p class="page-desc">查阅已核发的正文并下载本次筛选范围的公开清单。点击后即按当时范围受理，期间核发变动不会串入本批。</p></div><button class="btn primary" :disabled="busy" @click="startDownload">下载公开清单</button></header>
    <label>材料类别 <select v-model="kind"><option>全部</option><option v-for="name in materialKinds" :key="name">{{ name }}</option></select></label>
    <article v-for="item in available" :key="`${item.materialId}:${item.version}`" class="handover-card">
      <h3>{{ item.title }} · 第 {{ item.version }} 版</h3>
      <p>{{ item.kind }}</p>
      <div class="handover-body">{{ item.body }}</div>
    </article>
    <p v-if="!available.length">暂无已核发材料</p>
    <section v-if="pending.length" aria-label="待确认下载">
      <h3>待确认的下载</h3>
      <article v-for="delivery in pending" :key="delivery.id" class="handover-card">
        <h4>本次已受理范围 · 类别 {{ delivery.kind }} · {{ delivery.accepted.length }} 项</h4>
        <p class="handover-body">{{ label(delivery.accepted) || '所选类别暂无已核发材料' }}</p>
        <label>交付说明 <input v-model="notes[delivery.id]" maxlength="300" /></label>
        <div class="page-actions"><button class="btn primary" :disabled="busy && inflight !== delivery.id" @click="continueDelivery(delivery.id)">继续交付</button><button class="btn" @click="requestHold(delivery.id)">保留待确认</button></div>
      </article>
    </section>
    <section v-if="history.length" aria-label="已交付下载">
      <h3>已交付的下载</h3>
      <article v-for="delivery in history" :key="delivery.id" class="handover-card">
        <h4>{{ delivery.completedAt }} · 类别 {{ delivery.kind }} · 交付 {{ delivery.delivered.length }} 项</h4>
        <p class="handover-body">{{ label(delivery.delivered) || '无' }}</p>
        <p v-if="delivery.withdrawn.length">受理后撤下：{{ label(delivery.withdrawn) }}</p>
        <p v-if="delivery.newlyReleased.length">受理后新核发（未纳入本批）：{{ label(delivery.newlyReleased) }}</p>
        <p v-if="delivery.note">交付说明：{{ delivery.note }}</p>
      </article>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
