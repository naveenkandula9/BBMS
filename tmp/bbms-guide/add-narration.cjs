const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

(async () => {
  const video = fs.readFileSync('BBMS-simple-video-guide.webm').toString('base64');
  const narration = fs.readFileSync('tmp/bbms-guide/music-77.1s-7a1fb3b2eb30.wav').toString('base64');
  const browser = await chromium.launch({headless:true, args:['--autoplay-policy=no-user-gesture-required']});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  await page.setContent('<html><body style="margin:0"><video id="source" playsinline style="width:1280px;height:720px"></video></body></html>');
  const rendered = await page.evaluate(async ({video,narration}) => {
    const bytes = b64 => {const s=atob(b64);const a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;};
    const player=document.getElementById('source');
    player.src=URL.createObjectURL(new Blob([bytes(video)],{type:'video/webm'}));
    await new Promise((resolve,reject)=>{player.onloadedmetadata=resolve;player.onerror=reject;});
    const context=new AudioContext();
    const decoded=await context.decodeAudioData(bytes(narration).buffer);
    const source=context.createBufferSource();source.buffer=decoded;
    const output=context.createMediaStreamDestination();source.connect(output);
    await context.resume();
    await player.play();player.pause();player.currentTime=0;
    const input=player.captureStream();
    const stream=new MediaStream([...input.getVideoTracks(),...output.stream.getAudioTracks()]);
    const type=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(MediaRecorder.isTypeSupported);
    const chunks=[];const recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:1800000,audioBitsPerSecond:96000});
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
    const finished=new Promise(resolve=>recorder.onstop=resolve);
    recorder.start();source.start();await player.play();
    await new Promise(resolve=>{player.onended=resolve;});
    recorder.stop();await finished;await context.close();
    const blob=new Blob(chunks,{type:'video/webm'});
    return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(blob);});
  },{video,narration});
  const target=path.resolve('BBMS-video-guide-with-voice.webm');
  fs.writeFileSync(target,Buffer.from(rendered.split(',')[1],'base64'));
  console.log(`Saved narrated video: ${target} (${fs.statSync(target).size} bytes)`);
  await browser.close();
})().catch(error=>{console.error(error);process.exitCode=1});
