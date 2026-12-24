const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']});
  const page=await browser.newPage();
  await page.setContent('<video></video>');
  const data=fs.readFileSync(path.resolve('BBMS-video-guide-with-voice.webm')).toString('base64');
  const result=await page.locator('video').evaluate(async (video,data)=>{
    const s=atob(data), bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);
    video.src=URL.createObjectURL(new Blob([bytes],{type:'video/webm'}));
    if(video.readyState<1)await new Promise(r=>video.addEventListener('loadedmetadata',r,{once:true}));
    video.volume=1;await video.play();
    const stream=video.captureStream();
    const audio=new AudioContext();
    const input=audio.createMediaStreamSource(stream);const analyzer=audio.createAnalyser();input.connect(analyzer);
    await audio.resume();const a=new Float32Array(analyzer.fftSize);let peak=0;
    for(let n=0;n<30;n++){await new Promise(r=>setTimeout(r,100));analyzer.getFloatTimeDomainData(a);for(const x of a)peak=Math.max(peak,Math.abs(x));}
    const result={duration:video.duration,audioTracks:stream.getAudioTracks().length,videoTracks:stream.getVideoTracks().length,peak};
    video.pause();await audio.close();return result;
  },data);
  console.log(result);
  if(result.audioTracks<1||result.videoTracks<1||result.peak<0.001)throw new Error('Audio or video verification failed');
  await browser.close();
})().catch(e=>{console.error(e);process.exitCode=1});
