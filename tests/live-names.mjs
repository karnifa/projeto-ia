import {chromium} from 'playwright-core';
const b=await chromium.launch({channel:'msedge',headless:true});const p=await b.newPage();p.on('pageerror',e=>console.log('ERROR',e.message));
for(const url of ['http://visium.local','http://visium']) {try{await p.goto(url,{timeout:20000});console.log(url,await p.title());}catch(e){console.log(url,e.message);}}
await p.goto('http://127.0.0.1');await p.waitForTimeout(5000);console.log('selects',await p.locator('.session-item select').count());await p.screenshot({path:'data/qa-clean-sidebar.png'});
await p.locator('.session-folder').first().click({force:true});console.log('menu',await p.locator('.folder-popover').innerText());await p.keyboard.press('Escape');
await p.setViewportSize({width:390,height:844});await p.locator('#sidebar-toggle').click();await p.waitForTimeout(500);await p.screenshot({path:'data/qa-clean-mobile.png'});await b.close();
