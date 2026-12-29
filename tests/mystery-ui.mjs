import {sandbox} from './browser.mjs'
import {newMystery} from '../ui/mystery.ts'
import assert from 'node:assert/strict'
const {browser,page,faults}=await sandbox()
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
const field=name=>page.getByLabel(name,{exact:true})
const data=()=>page.evaluate(()=>window.testState.simulatedData)
const room=async()=>{const db=await data();return db['room-'+db.library.rooms[0].id]}
const setup=async name=>{await click('选择玩法');await page.locator('button.mode-card').filter({hasText:name}).click()}
const waitFor=async phase=>page.waitForFunction(p=>{const db=window.testState.simulatedData;return db['room-'+db.library.rooms[0].id]?.mystery?.phase===p},phase)
try{
  await click('编辑 林简');await click('松绿');await click('头像 11')
  assert.equal(await page.locator('.form-head .avatar').evaluate(el=>el.style.getPropertyValue('--face')),'#368479')
  await click('保存')
  await click('林简');await click('阿洛')
  await page.evaluate(()=>sessionStorage.setItem('test-reload',JSON.stringify(window.testState.simulatedData)))
  await page.reload();await page.waitForSelector('[data-seat]')
  assert.equal((await data()).library.selected[0].color,'#368479')
  await setup('猜模型');await click('开始猜模型')
  await page.evaluate(()=>{
    const s=window.testState
    s.output=[];s.respond=({prompt})=>new Promise(f=>s.output.push(f))
  })
  await click('出题')
  assert.equal(await page.evaluate(()=>window.testState.output.length),2)
  await page.evaluate(()=>window.testState.output[1]('我选择雨天。'))
  assert.ok(!(await page.locator('body').innerText()).includes('我选择雨天。'))
  await page.evaluate(()=>window.testState.output[0]('我更喜欢晴天。'))
  await waitFor('decide')
  await click('房间设置')
  assert.ok(!(await page.getByRole('dialog').innerText()).includes('DeepSeek'))
  await click('取消')
  const match=await room()
  await field('答案 A').selectOption(String(match.mystery.order[0]))
  await field('答案 B').selectOption(String(match.mystery.order[1]))
  await click('继续追问')
  await field('本轮题目').fill('是什么让你改主意？')
  await click('出题')
  await page.evaluate(()=>{const o=window.testState.output;o[2]('今天带伞了');o[3]('窗外下雨了')})
  await click('揭晓配对');await waitFor('done')
  assert.equal((await room()).mystery.result,'猜中 2 / 2 个模型')
  await click('查看本局');await click('第 2 题');await click('关闭面板')
  console.log('PASS 头像配色、盲测并发、追问、匿名设置和配对揭晓')
  await click('伙伴大厅');await setup('猜模型');await click('一起竞猜');await click('开始猜模型')
  await page.evaluate(()=>{window.testState.respond=({prompt})=>prompt.includes('只回候选编号')?'1':'下雨了，路上慢点。'})
  for(let i=0;i<3;i++){
    await click('出题');await waitFor('vote')
    await page.locator('.mystery .options button').first().click()
    await click('锁定猜测')
    await waitFor(i===2?'done':'score')
  }
  assert.equal((await room()).mystery.questions.length,3)
  console.log('PASS 竞猜三轮同时交卷、积分榜与结算')
  // Old versions can no longer be created in the lobby, but their saved
  // states still need to support play, reveal, and permanent deletion.
  for(const variant of ['找出真人','谁在演 AI']){
    const copy=await data()
    const r={...match,mode:'identity',id:'old-table',name:variant}
    r.mystery=newMystery({variant:variant==='找出真人'?'human':'robot',size:4},r.seats,copy.library.configs,r.persona)
    copy['room-'+r.id]=r
    copy.library.rooms.unshift({id:r.id,mode:r.mode,at:Date.now(),name:variant})
    await page.evaluate(db=>sessionStorage.setItem('test-reload',JSON.stringify(db)),copy)
    await page.reload();await click(variant)
    await page.evaluate(()=>{
      const s=window.testState;s.answers=[];s.ballots=[]
      s.respond=({prompt})=>prompt.includes('只回座号数字')?
        new Promise(resolve=>s.ballots.push(()=>resolve(prompt.match(/候选：(\d+)/)[1]))):'冰箱里有菜'
    })
    const start=await room(),g=start.mystery
    assert.ok(start.user!=='我'&&start.persona.name===g.players[g.me-1].name)
    await click('我的角色卡');await click('藤紫');await click('保存')
    assert.equal((await room()).persona.color,'#8765ac')
    await click('出题');await waitFor('reply')
    assert.ok(!(await page.locator('body').innerText()).includes('冰箱里有菜'))
    await field('我的回答').fill('我回家做饭。');await click('提交回答')
    await click('开始投票')
    await page.locator('.mystery .options button').first().click();await click('确认投票')
    assert.equal((await room()).mystery.phase,'vote')
    await page.evaluate(()=>window.testState.ballots.reverse().forEach(f=>f()))
    await waitFor('done')
    assert.equal((await room()).mystery.questions[0].answers[g.me],'我回家做饭。')
    await click('房间设置');await click('删除房间');await click('永久删除')
    await page.waitForSelector('[data-seat]')
    const db=await data()
    assert.ok(!db.library.rooms.some(r=>r.id===start.id)&&!db['room-'+start.id])
    console.log('PASS '+variant+'、真人角色卡、自行发言、最后一票推进和永久删除')
  }
  assert.deepEqual(faults,[])
}catch(e){console.error((await page.locator('body').innerText()).slice(-450));throw e}
finally{await browser.close()}
