<script setup lang="ts">
import { computed, ref } from 'vue'
import { publicCatalog, recordReceiptCheck, type ReceiptCheck } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'
import type { ReceiptDocument } from '@/handover/fileReceipt'

const { ledger, notice, error, run } = useLedger()
const receipt = ref<ReceiptDocument>()
const selection = ref(0)
const note = ref('')
const catalog = computed(() => publicCatalog(ledger.value))
const other = computed(() => catalog.value[selection.value])
const history = computed(() => ledger.value.checks.slice().reverse())
let loadRequest = 0

async function openFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  const current = ++loadRequest
  error.value = ''
  notice.value = ''
  receipt.value = undefined
  if (!file) return
  try {
    const { readReceipt } = await import('@/handover/fileReceipt')
    const next = await readReceipt(file)
    if (current === loadRequest) receipt.value = next
  } catch (cause) {
    if (current === loadRequest) error.value = cause instanceof Error ? cause.message : '回执文件无法打开'
  }
}

function complete(result: ReceiptCheck['result']) {
  const document = receipt.value
  if (!document) return
  if (run(() => recordReceiptCheck(document.materialTitle, document.revision, result, note.value), '核对结果已保存')) note.value = ''
}
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>回执复核</h2><p class="page-desc">打开已领取的本地回执，与仍在发布目录里的材料交叉核对。</p></div></header>
    <label>打开内部回执 <input type="file" accept="application/json,.json" @change="openFile" /></label>
    <section v-if="receipt" class="handover-card" aria-label="回执正文">
      <h3>{{ receipt.materialTitle }} · 第 {{ receipt.revision }} 版</h3>
      <p class="handover-body">{{ receipt.body }}</p>
      <time :datetime="receipt.receivedAt">{{ new Date(receipt.receivedAt).toLocaleString() }}</time>
      <section v-if="receipt.notice" aria-label="回执中的纸本通知">
        <h4>{{ receipt.notice.title }} · 第 {{ receipt.notice.revision }} 版</h4>
        <p class="handover-body">{{ receipt.notice.body }}</p>
        <p :class="other && other.body === receipt.notice.body ? 'pass-tag' : 'fail-tag'">
          {{ other && other.body === receipt.notice.body ? '与实际公开清单正文一致' : '实际公开清单中已无此正文' }}
        </p>
      </section>
      <label v-if="catalog.length">选择参照材料 <select v-model.number="selection"><option v-for="(item, index) in catalog" :key="index" :value="index">{{ item.title }} · 第 {{ item.version }} 版</option></select></label>
      <p v-if="other" class="handover-body">{{ other.body }}</p>
      <p v-else>当前没有可对照的已核发材料</p>
      <label>核对说明 <input v-model="note" maxlength="300" /></label>
      <button class="btn primary" @click="complete('相符')">记为相符</button>
      <button class="btn" @click="complete('有出入')">记录出入</button>
    </section>
    <section aria-label="复核历史">
      <h3>复核历史</h3>
      <ul class="handover-list"><li v-for="item in history" :key="item.id">{{ item.title }} · 第 {{ item.revision }} 版 · {{ item.result }} · {{ item.note }}</li></ul>
      <p v-if="!history.length">暂无回执核对结果</p>
    </section>
    <p v-if="notice" role="status">{{ notice }}</p><p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
