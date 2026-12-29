import {sandbox} from './browser.mjs'
import assert from 'node:assert/strict'
const {browser,page,faults}=await sandbox()
const click=name=>page.getByRole('button',{name,exact:true}).click()
const room=()=>page.evaluate(()=>{const db=window.testState.simulatedData;return db['room-'+db.library.rooms[0].id]})
const phase=p=>page.waitForFunction(stage=>{
  const db=window.testState.simulatedData
  return db['room-'+db.library.rooms[0].id].hunt.phase===stage
},p,{timeout:16500})
const fill=async s=>{await page.getByLabel('我的发言',{exact:true}).fill(s);await click('发送发言')}
try{
  await click('林简');await click('选择玩法')
  await page.locator('button.mode-card').filter({hasText:'谁是真人'}).click()
  assert.ok(!(await page.getByRole('dialog').innerText()).includes('演 AI'))
  await click('抽取身份')
  const initial=await room()
  assert.equal(initial.hunt.players.length,4)
  assert.equal(initial.mystery,undefined)
  await click('换话题');assert.notEqual((await room()).hunt.rounds[0].topic,initial.hunt.rounds[0].topic)
  await click('我的角色卡');await click('雾蓝');await click('保存')
  assert.equal((await room()).hunt.players[initial.hunt.me-1].color,'#5373ac')
  await page.evaluate(()=>{
    const s=window.testState
    s.respond=({prompt})=>{
      const g=s.simulatedData['room-'+s.simulatedData.library.rooms[0].id].hunt
      const t=g.rounds.at(-1)
      if(prompt.includes('只回座号数字')){
        const pick=t.seats.find(n=>n!==g.me)
        const id=Number(prompt.match(/你是(\d+) 号/)[1])
        return new Promise(resolve=>s.box.push(()=>resolve(String(id===pick?g.me:pick))))
      }
      if(g.phase==='opening')return '先打个电话'
      return '怎么又想把锅推给我？'
    }
  })
  for(let i=0;i<2;i++){
    if(i)await click('下一轮')
    await page.evaluate(()=>window.testState.box=[])
    await fill('你们谁有证据')
    await phase('debate')
    if(!i){
      await click('暂停')
      await page.locator('.hunt .party-side button').first().click()
      assert.ok((await page.getByLabel('我的发言',{exact:true}).inputValue()).includes('@'))
      await fill('我可看见你点头了')
    }
    await phase('vote')
    const g=(await room()).hunt
    const t=g.rounds.at(-1),victim=t.seats.find(n=>n!==g.me)
    assert.equal(await page.evaluate(()=>window.testState.box.length),t.seats.length-1)
    if(!i)assert.ok(t.debate.some(l=>l.who===g.me&&l.text.includes('点头了')))
    await click(victim+' 号 '+g.players[victim-1].name);await click('确认投票')
    await page.evaluate(()=>{const box=window.testState.box;while(box.length>1)box.pop()()})
    await page.waitForFunction(()=>{
      const db=window.testState.simulatedData,g=db['room-'+db.library.rooms[0].id].hunt
      return Object.keys(g.rounds.at(-1).votes).length===g.rounds.at(-1).seats.length-1
    })
    assert.equal((await room()).hunt.phase,'vote')
    assert.equal(await page.locator('.hunt-results').count(),i)
    await page.evaluate(()=>window.testState.box.pop()())
    await phase(i?'done':'between')
    assert.equal((await room()).hunt.rounds[i].out,victim)
  }
  assert.ok((await room()).hunt.result.includes('赢了'))
  await click('查看本局');await click('第 2 轮');await click('关闭面板')
  await click('再来一局');await click('取消')
  await click('房间设置');await click('删除房间');await click('永久删除')
  await page.waitForSelector('[data-seat]')
  assert.equal(await page.evaluate(id=>!!window.testState.simulatedData['room-'+id],initial.id),false)
  assert.deepEqual(faults,[])
  console.log('PASS 谁是真人 · 换话题、改头像、暂停插话、自动开票、收齐票才淘汰、两轮获胜和删房')
} catch(e){console.error((await page.locator('body').innerText()).slice(-480));throw e}
finally{await browser.close()}
