import {chromium} from 'playwright-core';
import {spawn,execFileSync} from 'node:child_process';
const server=spawn(process.execPath,['app/server/index.ts','--no-browser'],{windowsHide:true,stdio:'ignore',env:{...process.env,VISIUM_PORT:'80'}});
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
const page=await browser.newPage({viewport:{width:360,height:800}});page.setDefaultTimeout(90000);await new Promise(r=>setTimeout(r,2000));await page.goto('http://10.0.0.239');
await page.locator('#engine-status[data-state=ready]').waitFor();await page.locator('[data-view=config]').evaluate(e=>e.click());await page.getByText('Acesso pelo celular',{exact:true}).waitFor();console.log('network link',await page.locator('#panel-body a').first().innerText());await page.screenshot({path:'data/qa-config-mobile.png'});
await page.locator('[data-view=chat]').evaluate(e=>e.click());await page.getByText('Nova conversa no projeto',{exact:true}).first().evaluate(e=>e.click());
await page.locator('#file-picker').setInputFiles({name:'verificacao.txt',mimeType:'text/plain',buffer:Buffer.from('Codigo de verificacao VISIUM-2712. Este arquivo testa anexos de texto.')});await page.locator('#attachments button').waitFor();await page.locator('#composer-input').fill('Leia o arquivo anexado e responda apenas o codigo de verificacao.');await page.locator('#composer-send').click();await page.locator('.message--visium').filter({hasText:'VISIUM-2712'}).first().waitFor();console.log('text file read OK');
console.log('folder assigned',await page.locator('.project-folder .session-item.is-active').count());await page.screenshot({path:'data/qa-text-file.png'});
}finally{await browser.close();execFileSync('taskkill',['/PID',String(server.pid),'/T','/F']);console.log('Visium stopped');}

