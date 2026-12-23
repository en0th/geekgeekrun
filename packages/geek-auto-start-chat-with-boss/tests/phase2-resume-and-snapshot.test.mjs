import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildFilterConditionSnapshot,
  buildFilterConditionSnapshotFromConfig,
  serializeFilterConditionSnapshot
} from '../filter-condition-snapshot.mjs'
import {
  redactResumePiiText,
  formatResumeForLlm,
  formatResumeForExport,
  formatResumesForLlm
} from '../resume-markdown.mjs'
import {
  buildFieldEditMessages,
  normalizeFieldEditResult
} from '../resume-field-edit.mjs'
import {
  buildResumeImportMessages,
  normalizeImportedResume
} from '../resume-import.mjs'

test('filter condition snapshot normalizes ordering and hashes identically for equivalent configs', () => {
  const s1 = buildFilterConditionSnapshot({
    expectCityList: ['上海', '北京'],
    expectWorkExpList: ['3-5年', '1-3年'],
    targetCompanyList: ['字节跳动', '腾讯'],
    expectSalaryLow: 25,
    expectSalaryHigh: 45,
    isSalaryFilterEnabled: true
  })
  const s2 = buildFilterConditionSnapshot({
    expectCityList: ['北京', '上海'],
    expectWorkExpList: ['1-3年', '3-5年'],
    targetCompanyList: ['腾讯', '字节跳动'],
    expectSalaryLow: 25,
    expectSalaryHigh: 45,
    isSalaryFilterEnabled: true
  })
  assert.deepEqual(s1, s2)
  assert.equal(serializeFilterConditionSnapshot(s1).id, serializeFilterConditionSnapshot(s2).id)

  const fromCfg = buildFilterConditionSnapshotFromConfig({
    'boss.json': {
      expectCityList: ['深圳'],
      expectJobNameRegExpStr: '前端',
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      requiredJobConditions: { excludedWords: ['外包'] }
    },
    'target-company-list.json': [{ name: '大厂A' }]
  })
  assert.equal(fromCfg.schemaVersion, 4)
  assert.deepEqual(fromCfg.city.values, ['深圳'])
  assert.deepEqual(fromCfg.company.allowList, ['大厂A'])
  assert.deepEqual(fromCfg.requiredConditions, { excludedWords: ['外包'] })
})

test('resume-markdown excludes PII fields and redacts accidental PII in free text for LLM', () => {
  assert.equal(
    redactResumePiiText('联系我 13800138000 或 dev@example.com，身份证 110101199001011234'),
    '联系我 [手机号已隐藏] 或 [邮箱已隐藏]，身份证 [证件号已隐藏]'
  )

  const content = {
    name: '张三',
    workYearDesc: '5年',
    expectJob: '前端架构师',
    expectCity: '上海',
    expectSalary: ['30', '45'],
    phone: '13912345678',
    email: 'zhangsan@secret.cn',
    wechat: 'wx_secret_99',
    birthday: '1995-01',
    hometown: '杭州',
    userDescription: '熟悉 Vue3，手机 13912345678，邮箱 test@demo.org',
    geekWorkExpList: [
      {
        company: '某科技公司',
        positionName: '高级前端',
        startYearMon: '2021-03',
        endYearMon: '2025-05',
        workDescription: '负责中台建设',
        performance: '性能优化 40%'
      }
    ],
    geekProjExpList: [
      {
        name: '可视化低代码平台',
        roleName: '负责人',
        startYearMon: '2022-01',
        endYearMon: '2024-08',
        projectDescription: '设计拖拽引擎',
        performance: '接入 30+ 业务'
      }
    ]
  }

  const forLlm = formatResumeForLlm(content)
  assert.match(forLlm, /某科技公司/)
  assert.match(forLlm, /可视化低代码平台/)
  assert.equal(forLlm.includes('13912345678'), false)
  assert.equal(forLlm.includes('zhangsan@secret.cn'), false)
  assert.equal(forLlm.includes('test@demo.org'), false)
  assert.equal(forLlm.includes('wx_secret_99'), false)
  assert.equal(forLlm.includes('30 - 45'), false)
  assert.match(forLlm, /\[手机号已隐藏\]/)
  assert.match(forLlm, /\[邮箱已隐藏\]/)

  const forExport = formatResumeForExport(content)
  assert.match(forExport, /zhangsan@secret\.cn/)
  assert.match(forExport, /30 - 45/)

  const combined = formatResumesForLlm([
    { alias: '主简历', enabled: true, content },
    { alias: '停用简历', enabled: false, content }
  ])
  assert.match(combined, /# 简历：主简历/)
  assert.equal(combined.includes('停用简历'), false)
})

test('resume-field-edit filters context whitelist, redacts PII and strips LLM wrappers', () => {
  const messages = buildFieldEditMessages({
    action: 'polish',
    fieldLabel: '工作业绩',
    text: '提升性能 50%，联系 13800138000',
    context: { 公司: '星辰科技', 电话: '13999999999', 邮箱: 'a@b.com' }
  })
  assert.equal(messages.length, 2)
  assert.match(messages[1].content, /公司=星辰科技/)
  assert.equal(messages[1].content.includes('13999999999'), false)
  assert.equal(messages[1].content.includes('13800138000'), false)
  assert.throws(() => buildFieldEditMessages({ action: 'custom', fieldLabel: 'x', text: 'abc', instruction: '  ' }), /CUSTOM_INSTRUCTION_REQUIRED/)

  assert.equal(normalizeFieldEditResult('```text\n结果：「重构后首屏耗时下降 42%」\n```'), '重构后首屏耗时下降 42%')
})

test('resume-import builds text/image messages and normalizes noisy LLM JSON output', () => {
  const imgMsgs = buildResumeImportMessages({
    texts: [{ name: 'a.md', text: '前端工程师' }],
    imageUrls: ['data:image/png;base64,AAA']
  })
  assert.ok(Array.isArray(imgMsgs[1].content))
  assert.equal(imgMsgs[1].content[1].type, 'image_url')

  const parsed = normalizeImportedResume(
    '解析结果如下：\n```json\n{"name":"李四","birthday":"1996年7月","expectSalary":["25k","35k"],"userDescription":"<p>熟悉 <b>Node.js</b></p>","geekWorkExpList":[{"company":"云帆","startYearMon":"2020.5"}],"geekProjExpList":[{"name":"网关"}],"educationList":[{"school":"复旦大学","startYear":"2014-09","endYear":"2018"}]}\n```'
  )
  assert.equal(parsed.name, '李四')
  assert.equal(parsed.birthday, '1996-07')
  assert.deepEqual(parsed.expectSalary, ['25', '35'])
  assert.equal(parsed.userDescription, '熟悉 Node.js')
  assert.equal(parsed.geekWorkExpList[0].startYearMon, '2020-05')
  assert.equal(parsed.educationList[0].startYear, '2014')

  assert.throws(() => normalizeImportedResume('{"name":""}'), /EMPTY_RESUME/)
})
