import {sandbox} from './browser.mjs'
import assert from 'node:assert/strict'
const {browser,page,faults}=await sandbox()
const b=name=>page.getByRole('button',{name,exact:true})
const click=async name=>b(name).click()
const input=page.getByLabel('消息',{exact:true})
async function restart(){
  await page.evaluate(()=>sessionStorage.setItem('test-reload',JSON.stringify(window.testState.simulatedData)))
  await page.reload()
  await click('归途')
}
try{
  await click('林简');await click('选择玩法')
  await page.locator('button.mode-card').filter({hasText:'自由群聊'}).click()
  await page.getByLabel('房间名称',{exact:true}).fill('归途')
  await click('开始聊天')
  await page.evaluate(()=>{
    const db=window.testState.simulatedData
    const room=db['room-'+db.library.rooms[0].id]
    room.lines=Array.from({length:1510},(_,i)=>({
      id:'a'+i,from:'p0',name:'林简',avatar:0,at:Date.now()-((1510-i)*1000),text:'来信 '+i+' '+(i===80?'第一颗星':'段落长文'.repeat(20))
    }))
  })
  await restart()
  await page.locator('#post-a1509').waitFor()
  assert.equal(await page.locator('.bubble-row').count(),120)
  await click('查找消息')
  await page.getByRole('dialog').locator('input').fill('第一颗星')
  await page.locator('.line-hits button').first().click()
  const early=page.locator('#post-a80')
  await early.hover()
  await early.getByRole('button',{name:'引用回复'}).click()
  await input.fill('恰好在这里停一下')
  await page.waitForFunction(()=>{
    const db=window.testState.simulatedData,r=db['room-'+db.library.rooms[0].id]
    return r.draft==='恰好在这里停一下'&&r.quoting?.id==='a80'
  })
  await restart()
  assert.equal(await input.inputValue(),'恰好在这里停一下')
  await page.locator('.composer .quoted').waitFor()
  await click('发送')
  await page.locator('.markdown').filter({hasText:'收到。'}).waitFor()
  const sent=await page.evaluate(()=>window.testState.requests.at(-1).prompt)
  assert.ok(sent.includes('第一颗星')&&!sent.includes('来信 41 '))
  await page.locator('.bubble-row.self .quoted').click()
  await early.waitFor()
  await click('回到底部')
  await page.locator('#post-a1509').waitFor()
  await page.evaluate(()=>window.testState.diskFull=true)
  await input.fill('恢复草稿')
  await b('保存失败 · 重试').waitFor()
  await page.evaluate(()=>window.testState.diskFull=false)
  await click('保存失败 · 重试')
  await b('保存失败 · 重试').waitFor({state:'hidden'})
  await restart()
  assert.equal(await input.inputValue(),'恢复草稿')
  await input.fill('')
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('desk-closing')))
  await restart()
  assert.equal(await input.inputValue(),'')
  assert.equal(faults.length,0)
  console.log('PASS 1510 条长记录、跨段搜索和引用、重启续写、磁盘错误重试与退出清空草稿')
}finally{await browser.close()}
