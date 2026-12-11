export type ReceiptDocument = {
  materialTitle: string; body: string; revision: number; receivedAt: string
  notice?: { title: string; body: string; revision: number }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function readReceipt(file: File): Promise<ReceiptDocument> {
  if (file.size > 1024 * 1024) throw new Error('回执文件不能超过 1 MiB')
  let value: unknown
  try { value = JSON.parse(await file.text()) }
  catch { throw new Error('回执文件内容无法读取为 JSON') }
  if (!record(value) || value.version !== 1 || !record(value.receipt)) throw new Error('未识别的回执格式')
  const { materialTitle, body, revision, receivedAt, notice } = value.receipt
  if (typeof materialTitle !== 'string' || !materialTitle.trim() || materialTitle.length > 80
      || typeof body !== 'string' || !body.trim() || body.length > 60000
      || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1
      || typeof receivedAt !== 'string' || !Number.isFinite(Date.parse(receivedAt))) {
    throw new Error('回执缺少有效标题、正文、版本或领取时间')
  }
  const document: ReceiptDocument = { materialTitle, body, revision, receivedAt }
  if (notice !== undefined) {
    if (!record(notice) || typeof notice.title !== 'string' || !notice.title.trim() || notice.title.length > 80
        || typeof notice.body !== 'string' || !notice.body.trim() || notice.body.length > 60000
        || typeof notice.revision !== 'number' || !Number.isSafeInteger(notice.revision) || notice.revision < 1) {
      throw new Error('回执里的纸本通知缺少有效标题、正文或版本')
    }
    document.notice = { title: notice.title, body: notice.body, revision: notice.revision }
  }
  return document
}
