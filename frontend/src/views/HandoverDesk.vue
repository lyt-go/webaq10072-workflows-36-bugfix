<script setup lang="ts">
import { computed, ref } from 'vue'
import { internalReceipt, receivingDesks, receiveHandover, resolveHandover, signOffCatalogDelivery, type Desk } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, notice, error, run } = useLedger()
const desk = ref<Desk>('早班')
const selected = ref('')
const explanation = ref('')
const signNote = ref('')
const transfers = computed(() => ledger.value.handovers.filter(r => r.desk === desk.value))
const active = computed(() => transfers.value.find(r => r.id === selected.value))
const title = (key: string) => ledger.value.materials.find(r => r.id === key)?.title ?? '已归档材料'
const signoff = computed(() => active.value?.receipt?.signoff)
const delivered = computed(() => ledger.value.deliveries.filter(r => r.state === '已交付').slice().reverse())
const pending = computed(() => ledger.value.deliveries.filter(r => r.state === '已受理').length)
// 本次交接的版本是否真的出现在某一次实际交付的公开清单里。
const deliverable = computed(() => !!active.value && delivered.value.some(d => d.delivered.some(item =>
  item.materialId === active.value!.materialId && item.version === active.value!.revision)))

function resolve(next: '已办结' | '已退回') {
  const current = active.value
  if (run(() => {
    // 办结纸本通知前，必须先按实际交付的公开清单核签；未取得文件则继续等待。
    if (next === '已办结' && current?.receipt && !current.receipt.signoff) {
      if (!deliverable.value) throw new Error('尚未取得含这份通知的公开清单，继续等待后再办')
      signOffCatalogDelivery(selected.value, explanation.value)
    }
    resolveHandover(selected.value, next, explanation.value)
    return true
  }, '办理结果已登记')) explanation.value = ''
}

function signPaperNotice() {
  if (run(() => { signOffCatalogDelivery(selected.value, signNote.value); return true }, '已按公开清单核签纸本查阅通知')) signNote.value = ''
}

async function exportReceipt() {
  const { downloadJson } = await import('@/handover/download')
  run(() => downloadJson('handover-receipt.json', internalReceipt(ledger.value, selected.value)), '内部回执已生成')
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>接班办理</h2><p class="page-desc">领取已核发材料、核对实收正文；纸本查阅通知须按实际交付的公开清单核签后再办结。</p></div></header>
    <label>值守席 <select v-model="desk" @change="selected = ''; explanation = ''"><option v-for="name in receivingDesks" :key="name">{{ name }}</option></select></label>
    <ul class="handover-list">
      <li v-for="item in transfers" :key="item.id">
        <button class="btn" @click="selected = item.id; explanation = ''">{{ title(item.materialId) }} · 第 {{ item.revision }} 版</button>
        <span>{{ item.state }}</span>
      </li>
      <li v-if="!transfers.length">这个席位暂无交接</li>
    </ul>
    <section v-if="active" class="handover-card" aria-label="本次交接">
      <h3>{{ title(active.materialId) }} · {{ active.state }}</h3>
      <button v-if="active.state === '待领取'" class="btn primary" @click="run(() => receiveHandover(selected), '已领取材料')">领取材料</button>
      <template v-if="active.receipt">
        <h4>第 {{ active.receipt.revision }} 版实收正文</h4>
        <p class="handover-body">{{ active.receipt.body }}</p>
        <p v-if="active.receipt.source">来源 {{ active.receipt.source.title }} · {{ active.receipt.source.state }}</p>
        <p v-if="active.receipt.resolution">办理说明 {{ active.receipt.resolution }}</p>
        <section v-if="signoff" aria-label="已核签的纸本通知">
          <h4>纸本查阅通知 · 第 {{ signoff.noticeRevision }} 版</h4>
          <p class="handover-body">{{ signoff.noticeBody }}</p>
          <p>核签依据：{{ signoff.items.map(item => `${item.title} · 第 ${item.version} 版`).join('、') }}</p>
          <p>核签说明：{{ signoff.note }}</p>
        </section>
        <button class="btn" @click="exportReceipt">下载内部回执</button>
      </template>
      <div v-if="active.state === '已领取'" class="handover-form">
        <p v-if="pending">发布目录还有 {{ pending }} 次下载停在待确认；若本次尚未交付公开清单，请等待取得文件后再核签。</p>
        <p v-else-if="!signoff && !deliverable">实际交付的公开清单里还没有纸本查阅通知，取得文件后再办。</p>
        <label>核签说明 <input v-model="signNote" maxlength="300" /></label>
        <button class="btn" data-testid="sign-paper-notice" :disabled="!deliverable || !!signoff" @click="signPaperNotice">按公开清单核签纸本查阅通知</button>
        <label>办理说明 <input v-model="explanation" maxlength="300" /></label>
        <div><button class="btn primary" @click="resolve('已办结')">办结交接</button><button class="btn" @click="resolve('已退回')">退回交接</button></div>
      </div>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
