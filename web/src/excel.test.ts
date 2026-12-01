import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { buildWorkbook, safeCell, type ExportData } from './excel'

const data: ExportData = {
  exported_at: '2026-10-23T00:00:00Z',
  label: '模擬資料（DEMO）',
  sheets: [
    { name: 'Pattern_Dataset', headers: ['模式編號', '詐騙類型'], dateColumns: [], rows: [['p1', '=HYPERLINK("http://evil","x")'], ['p2', '+cmd'], ['p3', '正常']] },
    { name: 'Consent_Records', headers: ['研究編號', '同意時間'], dateColumns: [1], rows: [['RABC', '2026-10-23T01:02:03Z']] },
    { name: 'Summary', headers: ['指標', '數值'], dateColumns: [], rows: [['有效樣本數（完成前後測）', 0], ['建議', '停止匯款\n聯絡官方確認']] },
  ],
}

describe('Excel 匯出', () => {
  it('防公式注入', () => {
    expect(safeCell('=1+1')).toBe("'=1+1")
    expect(safeCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(safeCell('正常')).toBe('正常')
    expect(safeCell(3)).toBe(3)
  })

  it('網站意見回饋工作表保留數字評分，建議與公式前綴以文字保存', async () => {
    const sheets = [{
      name: '網站意見回饋', dateColumns: [], headers: ['選擇的功能', '網站評分（1–10）', '建議'],
      rows: [['小遊戲', 10, '=1+1'], ['其他', 2, '@SUM(A1)']],
    }]
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await buildWorkbook({ ...data, sheets }))
    const sheet = workbook.getWorksheet('網站意見回饋')!
    expect(sheet.getCell('B2').value).toBe(10)
    expect(sheet.getCell('C2').value).toBe("'=1+1")
    expect(sheet.getCell('C3').value).toBe("'@SUM(A1)")
    expect(sheet.getCell('C2').type).toBe(ExcelJS.ValueType.String)
  })

  it('查核摘要頁的訊息內容以 = 開頭時，儲存格值以單引號開頭', async () => {
    const buf = await buildWorkbook({
      exported_at: '2026-11-12T00:00:00Z', label: 't',
      sheets: [{ name: '查核摘要', headers: ['查核時間（臺灣時間）', '訊息內容'], dateColumns: [], rows: [['2026/11/12 16:05', '=1+1']] }],
    })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    const ws = wb.getWorksheet('查核摘要')!
    expect(ws.getCell('B2').value).toBe("'=1+1")
    expect(ws.getCell('A2').value).toBe('2026/11/12 16:05')
  })

  it('產生可開啟的檔案：中文欄名、凍結標題、篩選、日期格式、沒有公式', async () => {
    const buf = await buildWorkbook(data)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Pattern_Dataset', 'Consent_Records', 'Summary'])
    const ws = wb.getWorksheet('Pattern_Dataset')!
    expect(ws.getCell('A1').value).toBe('模式編號')
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
    expect(ws.autoFilter).toBeTruthy()
    const values = [2, 3, 4].map((r) => ws.getCell(`B${r}`))
    expect(values.every((c) => c.type !== ExcelJS.ValueType.Formula)).toBe(true)
    expect(values[0].value).toBe('\'=HYPERLINK("http://evil","x")')
    const date = wb.getWorksheet('Consent_Records')!.getCell('B2')
    expect(date.value).toBeInstanceOf(Date)
    expect(date.numFmt).toBe('yyyy-mm-dd hh:mm:ss')
    expect(wb.getWorksheet('Summary')!.getCell('B3').alignment.wrapText).toBe(true)
    expect(wb.getWorksheet('Summary')!.getCell('B3').value).toBe('停止匯款\n聯絡官方確認')
    expect(wb.views[0].activeTab).toBe(0)
  })
})
