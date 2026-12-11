<script setup lang="ts">
import { computed, ref } from 'vue'
import { receivingDesks } from '@/handover/ledger'
import { useLedger } from '@/handover/useLedger'

const { ledger, error } = useLedger()
const filter = ref('全部')
const events = computed(() => ledger.value.events.filter(r => filter.value === '全部' || r.desk === filter.value).slice().reverse())
const labels = computed(() => new Map([
  ...ledger.value.checks.map(r => [r.id, r.title] as const),
  ...ledger.value.materials.map(r => [r.id, r.title] as const),
  ...ledger.value.handovers.map(r => [r.id, ledger.value.materials.find(m => m.id === r.materialId)?.title ?? '归档材料'] as const),
  ...ledger.value.deliveries.map(r => [r.id, `公开清单下载 · ${r.kind}`] as const),
]))
</script>

<template>
  <section class="page handover-page">
    <header class="page-head"><div><h2>交接核对</h2><p class="page-desc">按席位核对核发、领取及办结等实际办理记录。</p></div></header>
    <label>办理席位 <select v-model="filter"><option>全部</option><option v-for="desk in receivingDesks" :key="desk">{{ desk }}</option></select></label>
    <div class="table-scroll">
      <table class="data-table"><thead><tr><th>办理时间</th><th>材料</th><th>办理动作</th><th>接班席</th></tr></thead><tbody>
        <tr v-for="event in events" :key="event.id"><td>{{ new Date(event.at).toLocaleString() }}</td><td>{{ labels.get(event.target) }}</td><td>{{ event.action }}</td><td>{{ event.desk ?? '—' }}</td></tr>
      </tbody></table>
    </div>
    <p v-if="!events.length">暂无匹配的办理记录</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
  </section>
</template>
