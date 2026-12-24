const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  await page.goto(pathToFileURL(path.resolve('BBMS-simple-video-guide.webm')).href);
  const metadata = await page.locator('video').evaluate(async v => {
    if (v.readyState < 1) await new Promise(r => v.addEventListener('loadedmetadata',r,{once:true}));
    return {duration:v.duration,width:v.videoWidth,height:v.videoHeight};
  });
  console.log(metadata);
  await page.locator('video').evaluate(async v=>{v.currentTime=52; await new Promise(r=>v.addEventListener('seeked',r,{once:true}));});
  await page.screenshot({path:'tmp/bbms-guide/check.png'});
  await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1});
